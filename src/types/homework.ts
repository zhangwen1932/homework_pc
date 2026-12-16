/** 作业域类型：孩子 / 作业本 / 作业 / 错题本及日常统计 */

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
  /** 乐观并发版本；更新/删除需以 If-Match 携带（任务 8.10） */
  version: number
  /** 服务端计算的当前轮用时（进行中实时推算，完成后=总-累计） */
  attemptMinutes?: number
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

/** 新增作业的请求体：bookId + 业务字段，id、版本与时间戳由后端生成（创建只允许 todo） */
export type HomeworkItemDraft = Omit<HomeworkItem, 'id' | 'version' | 'createdAt' | 'updatedAt' | 'status'> & {
  bookId: string
}

/** 单日作业统计：total=总条数，done=已完成条数，用于日历圈注颜色 */
export interface HomeworkDateStat {
  total: number
  done: number
}

/** 一日作业汇总（Agent 查询工具与统计口径共用） */
export interface DailySummary {
  date: string
  total: number
  done: number
  doing: number
  todo: number
  doneRate: number
  actualMinutes: number
  pending: Array<{ id: string; subject: string; title: string; status: HomeworkStatus }>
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
