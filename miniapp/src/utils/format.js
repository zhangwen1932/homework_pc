/** 展示格式与领域工具：与 Web 版 src/lib/tools.ts 同一套口径 */

/** 作业状态 → 中文标签 */
export const STATUS_LABELS = {
  todo: '未开始',
  doing: '进行中',
  paused: '休息中',
  done: '已完成',
}

/** 完成方式 → 中文标签 */
export const COMPLETION_LABELS = {
  timed: '家里计时',
  school: '学校完成',
  untimed_home: '家里未计时',
}

/** 状态 → 小程序标签底色/文字色 */
export const STATUS_COLORS = {
  todo: { bg: '#f3f4f6', text: '#6b7280' },
  doing: { bg: '#dbeafe', text: '#1d4ed8' },
  paused: { bg: '#fef3c7', text: '#b45309' },
  done: { bg: '#dcfce7', text: '#15803d' },
}

/** 完成方式 → 标签底色/文字色 */
export const COMPLETION_COLORS = {
  timed: { bg: '#dcfce7', text: '#15803d' },
  school: { bg: '#e0e7ff', text: '#4338ca' },
  untimed_home: { bg: '#fef9c3', text: '#a16207' },
}

const STATUS_ALIASES = {
  todo: 'todo',
  pending: 'todo',
  未开始: 'todo',
  未完成: 'todo',
  doing: 'doing',
  in_progress: 'doing',
  resume: 'doing',
  进行中: 'doing',
  继续: 'doing',
  paused: 'paused',
  pause: 'paused',
  暂停: 'paused',
  暂停中: 'paused',
  休息一下: 'paused',
  done: 'done',
  finished: 'done',
  已完成: 'done',
}

const SUBJECT_ALIASES = {
  语: '语文',
  数: '数学',
  英: '英语',
  科: '科学',
  社: '社会',
  道法: '道德与法治',
  政治: '道德与法治',
  信息: '信息技术',
  信技: '信息技术',
}

export function normalizeStatus(value) {
  if (typeof value !== 'string') return undefined
  return STATUS_ALIASES[value.trim().toLowerCase()]
}

export function normalizeSubject(value) {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim().replace(/(作业|功课|课)$/, '')
  if (!trimmed) return undefined
  return SUBJECT_ALIASES[trimmed] ?? trimmed
}

export function statusLabel(status) {
  return STATUS_LABELS[status] ?? status
}

/** 学科名 → 稳定色相（同一学科处处颜色一致） */
function subjectHue(subject) {
  let hash = 0
  for (const char of subject) hash = (hash * 31 + char.charCodeAt(0)) % 360
  return hash
}

export function subjectTextColor(subject) {
  return `hsl(${subjectHue(subject)} 55% 33%)`
}

/** 作业的归属日期全集：布置日 + 跨天扩展日期，去重升序 */
export function homeworkDates(item) {
  return [...new Set([item.date, ...(item.dates ?? [])])].sort()
}

/** 全局唯一 id（消息、轨迹等前端临时对象用） */
let nextId = 0
export function uid(prefix = 'id') {
  nextId += 1
  return `${prefix}_${Date.now().toString(36)}_${nextId}`
}

/** 动态色（进度条等） */
export const THEME = {
  primary: '#6366f1',
  success: '#10b981',
  danger: '#ef4444',
  warning: '#f59e0b',
}
