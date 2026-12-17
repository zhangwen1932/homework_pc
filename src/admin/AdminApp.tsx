import { BookOutlined, CalendarOutlined, DeleteOutlined, EditOutlined, FolderOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, App, Button, Form, Input, Popconfirm, Select, Space, Spin, Table, Tag } from 'antd'
import type { TableProps } from 'antd'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { auth, setAccountScopeHandlers, useAuthState } from '../lib/auth'
import { api, isApiError } from '../lib/api'
import { bookStore, setStoreAccountScope, useBooks, useCurrentBookId, useCurrentStudentId, useStudents } from '../lib/store'
import { COMPLETION_LABELS, COMPLETION_TAG_COLOR } from '../lib/tools'
import { homeworkDates, type HomeworkBook, type HomeworkItem, type HomeworkStatus, type Student, type VerifyAction } from '../types'
import AccountsPanel from './AccountsPanel'
import BookDetailPanel from './BookDetailPanel'
import LoginForm from '../components/LoginForm'
import DayDetail from './DayDetail'
import MistakeBook from './MistakeBook'
import OverviewDashboard from './OverviewDashboard'
import SubjectDetail from './SubjectDetail'

/** 家长端右侧菜单的视图；books = 按作业本查看（左侧子菜单里选具体本子） */
type ParentView = 'overview' | 'mistakes' | 'books'

interface LlmStatus {
  configured: boolean
  model: string
}

/** GET /api/llm/config 返回的脱敏视图（上游地址只由服务端环境固定，任务 8.9） */
interface LlmConfigView {
  model: string
  hasApiKey: boolean
  apiKeyPreview: string
}

const STATUS_TAG_COLOR: Record<HomeworkStatus, string> = {
  todo: 'default',
  doing: 'processing',
  paused: 'warning',
  done: 'success',
}

const STATUS_TEXT: Record<HomeworkStatus, string> = {
  todo: '未开始',
  doing: '进行中',
  paused: '休息中',
  done: '已完成',
}

/** 时间戳 → 展示文本，例如 2025-09-15 10:30 */
function formatTime(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

interface RecentRow extends HomeworkItem {}

const recentColumns: TableProps<RecentRow>['columns'] = [
  { title: '日期', dataIndex: 'date' },
  { title: '学科', dataIndex: 'subject', render: (subject: string) => <Tag>{subject}</Tag> },
  { title: '内容', dataIndex: 'title', className: 'cell-title', ellipsis: true },
  {
    title: '状态',
    dataIndex: 'status',
    render: (status: HomeworkStatus) => <Tag color={STATUS_TAG_COLOR[status]}>{STATUS_TEXT[status]}</Tag>,
  },
  {
    title: '完成方式',
    dataIndex: 'completionType',
    render: (type: HomeworkItem['completionType']) =>
      type ? <Tag color={COMPLETION_TAG_COLOR[type]}>{COMPLETION_LABELS[type]}</Tag> : '—',
  },
  {
    title: '本轮/总(分)',
    render: (_, item) => (
      <>
        {item.attemptMinutes ?? '—'} / {item.actualMinutes ?? '—'}
      </>
    ),
  },
  { title: '备注', dataIndex: 'note', className: 'cell-note', ellipsis: true, render: (note: string) => note || '—' },
  { title: '记录时间', dataIndex: 'createdAt', render: (createdAt: number) => formatTime(createdAt) },
]

export default function AdminApp() {
  const { message } = App.useApp()
  const authState = useAuthState()

  /** 数据 */
  const [items, setItems] = useState<HomeworkItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState<LlmStatus | null>(null)
  const [config, setConfig] = useState<LlmConfigView | null>(null)

  /** 模型配置表单（上游地址不可配置，任务 8.9） */
  const [apiKey, setApiKey] = useState('')
  const [model, setModel] = useState('')
  const [formTouched, setFormTouched] = useState(false)
  const [saving, setSaving] = useState(false)

  /** 孩子管理：孩子是作业本的上级维度，一个孩子可有多本作业本 */
  const [students, setStudents] = useState<Student[]>([])
  const [bookCounts, setBookCounts] = useState<Record<string, number>>({})
  const [newStudentName, setNewStudentName] = useState('')
  const [renamingStudentId, setRenamingStudentId] = useState<string | null>(null)
  const [renameStudentValue, setRenameStudentValue] = useState('')
  const [studentBusy, setStudentBusy] = useState(false)

  /** 作业本管理：新建 / 重命名 / 删除 / 转移归属 */
  const [books, setBooks] = useState<HomeworkBook[]>([])
  const [newBookStudentId, setNewBookStudentId] = useState<string | null>(null)
  const [newBookName, setNewBookName] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [bookBusy, setBookBusy] = useState(false)

  /** 家长端：订阅孩子与作业本，按「孩子 → 作业本」两级切换 */
  const switchableStudents = useStudents()
  const currentStudentId = useCurrentStudentId()
  const switchableBooks = useBooks()
  const currentBookId = useCurrentBookId()

  /** 会话恢复 + 账号缓存命名空间（任务 8.4/8.5） */
  useEffect(() => {
    setAccountScopeHandlers({ resolved: setStoreAccountScope, cleared: () => setStoreAccountScope('__cleared__') })
    void auth.refresh()
  }, [])

  /** 孩子账号登录了家长端入口 → 回孩子端 */
  useEffect(() => {
    if (authState.status === 'authenticated' && authState.account?.role === 'child') {
      window.location.href = '/'
    }
  }, [authState])

  /** 家长端视图状态 */
  const [parentView, setParentView] = useState<ParentView>('overview')
  const [activeSubject, setActiveSubject] = useState<string | null>(null)
  const [activeDate, setActiveDate] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      // 作业数据窗口：近 180 天 ～ 未来 180 天（有界分页契约，任务 8.10）
      const dayMs = 86_400_000
      const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10)
      const from = fmt(Date.now() - 180 * dayMs)
      const to = fmt(Date.now() + 180 * dayMs)
      const studentId = (await api.get<{ students: Student[] }>('/api/students')).students[0]?.id
      const [statusRes, hwRes, booksRes, studentsRes] = await Promise.all([
        api.get<LlmStatus & { baseUrl?: string }>('/api/llm/status'),
        api.get<{ items: HomeworkItem[] }>(
          `/api/homework${studentId ? `?studentId=${encodeURIComponent(studentId)}&` : '?'}from=${from}&to=${to}&limit=100`,
        ),
        api.get<{ books: HomeworkBook[] }>('/api/books'),
        api.get<{ students: Student[]; bookCounts: Record<string, number> }>('/api/students'),
      ])
      setStatus({ configured: statusRes.configured, model: statusRes.model })
      setItems(hwRes.items)
      setBooks(booksRes.books)
      setStudents(studentsRes.students)
      setBookCounts(studentsRes.bookCounts)
      try {
        setConfig(await api.get<LlmConfigView>('/api/llm/config'))
      } catch {
        setConfig(null)
      }
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    if (authState.status === 'authenticated') {
      // 家长视图（每日概览/错题本/作业本）数据来自 store：登录后先刷孩子与作业本列表
      void bookStore.refresh()
      void load()
    }
  }, [authState.status, load])

  /** 家长切换当前孩子后，按该学生重拉有界分页作业数据（近 180 天 ～ 未来 180 天） */
  useEffect(() => {
    if (authState.status !== 'authenticated' || !currentStudentId) return
    const dayMs = 86_400_000
    const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10)
    api
      .get<{ items: HomeworkItem[] }>(
        `/api/homework?studentId=${encodeURIComponent(currentStudentId)}&from=${fmt(Date.now() - 180 * dayMs)}&to=${fmt(Date.now() + 180 * dayMs)}&limit=100`,
      )
      .then((data) => setItems(data.items))
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
  }, [authState.status, currentStudentId])

  /**
   * 家长核对作业（If-Match 版本前置，任务 8.10）：
   * pass=核对通过；redo=打回重做（redoMinutes 赋值为打回前总用时）；undo=撤销核对。
   */
  const verifyHomework = async (item: HomeworkItem, action: VerifyAction) => {
    const isRedo = action === 'redo'
    try {
      const { item: updated } = await api.patch<{ item: HomeworkItem }>(
        `/api/homework/${item.id}`,
        isRedo ? { verifyAction: 'redo' } : action === 'undo' ? { verified: false } : { verifyAction: 'pass' },
        item.version,
      )
      setItems((prev) => prev.map((it) => (it.id === item.id ? updated : it)))
      if (isRedo) {
        message.warning(`已打回重做，作业回到未完成列表（第 ${updated.redoCount ?? 1} 次打回）`)
      } else {
        message.success(updated.verifiedAt ? '已标记为核对完成' : '已撤销核对')
      }
    } catch (err) {
      message.error(
        isApiError(err) && err.code === 'version_conflict'
          ? '这条作业刚被修改过，请刷新后重试'
          : err instanceof Error
            ? err.message
            : String(err),
      )
    }
  }

  /** 跟进标记：切换某条记录的「需跟进」状态 */
  const toggleFollowUp = async (item: HomeworkItem) => {
    try {
      const { item: updated } = await api.patch<{ item: HomeworkItem }>(
        `/api/homework/${item.id}`,
        { followUp: !item.followUpAt },
        item.version,
      )
      setItems((prev) => prev.map((it) => (it.id === item.id ? updated : it)))
      message.success(updated.followUpAt ? '已标记为需跟进' : '已取消跟进标记')
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err))
    }
  }

  /** 表单未被动过时跟随数据库配置刷新，避免覆盖用户正在编辑的内容 */
  useEffect(() => {
    if (!config || formTouched) return
    setModel(config.model)
  }, [config, formTouched])

  const saveConfig = useCallback(async () => {
    const payload: Record<string, string> = {}
    if (apiKey.trim()) payload.apiKey = apiKey.trim()
    if (config && model !== config.model) payload.model = model
    if (!Object.keys(payload).length) {
      message.info('没有需要保存的修改')
      return
    }
    setSaving(true)
    try {
      await api.put('/api/llm/config', payload)
      setApiKey('')
      setFormTouched(false)
      message.success('已保存，配置即时生效')
      await load()
    } catch (err) {
      message.error(`保存失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setSaving(false)
    }
  }, [apiKey, config, load, message, model])

  const clearApiKey = useCallback(async () => {
    setSaving(true)
    try {
      await api.put('/api/llm/config', { apiKey: '' })
      setApiKey('')
      setFormTouched(false)
      message.success('已清除 API Key，回退到环境变量配置')
      await load()
    } catch (err) {
      message.error(`清除失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setSaving(false)
    }
  }, [load, message])

  /** 孩子管理操作 */
  const createStudent = useCallback(async () => {
    if (!newStudentName.trim()) return
    setStudentBusy(true)
    try {
      await api.post('/api/students', { name: newStudentName.trim() })
      setNewStudentName('')
      message.success('已添加孩子')
      await load()
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err))
    } finally {
      setStudentBusy(false)
    }
  }, [load, message, newStudentName])

  const startRenameStudent = (student: Student) => {
    setRenamingStudentId(student.id)
    setRenameStudentValue(student.name)
  }

  const renameStudent = useCallback(async () => {
    if (!renamingStudentId || !renameStudentValue.trim()) return
    setStudentBusy(true)
    try {
      await api.patch(`/api/students/${renamingStudentId}`, { name: renameStudentValue.trim() })
      setRenamingStudentId(null)
      await load()
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err))
    } finally {
      setStudentBusy(false)
    }
  }, [load, message, renameStudentValue, renamingStudentId])

  const removeStudent = useCallback(
    async (student: Student) => {
      setStudentBusy(true)
      try {
        await api.del(`/api/students/${student.id}`)
        message.success(`已删除「${student.name}」`)
        await load()
      } catch (err) {
        message.error(err instanceof Error ? err.message : String(err))
      } finally {
        setStudentBusy(false)
      }
    },
    [load, message],
  )

  /** 作业本管理操作 */
  const createBook = useCallback(async () => {
    if (!newBookName.trim() || !newBookStudentId) return
    setBookBusy(true)
    try {
      await api.post('/api/books', { name: newBookName.trim(), studentId: newBookStudentId })
      setNewBookName('')
      message.success('已新建作业本')
      await load()
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err))
    } finally {
      setBookBusy(false)
    }
  }, [load, message, newBookName, newBookStudentId])

  const startRename = (book: HomeworkBook) => {
    setRenamingId(book.id)
    setRenameValue(book.name)
  }

  const renameBook = useCallback(async () => {
    if (!renamingId || !renameValue.trim()) return
    setBookBusy(true)
    try {
      await api.patch(`/api/books/${renamingId}`, { name: renameValue.trim() })
      setRenamingId(null)
      await load()
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err))
    } finally {
      setBookBusy(false)
    }
  }, [load, message, renameValue, renamingId])

  const removeBook = useCallback(
    async (book: HomeworkBook) => {
      setBookBusy(true)
      try {
        await api.del(`/api/books/${book.id}`)
        message.success(`已删除「${book.name}」及其全部作业`)
        await load()
      } catch (err) {
        message.error(err instanceof Error ? err.message : String(err))
      } finally {
        setBookBusy(false)
      }
    },
    [load, message],
  )

  /** 转移作业本归属：把本子挪到另一个孩子名下 */
  const transferBook = useCallback(
    async (book: HomeworkBook, studentId: string) => {
      if (!studentId || studentId === book.studentId) return
      setBookBusy(true)
      try {
        await api.patch(`/api/books/${book.id}`, { studentId })
        message.success(`已把「${book.name}」转移到「${students.find((s) => s.id === studentId)?.name ?? '孩子'}」名下`)
        await load()
      } catch (err) {
        message.error(`转移失败：${err instanceof Error ? err.message : String(err)}`)
      } finally {
        setBookBusy(false)
      }
    },
    [load, message, students],
  )

  /** 视图数据源：每日概览按孩子全部作业本汇总，「作业本」视图只看当前选中的本子 */
  const viewItems = useMemo<HomeworkItem[]>(
    () => (parentView === 'books' && currentBookId ? items.filter((item) => item.bookId === currentBookId) : items),
    [parentView, currentBookId, items],
  )

  const recentItems = useMemo<RecentRow[]>(
    () => [...items].sort((a, b) => b.createdAt - a.createdAt).slice(0, 20),
    [items],
  )

  /** 当前孩子名下的作业本（家长端左侧「作业本」子菜单，动态数据） */
  const studentBooks = useMemo<HomeworkBook[]>(
    () => switchableBooks.filter((book) => book.studentId === currentStudentId),
    [switchableBooks, currentStudentId],
  )

  /** 当前选中的作业本名（books 视图副标题等处展示） */
  const currentBookName = useMemo(
    () => switchableBooks.find((book) => book.id === currentBookId)?.name,
    [switchableBooks, currentBookId],
  )

  /** 渲染门控（任务 8.4）：未登录只显示登录页且不发业务请求 */
  if (authState.status === 'loading') {
    return (
      <div style={{ display: 'grid', placeItems: 'center', minHeight: '60vh' }}>
        <Spin size="large" />
      </div>
    )
  }
  if (authState.status === 'anonymous') {
    return <LoginForm title="作业小管家 · 家长端" onSuccess={() => undefined} />
  }

  return (
    <div className="admin">
      <header className="admin-head">
        <div>
          <h1>作业小管家 · 家长端</h1>
        </div>
        <div className="head-side">
          <Tag color={status?.configured ? 'success' : 'warning'} style={{ marginInlineEnd: 0 }}>
            {status ? (status.configured ? `真实模型 · ${status.model}` : '未配置 API Key') : '检测中…'}
          </Tag>
          <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
            家长 · {authState.account?.username}
          </Tag>
          <Button size="small" icon={<ReloadOutlined />} onClick={() => void load()}>
            刷新数据
          </Button>
          <Button size="small" onClick={() => void auth.logout()}>
            退出登录
          </Button>
        </div>
      </header>

      {error && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          message={`数据加载失败：${error}`}
          description="请确认后端服务已启动"
        />
      )}

      {activeSubject && (
        <SubjectDetail
          subject={activeSubject}
          date={activeDate ?? undefined}
          bookName={switchableBooks.find((book) => book.id === currentBookId)?.name}
          items={viewItems.filter(
            (item) => item.subject === activeSubject && (!activeDate || homeworkDates(item).includes(activeDate)),
          )}
          onVerify={verifyHomework}
          onToggleFollowUp={toggleFollowUp}
          onBack={() => setActiveSubject(null)}
        />
      )}

      {!activeSubject && activeDate && (
        <DayDetail
          date={activeDate}
          bookName={switchableBooks.find((book) => book.id === currentBookId)?.name}
          items={viewItems.filter((item) => homeworkDates(item).includes(activeDate))}
          onSelectSubject={(subject) => setActiveSubject(subject)}
          onBack={() => setActiveDate(null)}
        />
      )}

      {!activeSubject && !activeDate && (
        <div className="parent-layout">
          <nav className="parent-menu" aria-label="家长端视图菜单">
            <button
              type="button"
              className={parentView === 'overview' ? 'parent-menu-item active' : 'parent-menu-item'}
              onClick={() => setParentView('overview')}
            >
              <CalendarOutlined />
              <span>每日概览</span>
            </button>
            <button
              type="button"
              className={parentView === 'mistakes' ? 'parent-menu-item active' : 'parent-menu-item'}
              onClick={() => setParentView('mistakes')}
            >
              <BookOutlined />
              <span>错题本</span>
            </button>
            <button
              type="button"
              className={parentView === 'books' ? 'parent-menu-item active' : 'parent-menu-item'}
              onClick={() => setParentView('books')}
            >
              <FolderOutlined />
              <span>作业本</span>
            </button>
            {/* 作业本子菜单：动态数据，当前孩子名下有几个本子就展示几项 */}
            <div className="parent-menu-sub">
              {studentBooks.map((book) => (
                <button
                  key={book.id}
                  type="button"
                  className={
                    parentView === 'books' && currentBookId === book.id ? 'parent-menu-sub-item active' : 'parent-menu-sub-item'
                  }
                  onClick={() => {
                    if (currentBookId !== book.id) {
                      bookStore.select(book.id)
                      setActiveDate(null)
                      setActiveSubject(null)
                    }
                    setParentView('books')
                  }}
                >
                  {book.name}
                </button>
              ))}
              {studentBooks.length === 0 && <div className="parent-menu-sub-empty">暂无作业本</div>}
            </div>
          </nav>

          <div className="parent-main">
            {parentView === 'overview' && (
              <OverviewDashboard
                studentName={switchableStudents.find((student) => student.id === currentStudentId)?.name}
                items={items}
                loaded={loaded}
                onOpenDate={setActiveDate}
                onSelectSubject={setActiveSubject}
              />
            )}
            {parentView === 'books' && (
              <BookDetailPanel
                bookName={currentBookName}
                items={viewItems}
                onVerify={verifyHomework}
                onToggleFollowUp={toggleFollowUp}
                onSelectSubject={setActiveSubject}
              />
            )}
            {parentView === 'mistakes' && (
              <MistakeBook
                bookId={currentBookId ?? ''}
                bookName={switchableBooks.find((book) => book.id === currentBookId)?.name}
              />
            )}
          </div>
        </div>
      )}

      <main className="admin-grid">
        <section className="panel">
          <div className="panel-head">
            <h2>孩子与作业本</h2>
            <p className="panel-sub">先添加孩子，再给孩子建作业本（校内/校外等）；前台按「孩子 → 作业本」两级切换</p>
          </div>
          <div className="config-body">
            <div className="book-manage-create">
              <Input
                value={newStudentName}
                placeholder="输入孩子名称，比如「大宝」"
                maxLength={20}
                onChange={(e) => setNewStudentName(e.target.value)}
                onPressEnter={() => void createStudent()}
              />
              <Button type="primary" icon={<PlusOutlined />} loading={studentBusy} onClick={() => void createStudent()}>
                添加孩子
              </Button>
            </div>
            <div className="book-manage-list">
              {students.map((student) =>
                renamingStudentId === student.id ? (
                  <div key={student.id} className="book-manage-row">
                    <Input
                      autoFocus
                      value={renameStudentValue}
                      maxLength={20}
                      onChange={(e) => setRenameStudentValue(e.target.value)}
                      onPressEnter={() => void renameStudent()}
                    />
                    <Button type="primary" size="small" disabled={studentBusy} onClick={() => void renameStudent()}>
                      保存
                    </Button>
                    <Button size="small" onClick={() => setRenamingStudentId(null)}>
                      取消
                    </Button>
                  </div>
                ) : (
                  <div key={student.id} className="book-manage-row">
                    <strong className="book-manage-name">{student.name}</strong>
                    <span className="text-muted">{bookCounts[student.id] ?? 0} 本作业本</span>
                    <Space size={4}>
                      <Button size="small" icon={<EditOutlined />} onClick={() => startRenameStudent(student)}>
                        重命名
                      </Button>
                      <Popconfirm
                        title="删除孩子"
                        description={`删除「${student.name}」前需先删除或转移名下的全部作业本。`}
                        okText="删除"
                        cancelText="取消"
                        okButtonProps={{ danger: true }}
                        onConfirm={() => void removeStudent(student)}
                      >
                        <Button
                          size="small"
                          danger
                          icon={<DeleteOutlined />}
                          disabled={studentBusy || (bookCounts[student.id] ?? 0) > 0}
                        >
                          删除
                        </Button>
                      </Popconfirm>
                    </Space>
                  </div>
                ),
              )}
              {loaded && !students.length && <Alert type="warning" showIcon={false} message="还没有孩子，先添加一个吧" />}
            </div>

            <div className="book-manage-create">
              <Select
                style={{ minWidth: 120 }}
                placeholder="归属孩子"
                value={newBookStudentId ?? undefined}
                onChange={(id) => setNewBookStudentId(id)}
                options={students.map((student) => ({ value: student.id, label: student.name }))}
              />
              <Input
                value={newBookName}
                placeholder="输入作业本名称，比如「校内作业本」"
                maxLength={20}
                onChange={(e) => setNewBookName(e.target.value)}
                onPressEnter={() => void createBook()}
              />
              <Button
                type="primary"
                icon={<PlusOutlined />}
                disabled={!students.length}
                loading={bookBusy}
                onClick={() => void createBook()}
              >
                新建作业本
              </Button>
            </div>
            <div className="book-manage-list">
              {books.map((book) =>
                renamingId === book.id ? (
                  <div key={book.id} className="book-manage-row">
                    <Input
                      autoFocus
                      value={renameValue}
                      maxLength={20}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onPressEnter={() => void renameBook()}
                    />
                    <Button type="primary" size="small" disabled={bookBusy} onClick={() => void renameBook()}>
                      保存
                    </Button>
                    <Button size="small" onClick={() => setRenamingId(null)}>
                      取消
                    </Button>
                  </div>
                ) : (
                  <div key={book.id} className="book-manage-row">
                    <strong className="book-manage-name">{book.name}</strong>
                    <Select
                      size="small"
                      style={{ minWidth: 96 }}
                      value={book.studentId || undefined}
                      placeholder="归属孩子"
                      disabled={bookBusy || !students.length}
                      onChange={(id) => void transferBook(book, id)}
                      options={students.map((student) => ({ value: student.id, label: student.name }))}
                    />
                    <span className="text-muted">创建于 {formatTime(book.createdAt)}</span>
                    <Space size={4}>
                      <Button size="small" icon={<EditOutlined />} onClick={() => startRename(book)}>
                        重命名
                      </Button>
                      <Popconfirm
                        title="删除作业本"
                        description={`将同时删除「${book.name}」下的全部作业记录，不可恢复。`}
                        okText="删除"
                        cancelText="取消"
                        okButtonProps={{ danger: true }}
                        onConfirm={() => void removeBook(book)}
                      >
                        <Button size="small" danger icon={<DeleteOutlined />} disabled={bookBusy || books.length <= 1}>
                          删除
                        </Button>
                      </Popconfirm>
                    </Space>
                  </div>
                ),
              )}
              {loaded && !books.length && <Alert type="warning" showIcon={false} message="还没有作业本，给孩子建一本吧" />}
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>最近记录</h2>
            <p className="panel-sub">最新 20 条作业记录</p>
          </div>
          <Table<RecentRow>
            size="small"
            rowKey="id"
            columns={recentColumns}
            dataSource={recentItems}
            loading={!loaded}
            pagination={false}
            className="panel-table"
          />
        </section>

        <AccountsPanel books={books} students={students.map((s) => ({ id: s.id, name: s.name }))} />

        <section className="panel">
          <div className="panel-head">
            <h2>模型配置</h2>
            <p className="panel-sub">API Key 加密保存在数据库，修改即时生效；上游接口地址由服务端环境固定，无需也无法在此修改</p>
          </div>
          <div className="config-body">
            <div className="config-current">
              <p>
                当前模型：<code>{config?.model || '—'}</code>
              </p>
              <p>
                API Key：
                {config?.hasApiKey ? (
                  <code>{config.apiKeyPreview}</code>
                ) : (
                  <span className="text-muted">未配置（本地模拟模式）</span>
                )}
              </p>
            </div>
            <Form layout="vertical">
              <Form.Item
                label={
                  <span>
                    新 API Key
                    {config?.hasApiKey && <em>（已配置 {config.apiKeyPreview}，留空表示不修改）</em>}
                  </span>
                }
              >
                <Input.Password
                  value={apiKey}
                  placeholder={config?.hasApiKey ? '••••••••' : 'sk-...'}
                  onChange={(e) => {
                    setApiKey(e.target.value)
                    setFormTouched(true)
                  }}
                />
              </Form.Item>
              <Form.Item label="模型名称">
                <Input
                  value={model}
                  placeholder="gpt-4o-mini"
                  onChange={(e) => {
                    setModel(e.target.value)
                    setFormTouched(true)
                  }}
                />
              </Form.Item>
              <Space>
                <Button type="primary" loading={saving} onClick={() => void saveConfig()}>
                  保存配置
                </Button>
                {config?.hasApiKey && (
                  <Popconfirm
                    title="清除 API Key"
                    description="清除后回退到环境变量配置（如已设置）。"
                    okText="清除"
                    cancelText="取消"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => void clearApiKey()}
                  >
                    <Button danger disabled={saving}>
                      清除 Key
                    </Button>
                  </Popconfirm>
                )}
              </Space>
            </Form>
          </div>
        </section>
      </main>
    </div>
  )
}
