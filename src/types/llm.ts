/** LLM 对接相关类型（OpenAI 兼容格式），与请求实现 lib/llm.ts 分离存放 */

export interface LlmStatus {
  configured: boolean
  model: string
  baseUrl: string
}

export interface ToolCall {
  id: string
  type: 'function'
  function: {
    name: string
    arguments: string
  }
}

/** 多模态消息内容段（文字 + 图片），兼容 OpenAI vision 格式 */
export type LlmContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | LlmContentPart[] | null
  tool_calls?: ToolCall[]
  tool_call_id?: string
}

export interface LlmReply {
  content: string
  toolCalls: ToolCall[]
}

/** /api/llm/chat 响应体（含代理错误包装与 OpenAI choices 两种形态） */
export interface LlmChatPayload {
  ok?: boolean
  reason?: string
  message?: string
  error?: { message?: string }
  choices?: Array<{
    message?: {
      content?: string | null
      tool_calls?: ToolCall[]
    }
  }>
}

/** 发给模型的工具（函数）定义，OpenAI tools 格式 */
export interface ToolSchema {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}
