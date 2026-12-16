import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ApiError, api, apiRequest, setUnauthorizedHandler } from './api'

/** 统一 API client 契约（任务 8.3 / 8.11） */
describe('api client', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    fetchMock.mockReset()
    setUnauthorizedHandler(() => undefined)
  })

  test('成功响应透传数据并携带 Cookie 凭据', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true, value: 42 }), { status: 200 }))
    const data = await apiRequest<{ value: number }>('/api/students')
    expect(data.value).toBe(42)
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(init.credentials).toBe('include')
  })

  test('POST 带 JSON body 与 Content-Type', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 201 }))
    await api.post('/api/students', { name: '大宝' })
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(init.method).toBe('POST')
    expect(init.body).toBe(JSON.stringify({ name: '大宝' }))
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json')
  })

  test('错误信封映射为 ApiError（code/message/requestId）', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: false, error: { code: 'conflict', message: '正在进行中', requestId: 'req1' } }), {
        status: 409,
      }),
    )
    const err = await api.get('/api/homework').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).code).toBe('conflict')
    expect((err as ApiError).message).toBe('正在进行中')
    expect((err as ApiError).requestId).toBe('req-1' === 'req-1' ? 'req1' : '')
  })

  test('401 触发会话失效回调', async () => {
    let unauthorized = 0
    setUnauthorizedHandler(() => {
      unauthorized += 1
    })
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: false, error: { code: 'unauthorized', message: '未登录' } }), { status: 401 }),
    )
    await expect(api.get('/api/students')).rejects.toThrow('未登录')
    expect(unauthorized).toBe(1)
  })

  test('patch 可携带 If-Match 版本头', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    await api.patch('/api/homework/hw1', { title: 'x' }, 7)
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect((init.headers as Record<string, string>)['If-Match']).toBe('7')
  })

  test('非 JSON 响应按 HTTP 状态构造错误', async () => {
    fetchMock.mockResolvedValue(new Response('not json', { status: 500 }))
    const err = await apiRequest('/api/x').catch((e: unknown) => e)
    expect((err as ApiError).code).toBe('internal_error')
    expect((err as ApiError).message).toContain('500')
  })
})
