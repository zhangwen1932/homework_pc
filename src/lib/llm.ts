import type { LlmChatPayload, LlmMessage, LlmReply, LlmStatus } from '../types/llm'
import { API_BASE } from './api'

let cachedStatus: LlmStatus | undefined

/** 读取服务端代理的模型配置状态（孩子视图不含上游地址，任务 8.9）；请求失败按未配置处理 */
export async function getLlmStatus(force = false): Promise<LlmStatus> {
  if (cachedStatus && !force) return cachedStatus
  try {
    const res = await fetch(`${API_BASE}/api/llm/status`, { credentials: 'include' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const payload = (await res.json()) as { configured?: boolean; model?: string }
    cachedStatus = {
      configured: Boolean(payload.configured),
      model: payload.model ?? '',
    }
  } catch {
    cachedStatus = { configured: false, model: '' }
  }
  return cachedStatus
}

/** 一次带工具定义的对话请求，由 Vite 开发服务器代理到真实模型；signal 用于主动停止请求 */
export async function chatWithTools(messages: LlmMessage[], tools: unknown[], signal?: AbortSignal): Promise<LlmReply> {
  const res = await fetch(`${API_BASE}/api/llm/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ messages, tools, tool_choice: 'auto', temperature: 0.2 }),
    signal,
  })

  let payload: LlmChatPayload | undefined
  try {
    payload = (await res.json()) as LlmChatPayload
  } catch {
    payload = undefined
  }

  if (!payload) {
    if (res.status === 401) throw new Error('登录已过期，请刷新页面重新登录')
    throw new Error(`模型服务返回了非 JSON 内容（HTTP ${res.status}）`)
  }
  if (payload.error) throw new Error(payload.error.message || `模型服务不可用（${payload.error.code ?? res.status}）`)

  const message = payload.choices?.[0]?.message
  if (!message) throw new Error('模型返回内容为空')

  return {
    content: typeof message.content === 'string' ? message.content : '',
    /** 上游回包可能夹带 index 等非协议字段（部分供应商）；只保留 id/type/function，避免二轮回传被网关 schema 拒收 */
    toolCalls: Array.isArray(message.tool_calls)
      ? message.tool_calls.map((call) => ({
          id: call.id,
          type: 'function' as const,
          function: { name: call.function.name, arguments: call.function.arguments },
        }))
      : [],
  }
}
