export type HomeworkStatus = 'todo' | 'doing' | 'paused' | 'done'

/** 完成方式：timed=家里计时完成（点开始→点完成），school=学校直接完成，untimed_home=家里未计时完成 */
export type CompletionType = 'timed' | 'school' | 'untimed_home'

/** 家长核对动作：pass=核对通过，redo=打回重做，undo=撤销核对 */
export type VerifyAction = 'pass' | 'redo' | 'undo'

/** 孩子（学生）：按人维度组织，便于后期按孩子分析学习情况 */
export interface Student {
  id: string
  name: string
  createdAt: number
  updatedAt: number
}

/** 作业本（挂在孩子名下，一个孩子可有多本，如校内作业本、校外作业本） */
export interface HomeworkBook {
  id: string
  name: string
  /** 归属的孩子 id */
  studentId?: string
  createdAt: number
  updatedAt: number
}

export interface HomeworkItem {
  id: string
  /** 归属的作业本 id */
  bookId?: string
  /** 布置日期（主日期），格式 YYYY-MM-DD */
  date: string
  /** 跨天扩展日期（不含 date）：周末作业等同一份作业要安排到多天完成时使用 */
  dates?: string[]
  subject: string
  title: string
  status: HomeworkStatus
  /** 预计用时（分钟） */
  estimatedMinutes?: number
  /** 实际用时（分钟）；状态流转到 done 时由后端按 完成时间-开始时间 自动推算 */
  actualMinutes?: number
  /** 开始时间（毫秒时间戳），状态流转到 doing 时由后端记录 */
  startedAt?: number
  /** 暂停起点（毫秒时间戳），仅暂停中（paused）存在 */
  pausedAt?: number
  /** 累计暂停时长（秒），继续时由后端累加；实际用时 = 完成时间 - 开始时间 - 暂停时长 */
  pausedSeconds?: number
  /** 完成时间（毫秒时间戳），状态流转到 done 时由后端记录 */
  completedAt?: number
  /** 完成方式：家里计时（点开始后完成，自动判定）/ 学校完成 / 家里未计时（直接完成时弹窗选择） */
  completionType?: CompletionType
  /** 被家长打回重做的次数 */
  redoCount?: number
  /** 打回前累计的实际用时（分钟）；打回后重新完成时与本轮新计时合并计入 actualMinutes */
  redoMinutes?: number
  /** 最近一次被家长打回的时间（毫秒时间戳） */
  redoAt?: number
  note?: string
  /** 作业内容图片（压缩后的 dataURL 数组，最多 9 张），点击可放大查看 */
  images?: string[]
  /** 家长核对时间（毫秒时间戳），undefined 表示未核对 */
  verifiedAt?: number
  /** 家长标记需后期跟进的时间（毫秒时间戳），undefined 表示未标记 */
  followUpAt?: number
  /** AI 点评评语（详情页「AI 点评」上传照片后由 AI 识别写入） */
  feedback?: string
  /** AI 点评给出的优化空间：具体可操作的改进建议 */
  feedbackSuggestion?: string
  /** AI 点评时间（毫秒时间戳），undefined 表示未点评 */
  feedbackAt?: number
  /** AI 点评时上传的作业照片（dataURL 数组，最多 36 张），点评时随评语一并落库 */
  reviewImages?: string[]
  createdAt: number
  updatedAt: number
}

/** 作业的归属日期全集：布置日 + 跨天扩展日期，去重升序；看板/日历/统计都按它命中 */
export function homeworkDates(item: Pick<HomeworkItem, 'date' | 'dates'>): string[] {
  return [...new Set([item.date, ...(item.dates ?? [])])].sort()
}

/** 错题类型：word=易错词（语文/英语） problem=易错题（数学等） */
export type MistakeType = 'word' | 'problem'

/** 错题本条目：AI 点评作业时按学科规则积累，按作业本归属 */
export interface MistakeItem {
  id: string
  /** 归属的作业本 id */
  bookId: string
  subject: string
  type: MistakeType
  /** 易错词 / 易错题内容 */
  content: string
  /** 补充说明（错因、正确写法等） */
  note?: string
  /** 来源作业 id（详情页 AI 点评区回显用） */
  sourceHomeworkId?: string
  /** 来源作业日期，格式 YYYY-MM-DD */
  sourceDate?: string
  createdAt: number
}

/** 一次工具调用的记录，用于在对话里展示 Agent 的执行过程 */
export interface ToolTraceItem {
  id: string
  name: string
  args: Record<string, unknown>
  ok: boolean
  /** 中文结果摘要，直接展示给用户 */
  summary: string
  /** 结构化结果，回传给模型 */
  data?: unknown
}

export type AgentMode = 'llm' | 'none' | 'manual'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  /** 用户消息附带的图片（dataURL），用于气泡回显 */
  image?: string
  trace?: ToolTraceItem[]
  mode?: AgentMode
  tone?: 'normal' | 'error'
  /** 请求失败时可重试的原始指令文本 */
  retryText?: string
  /** 请求失败时可重试的原始图片（dataURL），重试无需重新传图 */
  retryImage?: string
}

export interface AgentRunResult {
  reply: string
  trace: ToolTraceItem[]
  mode: AgentMode
  tone?: 'normal' | 'error'
}
