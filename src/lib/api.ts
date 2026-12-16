/**
 * 统一 API client（任务 8.3）：
 * - 全部请求携带 Cookie 凭据（credentials: 'include'）
 * - 统一解析后端错误信封 { ok:false, error:{ code, message, requestId } }
 * - 401 清理会话并回到登录页；403/409/412 可按 code 区分处理
 * - 前后端分域部署时以 VITE_API_BASE 指向后端域名（如 https://homework-api.shiningray.cn）；
 *   同源部署留空走相对路径
 */

export const API_BASE: string = (import.meta.env.VITE_API_BASE as string | undefined) ?? ''

export class ApiError extends Error {
  readonly code: string
  readonly status: number
  readonly requestId?: string

  constructor(code: string, message: string, status: number, requestId?: string) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.requestId = requestId
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

/** 会话失效回调：由 auth 模块注册，401 时清缓存并跳登录 */
let onUnauthorized: (() => void) | undefined

export function setUnauthorizedHandler(handler: () => void) {
  onUnauthorized = handler
}

export interface RequestOptions extends Omit<RequestInit, 'body' | 'credentials'> {
  body?: unknown
}

export async function apiRequest<T>(url: string, options: RequestOptions = {}): Promise<T> {
  const init: RequestInit = {
    method: options.method,
    credentials: 'include',
    headers: {
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
    signal: options.signal,
  }
  if (options.body !== undefined) {
    init.body = JSON.stringify(options.body)
  }
  const res = await fetch(`${API_BASE}${url}`, init)
  const payload: unknown = await res.json().catch(() => undefined)

  const ok =
    !!payload && typeof payload === 'object' && (payload as { ok?: boolean }).ok === true
  if (!res.ok || !ok) {
    const error =
      payload && typeof payload === 'object'
        ? (payload as { error?: { code?: string; message?: string; requestId?: string } }).error
        : undefined
    const code = error?.code ?? (res.status === 401 ? 'unauthorized' : 'internal_error')
    const message = error?.message ?? `请求失败（HTTP ${res.status}）`
    if (res.status === 401) {
      onUnauthorized?.()
    }
    throw new ApiError(code, message, res.status, error?.requestId)
  }
  return payload as T
}

export const api = {
  get: <T>(url: string) => apiRequest<T>(url),
  post: <T>(url: string, body?: unknown) => apiRequest<T>(url, { method: 'POST', body }),
  put: <T>(url: string, body?: unknown) => apiRequest<T>(url, { method: 'PUT', body }),
  patch: <T>(url: string, body?: unknown, ifMatch?: number) =>
    apiRequest<T>(url, {
      method: 'PATCH',
      body,
      headers: ifMatch !== undefined ? { 'If-Match': String(ifMatch) } : undefined,
    }),
  del: <T>(url: string, ifMatch?: number) =>
    apiRequest<T>(url, {
      method: 'DELETE',
      headers: ifMatch !== undefined ? { 'If-Match': String(ifMatch) } : undefined,
    }),
}
