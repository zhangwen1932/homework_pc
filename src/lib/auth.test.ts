import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { auth, setAccountScopeHandlers } from './auth'

/** 共享认证模块（任务 8.4 / 8.11） */
describe('auth', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    fetchMock.mockReset()
  })

  const okJson = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

  test('refresh：已登录会话恢复账号身份', async () => {
    fetchMock.mockResolvedValue(
      okJson({ ok: true, account: { accountId: 'acc1', username: 'dad', role: 'parent', familyId: 'f1' } }),
    )
    const state = await auth.refresh()
    expect(state.status).toBe('authenticated')
    expect(state.account?.username).toBe('dad')
    expect(state.account?.role).toBe('parent')
  })

  test('refresh：401 转为匿名', async () => {
    fetchMock.mockResolvedValue(okJson({ ok: false, error: { code: 'unauthorized', message: '未登录' } }, 401))
    const state = await auth.refresh()
    expect(state.status).toBe('anonymous')
    expect(state.account).toBeUndefined()
  })

  test('login 成功后进入 authenticated 并携带账号', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/auth/login') {
        return okJson({ ok: true, account: { accountId: 'acc2', username: 'kid', role: 'child', familyId: 'f1', studentId: 's1' } })
      }
      throw new Error(`unexpected ${url}`)
    })
    const account = await auth.login('kid', 'Kidpass123')
    expect(account.role).toBe('child')
    expect(auth.getState().status).toBe('authenticated')
  })

  test('logout 清空身份（服务端失败也清本地）', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/auth/logout') return okJson({ ok: true })
      if (url === '/api/auth/me') return okJson({ ok: true, account: { accountId: 'a', username: 'x', role: 'parent', familyId: 'f' } })
      throw new Error(`unexpected ${url} ${init?.method}`)
    })
    await auth.refresh()
    expect(auth.getState().status).toBe('authenticated')
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/auth/logout') throw new Error('network down')
      throw new Error(`unexpected ${url}`)
    })
    await auth.logout()
    expect(auth.getState().status).toBe('anonymous')
  })

  test('账号作用域回调：登录解析与清空分别触发（任务 8.5）', async () => {
    const events: string[] = []
    setAccountScopeHandlers({
      resolved: (id) => events.push(`resolved:${id}`),
      cleared: () => events.push('cleared'),
    })
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/auth/me') {
        return okJson({ ok: true, account: { accountId: 'acc9', username: 'u', role: 'parent', familyId: 'f' } })
      }
      if (url === '/api/auth/logout') return okJson({ ok: true })
      throw new Error(`unexpected ${url}`)
    })
    await auth.refresh()
    await auth.logout()
    expect(events).toEqual(['resolved:acc9', 'cleared'])
    expect(auth.getState().status).toBe('anonymous')
  })
})
