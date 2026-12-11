import { useSyncExternalStore } from 'react'
import type { HomeworkBook, HomeworkItem, MistakeItem } from '../types'
import { homeworkDates } from '../types'

type HomeworkDB = Record<string, HomeworkItem[]>

const EMPTY: HomeworkItem[] = []
const NO_BOOKS: HomeworkBook[] = []
const NO_MISTAKES: MistakeItem[] = []
const listeners = new Set<() => void>()

let nextId = 0
export function uid(prefix = 'id'): string {
  nextId += 1
  return `${prefix}_${Date.now().toString(36)}_${nextId}`
}

/** 前端内存缓存；真实数据源是后端 SQLite，写操作先落库再刷新缓存 */
let db: HomeworkDB = {}

/** 当前本子 → 日期 → 作业列表；缓存键 = `${bookId}|${date}` */
function cacheKey(bookId: string, date: string): string {
  return `${bookId}|${date}`
}

/** 单日作业统计：total=总条数，done=已完成条数，用于日历圈注颜色 */
export interface HomeworkDateStat {
  total: number
  done: number
}

/** 日期 → 当前本子该日作业统计，用于日历圈注回显（数据源 /api/homework/dates） */
let dateCounts: Record<string, HomeworkDateStat> = {}

/** 作业本列表缓存（数据源 /api/books） */
let books: HomeworkBook[] = NO_BOOKS

/** 当前选中的作业本 id，持久化到 localStorage */
const CURRENT_BOOK_KEY = 'hw_current_book'
let currentBookId = ''
try {
  currentBookId = localStorage.getItem(CURRENT_BOOK_KEY) ?? ''
} catch {
  currentBookId = ''
}

/** 作业数据全库版本号：任何日期缓存刷新都会自增，供「全本范围」的派生数据感知变化 */
let version = 0

function commit(next: HomeworkDB) {
  db = next
  version += 1
  listeners.forEach((listener) => listener())
}

function commitDateCounts(next: Record<string, HomeworkDateStat>) {
  dateCounts = next
  listeners.forEach((listener) => listener())
}

function commitBooks(next: HomeworkBook[]) {
  books = next
  listeners.forEach((listener) => listener())
}

function commitCurrentBook(id: string) {
  currentBookId = id
  try {
    localStorage.setItem(CURRENT_BOOK_KEY, id)
  } catch {
    /* localStorage 不可用时仅保留在内存 */
  }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init })
  const payload: unknown = await res.json().catch(() => undefined)
  const ok = !!payload && typeof payload === 'object' && (payload as { ok?: boolean }).ok === true
  if (!res.ok || !ok) {
    const message =
      payload && typeof payload === 'object' ? (payload as { message?: string }).message : undefined
    throw new Error(message || `请求失败（HTTP ${res.status}）`)
  }
  return payload as T
}

/** 作业本（按孩子划分）的读写与当前选中状态 */
export const bookStore = {
  subscribe,

  /** 读本子列表缓存（同步），需要最新数据先调用 refresh */
  getAll(): HomeworkBook[] {
    return books
  },

  getCurrentId(): string {
    return currentBookId
  },

  /** 拉取作业本列表；当前选中的本子被删除时自动切到第一本 */
  async refresh(): Promise<HomeworkBook[]> {
    const { books: list } = await request<{ books: HomeworkBook[] }>('/api/books')
    commitBooks(list)
    if (!list.some((book) => book.id === currentBookId)) {
      commitCurrentBook(list[0]?.id ?? '')
    }
    return list
  },

  /** 切换当前作业本 */
  select(id: string) {
    commitCurrentBook(id)
  },
}

export const homeworkStore = {
  subscribe,

  /** 读某本子某天缓存（同步），需要最新数据时先调用 refreshDate */
  getByDate(bookId: string, date: string): HomeworkItem[] {
    return db[cacheKey(bookId, date)] ?? EMPTY
  },

  /** 按作业 id 在已加载的日期缓存里查找（详情页路由直达时优先用缓存） */
  getById(id: string): HomeworkItem | null {
    for (const items of Object.values(db)) {
      const found = items.find((item) => item.id === id)
      if (found) return found
    }
    return null
  },

  /** 按作业 id 从后端拉取单条（详情页直达/刷新时缓存为空用），并刷新其归属日期的缓存 */
  async refreshById(id: string): Promise<HomeworkItem> {
    const { item } = await request<{ item: HomeworkItem }>(`/api/homework/${id}`)
    const bookId = item.bookId ?? ''
    await Promise.all(homeworkDates(item).map((date) => homeworkStore.refreshDate(bookId, date)))
    return item
  },

  /** 读「哪些日期有数据」缓存（同步），需要最新数据时先调用 refreshDateCounts */
  getDateCounts(): Record<string, HomeworkDateStat> {
    return dateCounts
  },

  /** 从后端拉取当前本子哪些日期有数据（含完成数），供日历圈注回显 */
  async refreshDateCounts(bookId: string): Promise<void> {
    const { dates } = await request<{ dates: Array<{ date: string; count: number; done: number }> }>(
      `/api/homework/dates?bookId=${encodeURIComponent(bookId)}`,
    )
    const next: Record<string, HomeworkDateStat> = {}
    for (const { date, count, done } of dates) next[date] = { total: count, done }
    commitDateCounts(next)
  },

  /** 从后端拉取某本子某天的数据并刷新缓存；所有工具的读写都经过这里，保证界面与家长端一致 */
  async refreshDate(bookId: string, date: string): Promise<HomeworkItem[]> {
    const { items } = await request<{ items: HomeworkItem[] }>(
      `/api/homework?date=${date}&bookId=${encodeURIComponent(bookId)}`,
    )
    commit({ ...db, [cacheKey(bookId, date)]: items })
    return items
  },

  /** 新增作业（写入当前指定的本子），成功后刷新归属日期的缓存 */
  async insert(payload: HomeworkItemDraft): Promise<HomeworkItem> {
    const { item } = await request<{ item: HomeworkItem }>('/api/homework', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    const bookId = item.bookId ?? payload.bookId
    await Promise.all(homeworkDates(item).map((date) => homeworkStore.refreshDate(bookId, date)))
    void homeworkStore.refreshDateCounts(payload.bookId)
    return item
  },

  /** 局部更新字段；estimated/actualMinutes 传 null 表示清空，note 传空字符串、images 传 null/空数组表示清空 */
  async patch(
    id: string,
    changes: Partial<Omit<HomeworkItem, 'estimatedMinutes' | 'actualMinutes' | 'images'>> & {
      estimatedMinutes?: number | null
      actualMinutes?: number | null
      images?: string[] | null
    },
  ): Promise<HomeworkItem> {
    // 跨天作业：date/dates 可能被改掉，改动前的旧归属日期缓存也要刷新，避免残留旧数据
    const before = homeworkStore.getById(id)
    const { item } = await request<{ item: HomeworkItem }>(
      `/api/homework/${id}`,
      { method: 'PATCH', body: JSON.stringify(changes) },
    )
    const bookId = item.bookId ?? ''
    await Promise.all(homeworkDates(item).map((date) => homeworkStore.refreshDate(bookId, date)))
    if (before) await Promise.all(homeworkDates(before).map((date) => homeworkStore.refreshDate(bookId, date)))
    void homeworkStore.refreshDateCounts(bookId)
    return item
  },

  async remove(id: string): Promise<HomeworkItem> {
    const { removed } = await request<{ removed: HomeworkItem }>(`/api/homework/${id}`, {
      method: 'DELETE',
    })
    const bookId = removed.bookId ?? ''
    await Promise.all(homeworkDates(removed).map((date) => homeworkStore.refreshDate(bookId, date)))
    void homeworkStore.refreshDateCounts(bookId)
    return removed
  },

  /** 清空某本作业本的全部作业 */
  async clearBook(bookId: string): Promise<number> {
    const { removed } = await request<{ removed: number }>(
      `/api/homework?bookId=${encodeURIComponent(bookId)}`,
      { method: 'DELETE' },
    )
    const prefix = `${bookId}|`
    const next: HomeworkDB = {}
    for (const [key, items] of Object.entries(db)) {
      if (!key.startsWith(prefix)) next[key] = items
    }
    commit(next)
    commitDateCounts({})
    return removed
  },
}

/** 新增作业的请求体：bookId + 业务字段，id 与时间戳由后端生成 */
export type HomeworkItemDraft = Omit<HomeworkItem, 'id' | 'createdAt' | 'updatedAt'> & {
  bookId: string
}

/** 错题本缓存（数据源 /api/mistakes），按本子缓存 */
let mistakesByBook: Record<string, MistakeItem[]> = {}

function commitMistakes(bookId: string, items: MistakeItem[]) {
  mistakesByBook = { ...mistakesByBook, [bookId]: items }
  listeners.forEach((listener) => listener())
}

/** 错题本（按作业本归属）的读写 */
export const mistakeStore = {
  subscribe,

  /** 读某本子的错题缓存（同步），需要最新数据先调用 refresh */
  getByBook(bookId: string): MistakeItem[] {
    return mistakesByBook[bookId] ?? NO_MISTAKES
  },

  /** 从后端拉取某本子的错题列表并刷新缓存 */
  async refresh(bookId: string): Promise<MistakeItem[]> {
    const { items } = await request<{ items: MistakeItem[] }>(
      `/api/mistakes?bookId=${encodeURIComponent(bookId)}`,
    )
    commitMistakes(bookId, items)
    return items
  },

  /** 拉取某条作业积累的错题（详情页 AI 点评区回显，不进本子级缓存） */
  async getByHomework(homeworkId: string): Promise<MistakeItem[]> {
    const { items } = await request<{ items: MistakeItem[] }>(`/api/mistakes/by-homework/${homeworkId}`)
    return items
  },

  /** 删除单条错题后刷新本子缓存 */
  async remove(id: string, bookId: string): Promise<void> {
    await request(`/api/mistakes/${id}`, { method: 'DELETE' })
    await mistakeStore.refresh(bookId)
  },

  /** 清空某本作业本的错题本 */
  async clearBook(bookId: string): Promise<number> {
    const { removed } = await request<{ removed: number }>(
      `/api/mistakes?bookId=${encodeURIComponent(bookId)}`,
      { method: 'DELETE' },
    )
    commitMistakes(bookId, [])
    return removed
  },
}

/** 订阅作业本列表 */
export function useBooks(): HomeworkBook[] {
  return useSyncExternalStore(subscribe, () => bookStore.getAll())
}

/** 订阅当前选中的作业本 id */
export function useCurrentBookId(): string {
  return useSyncExternalStore(subscribe, () => bookStore.getCurrentId())
}

/** 订阅某本子某一天的作业列表 */
export function useHomework(bookId: string, date: string): HomeworkItem[] {
  return useSyncExternalStore(subscribe, () => homeworkStore.getByDate(bookId, date))
}

/** 订阅「哪些日期有数据」（日期 → 完成统计），用于日历圈注回显 */
export function useHomeworkDates(): Record<string, HomeworkDateStat> {
  return useSyncExternalStore(subscribe, () => homeworkStore.getDateCounts())
}

/** 订阅作业数据版本号：任何写操作/缓存刷新都会变化，用于全本范围的派生数据重新计算 */
export function useHomeworkVersion(): number {
  return useSyncExternalStore(subscribe, () => version)
}

/** 订阅某本子的错题列表 */
export function useMistakes(bookId: string): MistakeItem[] {
  return useSyncExternalStore(subscribe, () => mistakeStore.getByBook(bookId))
}
