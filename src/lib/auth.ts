import { useSyncExternalStore } from 'react'
import { api, setUnauthorizedHandler } from './api'
import type { AccountIdentity, LoginResponse, MeResponse } from '../types'

/**
 * 共享认证模块（任务 8.4）：登录、登出、当前身份与角色路由判断。
 * 未登录时不发任何业务请求；401 自动清缓存回到登录页。
 */

type Listener = () => void

interface AuthState {
  status: 'loading' | 'anonymous' | 'authenticated'
  account?: AccountIdentity
}

let state: AuthState = { status: 'loading' }
const listeners = new Set<Listener>()

function commit(next: AuthState) {
  state = next
  listeners.forEach((listener) => listener())
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** 账号作用域回调：登录/会话恢复时通知 store 切换缓存命名空间（任务 8.5） */
let onAccountResolved: ((accountId: string) => void) | undefined
let onAccountCleared: (() => void) | undefined

export function setAccountScopeHandlers(handlers: {
  resolved: (accountId: string) => void
  cleared: () => void
}) {
  onAccountResolved = handlers.resolved
  onAccountCleared = handlers.cleared
}

async function applyAccount(account: AccountIdentity | undefined) {
  if (account) {
    onAccountResolved?.(account.accountId)
    commit({ status: 'authenticated', account })
  } else {
    onAccountCleared?.()
    commit({ status: 'anonymous' })
  }
}

export const auth = {
  subscribe,

  getState(): AuthState {
    return state
  },

  get account(): AccountIdentity | undefined {
    return state.account
  },

  /** 启动时恢复会话（两个入口都先调它，未登录不发业务请求） */
  async refresh(): Promise<AuthState> {
    try {
      const data = await api.get<MeResponse>('/api/auth/me')
      await applyAccount(data.account)
    } catch {
      await applyAccount(undefined)
    }
    return state
  },

  async login(username: string, password: string): Promise<AccountIdentity> {
    const data = await api.post<LoginResponse>('/api/auth/login', { username, password })
    await applyAccount(data.account)
    return data.account
  },

  async logout(): Promise<void> {
    try {
      await api.post('/api/auth/logout')
    } catch {
      /* 登出失败也不阻塞清理本地状态 */
    }
    await applyAccount(undefined)
  },
}

// 401 → 会话失效：清缓存回到匿名态（页面级组件根据状态渲染登录页）
setUnauthorizedHandler(() => {
  if (state.status === 'authenticated') {
    void applyAccount(undefined)
  }
})

/** 订阅当前认证状态（React hook） */
export function useAuthState(): AuthState {
  return useSyncExternalStore(subscribe, () => state)
}

/** 订阅当前身份 */
export function useAccount(): AccountIdentity | undefined {
  return useSyncExternalStore(subscribe, () => state.account)
}
