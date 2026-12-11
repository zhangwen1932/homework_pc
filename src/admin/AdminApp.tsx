import { BookOutlined, CalendarOutlined, DeleteOutlined, EditOutlined, FolderOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, App, Button, Form, Input, Popconfirm, Select, Space, Table, Tag } from 'antd'
import type { TableProps } from 'antd'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { bookStore, useBooks, useCurrentBookId, useCurrentStudentId, useStudents } from '../lib/store'
import { COMPLETION_LABELS, COMPLETION_TAG_COLOR } from '../lib/tools'
import { homeworkDates, type HomeworkBook, type HomeworkItem, type HomeworkStatus, type Student, type VerifyAction } from '../types'
import BookDetailPanel from './BookDetailPanel'
import LoginForm from './LoginForm'
import type { Me } from './LoginForm'
import DayDetail from './DayDetail'
import MistakeBook from './MistakeBook'
import OverviewDashboard from './OverviewDashboard'
import SubjectDetail from './SubjectDetail'

/** 家长模式右侧菜单的视图；books = 按作业本查看（左侧子菜单里选具体本子） */
type ParentView = 'overview' | 'mistakes' | 'books'

/** 开发期直连后端(5173 → 3001，后端已开 CORS)；生产环境同源部署走相对路径 */
const API_BASE = import.meta.env.DEV ? 'http://localhost:3001' : ''

interface LlmStatus {
  configured: boolean
  model: string
  baseUrl: string
}

/** GET /api/llm/config 返回的脱敏视图 */
interface LlmConfigView {
  baseUrl: string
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
    title: '预计/实际(分)',
    render: (_, item) => (
      <>
        {item.estimatedMinutes ?? '—'} / {item.actualMinutes ?? '—'}
      </>
    ),
  },
  { title: '备注', dataIndex: 'note', className: 'cell-note', ellipsis: true, render: (note: string) => note || '—' },
  { title: '记录时间', dataIndex: 'createdAt', render: (createdAt: number) => formatTime(createdAt) },
]

/** 不带 date 时接口返回按日期分组的对象，跨天作业会在多个日期下重复出现，这里摊平并按 id 去重 */
function flattenHomework(json: { data?: HomeworkItem[] | Record<string, HomeworkItem[]> }) {
  const list = Array.isArray(json.data) ? json.data : Object.values(json.data ?? {}).flat()
  return [...new Map(list.map((item) => [item.id, item])).values()]
}

export default function AdminApp() {
  const { message } = App.useApp()
  /** 打开页面始终是家长模式（免登录）；点「管理端」入口并通过登录/会话检查后才进入管理端 */
  const [me, setMe] = useState<Me | null>(null)
  /** 家长模式点「管理端」入口后弹出管理员登录页 */
  const [showLogin, setShowLogin] = useState(false)
  /** 点「管理端」入口时检查是否已有管理员会话 */
  const [checkingAdmin, setCheckingAdmin] = useState(false)
  const [items, setItems] = useState<HomeworkItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState<LlmStatus | null>(null)
  const [config, setConfig] = useState<LlmConfigView | null>(null)

  /** 模型配置表单 */
  const [apiKey, setApiKey] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [model, setModel] = useState('')
  const [formTouched, setFormTouched] = useState(false)
  const [saving, setSaving] = useState(false)

  /** 孩子管理（仅管理员面板）：孩子是作业本的上级维度，一个孩子可有多本作业本 */
  const [students, setStudents] = useState<Student[]>([])
  const [bookCounts, setBookCounts] = useState<Record<string, number>>({})
  const [newStudentName, setNewStudentName] = useState('')
  const [renamingStudentId, setRenamingStudentId] = useState<string | null>(null)
  const [renameStudentValue, setRenameStudentValue] = useState('')
  const [studentBusy, setStudentBusy] = useState(false)

  /** 作业本管理（仅管理员面板）：新建 / 重命名 / 删除 / 转移归属 */
  const [books, setBooks] = useState<HomeworkBook[]>([])
  const [newBookStudentId, setNewBookStudentId] = useState<string | null>(null)
  const [newBookName, setNewBookName] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [bookBusy, setBookBusy] = useState(false)

  /** 家长模式（免登录）：订阅孩子与作业本，按「孩子 → 作业本」两级切换 */
  const switchableStudents = useStudents()
  const currentStudentId = useCurrentStudentId()
  const switchableBooks = useBooks()
  const currentBookId = useCurrentBookId()
  useEffect(() => {
    if (me?.role !== 'admin') void bookStore.refresh()
  }, [me])

  /** 学科详情页：家长从学科分布或当日详情点「详情」进入，null 为非学科视图 */
  const [activeSubject, setActiveSubject] = useState<string | null>(null)
  /** 当日详情页：家长从每日概览点「详情」进入，null 为列表视图 */
  const [activeDate, setActiveDate] = useState<string | null>(null)

  /** 家长模式右侧菜单当前视图（每日概览 / 错题本） */
  const [parentView, setParentView] = useState<ParentView>('overview')

  /** 家长模式（免登录）：统计卡跟随当前孩子，汇总孩子全部作业本的数据，切换孩子后重新拉取 */
  useEffect(() => {
    if (me?.role === 'admin' || !currentStudentId) return
    fetch(`${API_BASE}/api/homework?studentId=${encodeURIComponent(currentStudentId)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('接口请求失败')
        setItems(flattenHomework((await res.json()) as { data?: HomeworkItem[] | Record<string, HomeworkItem[]> }))
        setError('')
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
  }, [me, currentStudentId])

  const load = useCallback(async (isAdmin: boolean) => {
    try {
      const statusRes = await fetch(`${API_BASE}/api/llm/status`)
      if (!statusRes.ok) throw new Error('接口请求失败')
      setStatus((await statusRes.json()) as LlmStatus)
      /** 模型配置仅管理端可见；家长模式可见统计卡并切换当前作业本 */
      if (isAdmin) {
        const [configRes, hwRes, booksRes, studentsRes] = await Promise.all([
          fetch(`${API_BASE}/api/llm/config`),
          fetch(`${API_BASE}/api/homework`),
          fetch(`${API_BASE}/api/books`),
          fetch(`${API_BASE}/api/students`),
        ])
        if (!configRes.ok || !hwRes.ok || !booksRes.ok || !studentsRes.ok) throw new Error('接口请求失败')
        const configJson = (await configRes.json()) as LlmConfigView
        setItems(flattenHomework((await hwRes.json()) as { data?: HomeworkItem[] | Record<string, HomeworkItem[]> }))
        const booksJson = (await booksRes.json()) as { books?: HomeworkBook[] }
        setBooks(booksJson.books ?? [])
        const studentsJson = (await studentsRes.json()) as { students?: Student[]; bookCounts?: Record<string, number> }
        setStudents(studentsJson.students ?? [])
        setBookCounts(studentsJson.bookCounts ?? {})
        setConfig(configJson)
      } else {
        /** 家长模式的作业数据由上方 effect 按当前作业本拉取 */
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
    void load(me?.role === 'admin')
  }, [me, load])

  /** 点「管理端」入口：已有管理员会话直接进，否则弹出登录页（进入页面时始终是家长模式） */
  const enterAdmin = useCallback(async () => {
    setCheckingAdmin(true)
    try {
      const res = await fetch(`${API_BASE}/api/auth/me`, { credentials: 'include' })
      if (res.ok) {
        const json = (await res.json()) as { username?: string; role?: Me['role'] }
        if (json.username && json.role === 'admin') {
          setMe({ username: json.username, role: json.role })
          return
        }
      }
    } catch {
      // 请求失败按未登录处理，走登录页
    } finally {
      setCheckingAdmin(false)
    }
    setShowLogin(true)
  }, [])

  /** 退出管理端：清掉管理员会话，回到免登录的家长模式 */
  const logout = useCallback(async () => {
    try {
      await fetch(`${API_BASE}/api/auth/logout`, { method: 'POST', credentials: 'include' })
    } finally {
      setMe(null)
      setItems([])
      setShowLogin(false)
    }
  }, [])

  /**
   * 家长核对作业（详情页作业记录表「核对」按钮）：
   * pass=核对通过；redo=打回重做（作业流转回未完成列表，计时在原基础上累计）；
   * 已核对状态下 action=undo 表示撤销核对。
   */
  const verifyHomework = async (item: HomeworkItem, action: VerifyAction) => {
    const isRedo = action === 'redo'
    try {
      const res = await fetch(`${API_BASE}/api/homework/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isRedo
            ? { verifyAction: 'redo' }
            : action === 'undo'
              ? { verified: false }
              : { verifyAction: 'pass' },
        ),
      })
      if (!res.ok) {
        // 透传服务端返回的具体错误信息，便于定位（如数据异常、权限问题等）
        const json = (await res.json().catch(() => null)) as { message?: string } | null
        throw new Error(json?.message || '接口请求失败')
      }
      const json = (await res.json()) as { item?: HomeworkItem }
      if (!json.item) throw new Error('返回数据异常')
      setItems((prev) => prev.map((it) => (it.id === item.id ? json.item! : it)))
      if (isRedo) {
        message.warning(`已打回重做，作业回到未完成列表（第 ${json.item.redoCount ?? 1} 次打回）`)
      } else {
        message.success(json.item.verifiedAt ? '已标记为核对完成' : '已撤销核对')
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err))
    }
  }

  /** 跟进标记：切换某条记录的「需跟进」状态（详情页作业记录表「跟进」按钮） */
  const toggleFollowUp = async (item: HomeworkItem) => {
    try {
      const res = await fetch(`${API_BASE}/api/homework/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ followUp: !item.followUpAt }),
      })
      if (!res.ok) throw new Error('接口请求失败')
      const json = (await res.json()) as { item?: HomeworkItem }
      if (!json.item) throw new Error('返回数据异常')
      setItems((prev) => prev.map((it) => (it.id === item.id ? json.item! : it)))
      message.success(json.item.followUpAt ? '已标记为需跟进' : '已取消跟进标记')
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err))
    }
  }

  /** 表单未被动过时跟随数据库配置刷新，避免覆盖用户正在编辑的内容 */
  useEffect(() => {
    if (!config || formTouched) return
    setBaseUrl(config.baseUrl)
    setModel(config.model)
  }, [config, formTouched])

  const saveConfig = useCallback(async () => {
    const payload: Record<string, string> = {}
    if (apiKey.trim()) payload.apiKey = apiKey.trim()
    if (config && baseUrl !== config.baseUrl) payload.baseUrl = baseUrl
    if (config && model !== config.model) payload.model = model
    if (!Object.keys(payload).length) {
      message.info('没有需要保存的修改')
      return
    }
    setSaving(true)
    try {
      const res = await fetch(`${API_BASE}/api/llm/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message || '保存失败')
      setApiKey('')
      setFormTouched(false)
      message.success('已保存，配置即时生效')
      await load(me?.role === 'admin')
    } catch (err) {
      message.error(`保存失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setSaving(false)
    }
  }, [apiKey, baseUrl, config, load, me, message, model])

  const clearApiKey = useCallback(async () => {
    setSaving(true)
    try {
      const res = await fetch(`${API_BASE}/api/llm/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: '' }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message || '清除失败')
      setApiKey('')
      setFormTouched(false)
      message.success('已清除 API Key，回退到环境变量/默认值')
      await load(me?.role === 'admin')
    } catch (err) {
      message.error(`清除失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setSaving(false)
    }
  }, [load, me, message])

  /** 新建作业本（挂到指定孩子名下）；写操作需要管理员 Cookie，dev 跨端口必须带 credentials */
  const createBook = useCallback(async () => {
    const name = newBookName.trim()
    if (!newBookStudentId) {
      message.warning('请先选择归属的孩子')
      return
    }
    if (!name) {
      message.warning('请先输入作业本名称，比如「校内作业本」「校外作业本」')
      return
    }
    setBookBusy(true)
    try {
      const res = await fetch(`${API_BASE}/api/books`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name, studentId: newBookStudentId }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message || '创建失败')
      setNewBookName('')
      message.success(`已创建作业本「${name}」`)
      await load(me?.role === 'admin')
    } catch (err) {
      message.error(`创建失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBookBusy(false)
    }
  }, [load, me, message, newBookName, newBookStudentId])

  const startRename = useCallback((book: HomeworkBook) => {
    setRenamingId(book.id)
    setRenameValue(book.name)
  }, [])

  const renameBook = useCallback(async () => {
    if (!renamingId) return
    const name = renameValue.trim()
    if (!name) {
      message.warning('作业本名称不能为空')
      return
    }
    setBookBusy(true)
    try {
      const res = await fetch(`${API_BASE}/api/books/${renamingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message || '重命名失败')
      setRenamingId(null)
      message.success('已重命名')
      await load(true)
    } catch (err) {
      message.error(`重命名失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBookBusy(false)
    }
  }, [load, message, renameValue, renamingId])

  /** 删除作业本会连带清掉其中的作业记录 */
  const removeBook = useCallback(
    async (book: HomeworkBook) => {
      setBookBusy(true)
      try {
        const res = await fetch(`${API_BASE}/api/books/${book.id}`, {
          method: 'DELETE',
          credentials: 'include',
        })
        const json = await res.json()
        if (!res.ok) throw new Error(json.message || '删除失败')
        message.success(`已删除作业本「${book.name}」及其全部作业与错题`)
        await load(true)
      } catch (err) {
        message.error(`删除失败：${err instanceof Error ? err.message : String(err)}`)
      } finally {
        setBookBusy(false)
      }
    },
    [load, message],
  )

  /** 新建孩子；作业本挂在孩子名下，是比作业本高一级的维度 */
  const createStudent = useCallback(async () => {
    const name = newStudentName.trim()
    if (!name) {
      message.warning('请先输入孩子名称，比如「大宝」')
      return
    }
    setStudentBusy(true)
    try {
      const res = await fetch(`${API_BASE}/api/students`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message || '创建失败')
      setNewStudentName('')
      message.success(`已添加孩子「${name}」`)
      await load(true)
    } catch (err) {
      message.error(`创建失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setStudentBusy(false)
    }
  }, [load, message, newStudentName])

  const startRenameStudent = useCallback((student: Student) => {
    setRenamingStudentId(student.id)
    setRenameStudentValue(student.name)
  }, [])

  const renameStudent = useCallback(async () => {
    if (!renamingStudentId) return
    const name = renameStudentValue.trim()
    if (!name) {
      message.warning('孩子名称不能为空')
      return
    }
    setStudentBusy(true)
    try {
      const res = await fetch(`${API_BASE}/api/students/${renamingStudentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message || '重命名失败')
      setRenamingStudentId(null)
      message.success('已重命名')
      await load(true)
    } catch (err) {
      message.error(`重命名失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setStudentBusy(false)
    }
  }, [load, message, renameStudentValue, renamingStudentId])

  /** 删除孩子：名下还有作业本时后端会拒绝，前端按钮也直接禁用 */
  const removeStudent = useCallback(
    async (student: Student) => {
      setStudentBusy(true)
      try {
        const res = await fetch(`${API_BASE}/api/students/${student.id}`, { method: 'DELETE', credentials: 'include' })
        const json = await res.json()
        if (!res.ok) throw new Error(json.message || '删除失败')
        message.success(`已删除孩子「${student.name}」`)
        await load(true)
      } catch (err) {
        message.error(`删除失败：${err instanceof Error ? err.message : String(err)}`)
      } finally {
        setStudentBusy(false)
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
        const res = await fetch(`${API_BASE}/api/books/${book.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ studentId }),
        })
        const json = await res.json()
        if (!res.ok) throw new Error(json.message || '转移失败')
        message.success(`已把「${book.name}」转移到「${students.find((s) => s.id === studentId)?.name ?? '孩子'}」名下`)
        await load(true)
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

  /** 渲染门控：默认家长模式免登录直进；点「管理端」入口并登录成功后才显示管理端 */
  const isAdmin = me?.role === 'admin'
  if (showLogin && !isAdmin) {
    return (
      <LoginForm
        onSuccess={(admin) => {
          setMe(admin)
          setShowLogin(false)
        }}
        onBack={() => setShowLogin(false)}
      />
    )
  }

  return (
    <div className="admin">
      <header className="admin-head">
        <div>
          <h1>作业小管家 · {isAdmin ? '管理端' : '家长端'}</h1>
        </div>
        <div className="head-side">
          <Tag color={status?.configured ? 'success' : 'warning'} style={{ marginInlineEnd: 0 }}>
            {status ? (status.configured ? `真实模型 · ${status.model}` : '未配置 API Key') : '检测中…'}
          </Tag>
          <Tag color={isAdmin ? 'geekblue' : 'green'} style={{ marginInlineEnd: 0 }}>
            {isAdmin ? `管理员 · ${me?.username}` : '家长'}
          </Tag>
          {!isAdmin && (
            <Space size={4}>
              <span className="text-muted">孩子</span>
              <Select
                size="small"
                style={{ minWidth: 96 }}
                placeholder="选择孩子"
                value={currentStudentId || undefined}
                onChange={(id) => {
                  bookStore.selectStudent(id)
                  setActiveDate(null)
                  setActiveSubject(null)
                }}
                options={switchableStudents.map((student) => ({ value: student.id, label: student.name }))}
              />
            </Space>
          )}
          {isAdmin && (
            <Button size="small" icon={<ReloadOutlined />} onClick={() => void load(true)}>
              刷新数据
            </Button>
          )}
          {isAdmin && (
            <Button size="small" onClick={() => void logout()}>
              退出管理端
            </Button>
          )}
          {!isAdmin && (
            <Button size="small" type="primary" ghost loading={checkingAdmin} onClick={() => void enterAdmin()}>
              管理端
            </Button>
          )}
          <Button size="small" href="/">
            返回首页
          </Button>
        </div>
      </header>

      {error && (
        <Alert type="error" showIcon style={{ marginBottom: 16 }} message={`数据加载失败：${error}`} description="请确认后端服务已启动" />
      )}

      {!isAdmin && activeSubject && (
        <SubjectDetail
          subject={activeSubject}
          date={activeDate ?? undefined}
          bookName={switchableBooks.find((book) => book.id === currentBookId)?.name}
          items={viewItems.filter(
            (item) =>
              item.subject === activeSubject && (!activeDate || homeworkDates(item).includes(activeDate)),
          )}
          onVerify={verifyHomework}
          onToggleFollowUp={toggleFollowUp}
          onBack={() => setActiveSubject(null)}
        />
      )}

      {!isAdmin && !activeSubject && activeDate && (
        <DayDetail
          date={activeDate}
          bookName={switchableBooks.find((book) => book.id === currentBookId)?.name}
          items={viewItems.filter((item) => homeworkDates(item).includes(activeDate))}
          onSelectSubject={(subject) => setActiveSubject(subject)}
          onBack={() => setActiveDate(null)}
        />
      )}

      {!isAdmin && !activeSubject && !activeDate && (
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
                  className={parentView === 'books' && currentBookId === book.id ? 'parent-menu-sub-item active' : 'parent-menu-sub-item'}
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
            {/* 每日概览：孩子维度 dashboard（汇总全部本子，预留图表位）；作业本：单本精细明细；错题本独立视图 */}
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
        {isAdmin && (
          <>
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
                  {books.length <= 1 && <span className="text-muted">仅剩一本时不可删除，避免孩子端无本可用。</span>}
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
          </>
        )}

        {isAdmin && (
          <section className="panel">
            <div className="panel-head">
              <h2>模型配置</h2>
              <p className="panel-sub">保存在数据库，修改即时生效</p>
            </div>
            <div className="config-body">
              <div className="config-current">
                <p>
                  当前模型：<code>{config?.model || '—'}</code>
                </p>
                <p>
                  接口地址：<code>{config?.baseUrl || '—'}</code>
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
                <Form.Item label="接口地址 Base URL">
                  <Input
                    value={baseUrl}
                    placeholder="https://api.openai.com/v1"
                    onChange={(e) => {
                      setBaseUrl(e.target.value)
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
                      description="清除后回退到环境变量/默认值配置。"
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
        )}
      </main>
    </div>
  )
}
