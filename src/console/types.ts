/** 管理端 API 响应契约（与 server/src/routes/admin.ts 对齐） */

export interface AdminCounts {
  families: number
  students: number
  accounts: number
  books: number
  homework: number
  mistakes: number
}

export interface AdminFamily {
  id: string
  name: string
  createdAt: number
  studentCount: number
  accountCount: number
}

export interface AdminStudent {
  id: string
  familyId: string
  name: string
  createdAt: number
  bookCount: number
}

export interface AdminBook {
  id: string
  name: string
  studentId: string
  studentName: string
  familyId: string
  createdAt: number
}

export interface AdminHomeworkItem {
  id: string
  bookId: string
  bookName: string
  studentId: string
  studentName: string
  familyId: string
  date: string
  dates: string | null
  subject: string
  title: string
  status: string
  estimatedMinutes: number | null
  actualMinutes: number | null
  completedAt: number | null
  version: number
  createdAt: number
  updatedAt: number
}

export interface AdminMistakeItem {
  id: string
  bookId: string
  bookName: string
  studentName: string
  subject: string
  type: string
  content: string
  note: string | null
  createdAt: number
}

export interface AdminAccountItem {
  id: string
  familyId: string
  familyName: string
  username: string
  role: 'parent' | 'child' | 'admin'
  studentId: string | null
  studentName: string | null
  enabled: boolean
  createdAt: number
  books?: string[]
}

export interface AdminAuditItem {
  id: string
  accountId: string | null
  accountUsername: string | null
  action: string
  target: string | null
  requestId: string | null
  detail: string | null
  createdAt: number
}

export interface AdminLlmUsage {
  byPeriod: { period: string; requests: number; tokens: number }[]
  byAccount: { accountId: string; username: string; requests: number; tokens: number }[]
}

export interface LlmConfigView {
  model: string
  hasApiKey: boolean
  apiKeyPreview: string
}

/** 签名游标分页的统一信封 */
export interface Paged<T> {
  items: T[]
  hasMore: boolean
  nextCursor?: string
}

export function formatTime(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
