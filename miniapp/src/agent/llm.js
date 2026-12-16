/**
 * LLM 对接：与 Web 版 src/lib/llm.ts 同一契约。
 * /api/llm/status 固定返回 { ok:true, configured, model, baseUrl }，可复用通用 request；
 * /api/llm/chat 成功时是 OpenAI 原样透传（无 ok 字段），需要单独处理。
 */
import { request } from '../api/request'
import { BASE_URL } from '../config'

let cachedStatus = null

/** 读取服务端代理的模型配置状态 */
export async function getLlmStatus(force = false) {
  if (cachedStatus && !force) return cachedStatus
  try {
    const payload = await request('/api/llm/status')
    cachedStatus = {
      configured: Boolean(payload.configured),
      model: payload.model ?? '',
      baseUrl: payload.baseUrl ?? '',
    }
  } catch {
    cachedStatus = { configured: false, model: '', baseUrl: '' }
  }
  return cachedStatus
}

/** 可中断句柄：调用 abort() 停止进行中的模型请求（小程序没有 AbortSignal） */
export function createAbortHandle() {
  return { aborted: false, task: null, abort() { this.aborted = true; this.task?.abort() } }
}

function chatRequest(body, handle) {
  return new Promise((resolve, reject) => {
    if (handle && handle.aborted) {
      reject(new Error('请求已停止'))
      return
    }
    const task = uni.request({
      url: `${BASE_URL}/api/llm/chat`,
      method: 'POST',
      header: { 'Content-Type': 'application/json' },
      data: body,
      timeout: 120000,
      success: resolve,
      fail: (error) => {
        const err = new Error('请求已停止')
        err.aborted = (handle && handle.aborted) || /abort/i.test(error?.errMsg ?? '')
        reject(err)
      },
    })
    if (handle) handle.task = task
  })
}

/** 一次带工具定义的对话请求 */
export async function chatWithTools(messages, tools, handle) {
  const res = await chatRequest(
    { messages, tools, tool_choice: 'auto', temperature: 0.2 },
    handle,
  )
  const payload = res.data
  if (!payload || typeof payload !== 'object') {
    throw new Error(`模型服务返回了非 JSON 内容（HTTP ${res.statusCode}）`)
  }
  if (payload.ok === false) {
    throw new Error(payload.message || `模型服务不可用（${payload.reason ?? res.statusCode}）`)
  }
  if (payload.error) throw new Error(payload.error.message || '模型返回错误')
  const message = payload.choices?.[0]?.message
  if (!message) throw new Error('模型返回内容为空')
  return {
    content: typeof message.content === 'string' ? message.content : '',
    toolCalls: Array.isArray(message.tool_calls) ? message.tool_calls : [],
  }
}
