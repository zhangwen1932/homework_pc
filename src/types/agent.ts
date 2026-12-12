/** Agent 对话域类型：工具调用轨迹、聊天消息与运行结果 */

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

/** Agent 执行工具时的上下文：UI 当前所在的日期与本子 */
export interface ToolContext {
  /** UI 当前查看的日期，作为未显式指定日期时的默认值 */
  date: string
  /** 当前选中的作业本 id，Agent 的所有读写都发生在这本子上 */
  bookId: string
  /** 当前选中的作业本名称，用于系统提示词 */
  bookName?: string
}
