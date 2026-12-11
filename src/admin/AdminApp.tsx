import { BookOutlined, CalendarOutlined, DeleteOutlined, EditOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, App, Button, Form, Input, Popconfirm, Progress, Select, Space, Statistic, Table, Tag } from 'antd'
import type { TableProps } from 'antd'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { bookStore, useBooks, useCurrentBookId, useCurrentStudentId, useStudents } from '../lib/store'
import { COMPLETION_LABELS, COMPLETION_TAG_COLOR } from '../lib/tools'
import { homeworkDates, type HomeworkBook, type HomeworkItem, type HomeworkStatus, type Student } from '../types'
import LoginForm from './LoginForm'
import type { Me } from './LoginForm'
import DayDetail from './DayDetail'
import MistakeBook from './MistakeBook'
import SubjectDetail from './SubjectDetail'

/** 家长模式右侧菜单的视图 */
type ParentView = 'overview' | 'mistakes'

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

interface DailyRow {
  date: string
  total: number
  done: number
  doing: number
  todo: number
  /** 完成方式分布：家里计时 / 学校完成 / 家里未计时 */
  timed: number
  school: number
  untimedHome: number
  unverified: number
  /** 需跟进的作业条数，大于 0 时日期显示红点 */
  followUps: number
  minutes: number
  doneRate: number
}

interface SubjectRow {
  subject: string
  total: number
  done: number
  minutes: number
}

function summarize(items: HomeworkItem[]) {
  const done = items.filter((item) => item.status === 'done').length
  const doing = items.filter((item) => item.status === 'doing' || item.status === 'paused').length
  return { total: items.length, done, doing, todo: items.length - done - doing }
}

function formatMinutes(minutes: number) {
  if (!minutes) return '—'
  if (minutes < 60) return `${minutes} 分钟`
  const rest = minutes % 60
  return rest ? `${Math.floor(minutes / 60)} 小时 ${rest} 分` : `${Math.floor(minutes / 60)} 小时`
}

function formatTime(ts: number) {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function groupBy(items: HomeworkItem[], key: (item: HomeworkItem) => string) {
  const map = new Map<string, HomeworkItem[]>()
  for (const item of items) {
    const group = key(item)
    const list = map.get(group)
    if (list) list.push(item)
    else map.set(group, [item])
  }
  return map
}

function buildDailyColumns(onOpenDate: (date: string) => void): TableProps<DailyRow>['columns'] {
  return [
    {
      title: '日期',
      dataIndex: 'date',
      render: (_, row) => (
        <span className="date-cell">
          {row.date}
          {row.followUps > 0 && (
            <span className="date-dot" title={`当天有 ${row.followUps} 项作业需跟进`} />
          )}
        </span>
      ),
    },
    { title: '总数', dataIndex: 'total' },
    { title: '完成', dataIndex: 'done' },
    {
      title: '完成方式',
      dataIndex: 'timed',
      render: (_, row) => {
        const marked = row.timed + row.school + row.untimedHome
        if (!row.done || !marked) return '—'
        return (
          <span className="cell-completion">
            {row.timed > 0 && <Tag color="green">计时 {row.timed}</Tag>}
            {row.school > 0 && <Tag color="geekblue">学校 {row.school}</Tag>}
            {row.untimedHome > 0 && <Tag color="gold">未计时 {row.untimedHome}</Tag>}
          </span>
        )
      },
    },
    { title: '进行中', dataIndex: 'doing' },
    { title: '待办', dataIndex: 'todo' },
    {
      title: '未核对',
      dataIndex: 'unverified',
      render: (_, row) =>
        row.unverified > 0 ? <span className="cell-unverified">{row.unverified}</span> : row.unverified,
    },
    {
      title: '完成率',
      dataIndex: 'doneRate',
      render: (_, row) => (
        <div className="bar-cell">
          <Progress
            percent={row.doneRate}
            size="small"
            showInfo={false}
            strokeColor={{ '0%': '#6366f1', '100%': '#10b981' }}
            style={{ width: 90, marginInlineEnd: 8 }}
          />
          {row.doneRate}%
        </div>
      ),
    },
    { title: '实际用时', dataIndex: 'minutes', render: (minutes: number) => formatMinutes(minutes) },
    {
      title: '操作',
      width: 80,
      render: (_, row) => (
        <Button size="small" type="link" onClick={() => onOpenDate(row.date)}>
          详情
        </Button>
      ),
    },
  ]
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

  /** 家长模式（免登录）：统计卡跟随当前作业本，切换本子后重新拉取该书数据 */
  useEffect(() => {
    if (me?.role === 'admin' || !currentBookId) return
    fetch(`${API_BASE}/api/homework?bookId=${encodeURIComponent(currentBookId)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('接口请求失败')
        setItems(flattenHomework((await res.json()) as { data?: HomeworkItem[] | Record<string, HomeworkItem[]> }))
        setError('')
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
  }, [me, currentBookId])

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

  /** 家长核对作业：切换某条记录的已核对状态（详情页作业记录表「核对」按钮） */
  const toggleVerified = async (item: HomeworkItem) => {
    try {
      const res = await fetch(`${API_BASE}/api/homework/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ verified: !item.verifiedAt }),
      })
      if (!res.ok) throw new Error('接口请求失败')
      const json = (await res.json()) as { item?: HomeworkItem }
      if (!json.item) throw new Error('返回数据异常')
      setItems((prev) => prev.map((it) => (it.id === item.id ? json.item! : it)))
      message.success(json.item.verifiedAt ? '已标记为核对完成' : '已撤销核对')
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

  const overview = useMemo(() => {
    const s = summarize(items)
    const minutes = items.reduce((sum, item) => sum + (item.actualMinutes ?? 0), 0)
    return {
      ...s,
      /** 跨天作业的每个归属日期都算一天 */
      days: new Set(items.flatMap((item) => homeworkDates(item))).size,
      minutes,
      doneRate: s.total ? Math.round((s.done / s.total) * 100) : 0,
      /** 完成方式分布：家里计时 / 学校完成 / 家里未计时 */
      timed: items.filter((item) => item.completionType === 'timed').length,
      school: items.filter((item) => item.completionType === 'school').length,
      untimedHome: items.filter((item) => item.completionType === 'untimed_home').length,
    }
  }, [items])

  const dailyRows = useMemo<DailyRow[]>(() => {
    /** 按归属日期分组：跨天作业（周末作业等）计入它安排的每一天 */
    const byDate = new Map<string, HomeworkItem[]>()
    for (const item of items) {
      for (const date of homeworkDates(item)) {
        const list = byDate.get(date)
        if (list) list.push(item)
        else byDate.set(date, [item])
      }
    }
    return [...byDate.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([date, list]) => {
        const s = summarize(list)
        return {
          date,
          ...s,
          timed: list.filter((item) => item.completionType === 'timed').length,
          school: list.filter((item) => item.completionType === 'school').length,
          untimedHome: list.filter((item) => item.completionType === 'untimed_home').length,
          unverified: list.filter((item) => !item.verifiedAt).length,
          followUps: list.filter((item) => item.followUpAt).length,
          minutes: list.reduce((sum, item) => sum + (item.actualMinutes ?? 0), 0),
          doneRate: s.total ? Math.round((s.done / s.total) * 100) : 0,
        }
      })
  }, [items])

  const subjectRows = useMemo<SubjectRow[]>(
    () =>
      [...groupBy(items, (item) => item.subject).entries()]
        .map(([subject, list]) => ({
          subject,
          total: list.length,
          done: list.filter((item) => item.status === 'done').length,
          minutes: list.reduce((sum, item) => sum + (item.actualMinutes ?? 0), 0),
        }))
        .sort((a, b) => b.total - a.total),
    [items],
  )

  const recentItems = useMemo<RecentRow[]>(
    () => [...items].sort((a, b) => b.createdAt - a.createdAt).slice(0, 20),
    [items],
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
              <span className="text-muted">作业本</span>
              <Select
                size="small"
                style={{ minWidth: 130 }}
                placeholder="选择作业本"
                value={currentBookId || undefined}
                onChange={(id) => {
                  bookStore.select(id)
                  setActiveDate(null)
                }}
                options={switchableBooks
                  .filter((book) => book.studentId === currentStudentId)
                  .map((book) => ({ value: book.id, label: book.name }))}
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
          items={items.filter(
            (item) =>
              item.subject === activeSubject && (!activeDate || homeworkDates(item).includes(activeDate)),
          )}
          onToggleVerified={toggleVerified}
          onToggleFollowUp={toggleFollowUp}
          onBack={() => setActiveSubject(null)}
        />
      )}

      {!isAdmin && !activeSubject && activeDate && (
        <DayDetail
          date={activeDate}
          bookName={switchableBooks.find((book) => book.id === currentBookId)?.name}
          items={items.filter((item) => homeworkDates(item).includes(activeDate))}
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
          </nav>

          <div className="parent-main">
            {parentView === 'overview' ? (
              <>
                <section className="stat-cards">
                  <div className="stat-card">
                    <Statistic title="总记录数" value={overview.total} valueStyle={{ fontSize: 22 }} />
                  </div>
                  <div className="stat-card">
                    <Statistic title="覆盖天数" value={overview.days} valueStyle={{ fontSize: 22 }} />
                  </div>
                  <div className="stat-card">
                    <Statistic title="总体完成率" value={overview.doneRate} suffix="%" valueStyle={{ fontSize: 22 }} />
                  </div>
                  <div className="stat-card">
                    <Statistic title="已完成" value={overview.done} valueStyle={{ fontSize: 22 }} />
                  </div>
                  <div className="stat-card">
                    <Statistic title="待办" value={overview.todo} valueStyle={{ fontSize: 22 }} />
                  </div>
                  <div className="stat-card">
                    <Statistic
                      title="完成方式（计时/学校/未计时）"
                      value={`${overview.timed} / ${overview.school} / ${overview.untimedHome}`}
                      valueStyle={{ fontSize: 22 }}
                    />
                  </div>
                  <div className="stat-card">
                    <Statistic title="累计实际用时" value={formatMinutes(overview.minutes)} valueStyle={{ fontSize: 22 }} />
                  </div>
                </section>

                <main className="admin-grid">
                  <section className="panel">
                    <div className="panel-head">
                      <h2>每日概览</h2>
                      <p className="panel-sub">当前作业本按日期统计作业完成情况，点「详情」查看当天各科情况</p>
                    </div>
                    <Table<DailyRow>
                      size="small"
                      rowKey="date"
                      columns={buildDailyColumns((date) => setActiveDate(date))}
                      dataSource={dailyRows}
                      loading={!loaded}
                      pagination={false}
                      className="panel-table"
                    />
                  </section>

                  <section className="panel">
                    <div className="panel-head">
                      <h2>学科分布</h2>
                      <p className="panel-sub">当前作业本各学科任务量与用时</p>
                    </div>
                    <div className="subject-list">
                      {subjectRows.map((row) => {
                        const percent = overview.total ? Math.round((row.total / overview.total) * 100) : 0
                        return (
                          <div key={row.subject} className="subject-row">
                            <div className="subject-row-head">
                              <strong>{row.subject}</strong>
                              <span>
                                {row.total} 项 · 完成 {row.done} · {formatMinutes(row.minutes)}
                              </span>
                            </div>
                            <Progress
                              percent={percent}
                              size="small"
                              strokeColor={{ '0%': '#6366f1', '100%': '#10b981' }}
                            />
                          </div>
                        )
                      })}
                      {loaded && !subjectRows.length && <Alert type="info" showIcon={false} message="暂无数据" />}
                    </div>
                  </section>
                </main>
              </>
            ) : (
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
