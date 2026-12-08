import { useSyncExternalStore } from 'react'

/**
 * 前台页面路由（hash 路由）：零依赖、刷新/分享链接可直达，无需后端配合。
 * 路由表：
 *   #/                     首页（聊天 + 作业看板）
 *   #/homework/:id         作业详情页
 * 未来新增页面（如 #/subject/:name 科目详情页）只需扩展 Route 联合类型与 parseRoute。
 */

/** 页面路由定义 */
export type Route = { name: 'home' } | { name: 'homeworkDetail'; id: string }

/** 导航路径表：跳转统一从这里取，避免散落的字符串拼接 */
export const paths = {
  home: '/',
  homeworkDetail: (id: string) => `/homework/${id}`,
} as const

/** 解析当前 hash → 路由对象；无法识别的路径回落到首页 */
export function parseRoute(): Route {
  const hash = window.location.hash.replace(/^#/, '')
  const parts = hash.split('/').filter(Boolean)
  if (parts[0] === 'homework' && parts[1]) return { name: 'homeworkDetail', id: parts[1] }
  return { name: 'home' }
}

let current: Route = parseRoute()
const listeners = new Set<() => void>()

function onHashChange() {
  current = parseRoute()
  listeners.forEach((listener) => listener())
}

window.addEventListener('hashchange', onHashChange)

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 订阅当前路由（hash 变化触发重渲染） */
export function useRoute(): Route {
  return useSyncExternalStore(subscribe, () => current)
}

/** 页面跳转：修改 hash → hashchange → useRoute 更新 */
export function navigate(path: string): void {
  window.location.hash = path
}
