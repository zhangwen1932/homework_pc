import { useSyncExternalStore } from 'react'
import type { HomeworkBook, HomeworkDateStat, HomeworkItem, HomeworkItemDraft, MistakeItem, Student } from '../types'
import { homeworkDates } from '../types'
import { api, ApiError } from './api'

type HomeworkDB = Record<string, HomeworkItem[]>

const EMPTY: HomeworkItem[] = []
const NO_BOOKS: HomeworkBook[] = []
const NO_STUDENTS: Student[] = []
const NO_MISTAKES: MistakeItem[] = []
const listeners = new Set<() => void>()

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6)}`
}

/** 前端内存缓存；真实数据源是后端 SQLite，写操作先落库再刷新缓存 */
let db: HomeworkDB = {}

/** 当前本子 → 日期 → 作业列表；缓存键 = `${bookId}|${date}` */
function cacheKey(bookId: string, date: string): string {
  return `${bookId}|${date}`
}

/** 日期 → 当前本子该日作业统计，用于日历圈注回显（数据源 /api/homework/dates） */
let dateCounts: Record<string, HomeworkDateStat> = {}

/** 作业本列表缓存（数据源 /api/books） */
let books: HomeworkBook[] = NO_BOOKS

/** 孩子（学生）列表缓存（数据源 /api/students） */
let students: Student[] = NO_STUDENTS

/**
 * 本地选择键按账号命名空间（任务 8.5）：不同账号的选中孩子/本子互不串扰，
 * 登出/换账号/会话失效由 auth 模块调用 reset() 清空全部缓存。
 */
let scopeAccount: string | undefined

function currentStudentKey(): string {
  return scopeAccount ? `hw_current_student:${scopeAccount}` : 'hw_current_student'
}

function currentBookKey(): string {
  return scopeAccount ? `hw_current_book:${scopeAccount}` : 'hw_current_book'
}

let currentStudentId = ''
let currentBookId = ''

function readPersisted(key: () => string): string {
  try {
    return localStorage.getItem(key()) ?? ''
  } catch {
    return ''
  }
}

function persist(key: () => string, value: string) {
  try {
    localStorage.setItem(key(), value)
  } catch {
    /* localStorage 不可用时仅保留在内存 */
  }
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

function commitStudents(next: Student[]) {
  students = next
  listeners.forEach((listener) => listener())
}

function commitCurrentStudent(id: string) {
  currentStudentId = id
  persist(currentStudentKey, id)
  listeners.forEach((listener) => listener())
}

function commitCurrentBook(id: string) {
  currentBookId = id
  persist(currentBookKey, id)
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 账号命名空间（任务 8.5）：登录/会话恢复时切换作用域并读取该账号的本地选择 */
export function setStoreAccountScope(accountId: string) {
  scopeAccount = accountId
  currentStudentId = readPersisted(currentStudentKey)
  currentBookId = readPersisted(currentBookKey)
  reset()
}

/** 登出/换账号/会话失效：清空全部内存缓存与本地选择（任务 8.5） */
export function reset() {
  db = {}
  dateCounts = {}
  mistakesByBook = {}
  books = NO_BOOKS
  students = NO_STUDENTS
  currentStudentId = ''
  currentBookId = ''
  version += 1
  try {
    if (scopeAccount) {
      localStorage.removeItem(currentStudentKey())
      localStorage.removeItem(currentBookKey())
    }
  } catch {
    /* 忽略 localStorage 不可用 */
  }
  listeners.forEach((listener) => listener())
}

/** 读缓存中的作业版本（If-Match 用）；缓存缺失时返回 undefined，调用方先拉取 */
function cachedVersion(id: string): number | undefined {
  return homeworkStore.getById(id)?.version
}

async function requireVersion(id: string): Promise<number> {
  const cached = cachedVersion(id)
  if (cached !== undefined) return cached
  await homeworkStore.refreshById(id)
  const version = cachedVersion(id)
  if (version === undefined) throw new Error('无法获取作业版本，请刷新页面重试')
  return version
}

/** 版本冲突统一转义（任务 8.10）：412 提示刷新 */
function rethrowFriendly(error: unknown): never {
  if (error instanceof ApiError && error.code === 'version_conflict') {
    throw new Error('这条作业刚被其他人修改过，请刷新后重试')
  }
  throw error
}

/** 孩子（学生）与作业本的读写、当前选中状态（本子挂在孩子名下） */
export const bookStore = {
  subscribe,

  /** 读本子列表缓存（同步），需要最新数据先调用 refresh */
  getAll(): HomeworkBook[] {
    return books
  },

  /** 读孩子列表缓存（同步） */
  getStudents(): Student[] {
    return students
  },

  getCurrentId(): string {
    return currentBookId
  },

  getCurrentStudentId(): string {
    return currentStudentId
  },

  /** 当前孩子的作业本（本子归属以 studentId 关联） */
  getByStudent(studentId: string): HomeworkBook[] {
    return books.filter((book) => book.studentId === studentId)
  },

  /**
   * 拉取孩子与作业本列表（后端按账号授权范围过滤）；
   * 无授权对象时保持为空，不自动回落到其他账号或家庭（任务 8.6）
   */
  async refresh(): Promise<HomeworkBook[]> {
    const [{ books: list }, { students: stuList }] = await Promise.all([
      api.get<{ books: HomeworkBook[] }>('/api/books'),
      api.get<{ students: Student[] }>('/api/students'),
    ])
    commitBooks(list)
    commitStudents(stuList)
    let sid = currentStudentId
    if (!stuList.some((student) => student.id === sid)) {
      sid = stuList[0]?.id ?? ''
      commitCurrentStudent(sid)
    }
    const ownBooks = list.filter((book) => book.studentId === sid)
    if (!ownBooks.some((book) => book.id === currentBookId)) {
      commitCurrentBook(ownBooks[0]?.id ?? '')
    }
    return list
  },

  /** 切换当前作业本 */
  select(id: string) {
    commitCurrentBook(id)
  },

  /** 切换当前孩子：当前本子不属于新孩子时自动切到该孩子第一本 */
  selectStudent(id: string) {
    commitCurrentStudent(id)
    const ownBooks = books.filter((book) => book.studentId === id)
    if (!ownBooks.some((book) => book.id === currentBookId)) {
      commitCurrentBook(ownBooks[0]?.id ?? '')
    }
  },
}

/** 孩子（学生）管理（数据源 /api/students），供管理端维护 */
export const studentStore = {
  subscribe,

  /** 读孩子列表缓存（同步），需要最新数据先调用 refresh */
  getAll(): Student[] {
    return students
  },

  /** 拉取孩子列表（含每人名下作业本数量，管理端删除校验用） */
  async refresh(): Promise<{ students: Student[]; bookCounts: Record<string, number> }> {
    const payload = await api.get<{ students: Student[]; bookCounts: Record<string, number> }>('/api/students')
    commitStudents(payload.students)
    return payload
  },

  async insert(name: string): Promise<Student> {
    const { student } = await api.post<{ student: Student }>('/api/students', { name })
    await studentStore.refresh()
    return student
  },

  async patch(id: string, name: string): Promise<Student> {
    const { student } = await api.patch<{ student: Student }>(`/api/students/${id}`, { name })
    await studentStore.refresh()
    return student
  },

  /** 删除孩子（名下还有作业本时后端拒绝），成功后刷新孩子与本子缓存 */
  async remove(id: string): Promise<Student> {
    const { removed } = await api.del<{ removed: Student }>(`/api/students/${id}`)
    await Promise.all([studentStore.refresh(), bookStore.refresh()])
    return removed
  },

  /** 新建作业本（指定归属孩子），成功后刷新本子列表 */
  async createBook(name: string, studentId: string): Promise<HomeworkBook> {
    const { book } = await api.post<{ book: HomeworkBook }>('/api/books', { name, studentId })
    await bookStore.refresh()
    return book
  },

  /** 重命名或转移作业本归属，成功后刷新本子列表 */
  async patchBook(id: string, changes: { name?: string; studentId?: string }): Promise<HomeworkBook> {
    const { book } = await api.patch<{ book: HomeworkBook }>(`/api/books/${id}`, changes)
    await bookStore.refresh()
    return book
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
    const { item } = await api.get<{ item: HomeworkItem }>(`/api/homework/${id}`)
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
    const { dates } = await api.get<{ dates: Array<{ date: string; count: number; done: number }> }>(
      `/api/homework/dates?bookId=${encodeURIComponent(bookId)}`,
    )
    const next: Record<string, HomeworkDateStat> = {}
    for (const { date, count, done } of dates) next[date] = { total: count, done }
    commitDateCounts(next)
  },

  /** 从后端拉取某本子某天的数据并刷新缓存（列表为窗口=当天、limit=100 的分页首页） */
  async refreshDate(bookId: string, date: string): Promise<HomeworkItem[]> {
    const { items } = await api.get<{ items: HomeworkItem[] }>(
      `/api/homework?bookId=${encodeURIComponent(bookId)}&from=${date}&to=${date}&limit=100`,
    )
    commit({ ...db, [cacheKey(bookId, date)]: items })
    return items
  },

  /** 新增作业（写入当前指定的本子），成功后刷新归属日期的缓存 */
  async insert(payload: HomeworkItemDraft): Promise<HomeworkItem> {
    const { item } = await api.post<{ item: HomeworkItem }>('/api/homework', payload)
    const bookId = item.bookId ?? payload.bookId
    await Promise.all(homeworkDates(item).map((date) => homeworkStore.refreshDate(bookId, date)))
    void homeworkStore.refreshDateCounts(payload.bookId)
    return item
  },

  /**
   * 局部更新字段（If-Match 版本前置，任务 8.10）；
   * estimated/actualMinutes 传 null 表示清空，note 传空字符串、images 传 null/空数组表示清空
   */
  async patch(
    id: string,
    changes: Partial<Omit<HomeworkItem, 'version' | 'attemptMinutes' | 'estimatedMinutes' | 'actualMinutes' | 'images'>> & {
      estimatedMinutes?: number | null
      actualMinutes?: number | null
      images?: string[] | null
      /** 家长打回重做（done → todo 的唯一合法路径，后端留痕 redo 统计）；孩子提交会被 403 */
      verifyAction?: 'redo'
    },
  ): Promise<HomeworkItem> {
    try {
      // 跨天作业：date/dates 可能被改掉，改动前的旧归属日期缓存也要刷新，避免残留旧数据
      const before = homeworkStore.getById(id)
      const ifMatch = await requireVersion(id)
      const { item } = await api.patch<{ item: HomeworkItem }>(`/api/homework/${id}`, changes, ifMatch)
      const bookId = item.bookId ?? ''
      await Promise.all(homeworkDates(item).map((date) => homeworkStore.refreshDate(bookId, date)))
      if (before) await Promise.all(homeworkDates(before).map((date) => homeworkStore.refreshDate(bookId, date)))
      void homeworkStore.refreshDateCounts(bookId)
      return item
    } catch (error) {
      rethrowFriendly(error)
    }
  },

  async remove(id: string): Promise<HomeworkItem> {
    try {
      const ifMatch = await requireVersion(id)
      const { removed } = await api.del<{ removed: HomeworkItem }>(`/api/homework/${id}`, ifMatch)
      const bookId = removed.bookId ?? ''
      await Promise.all(homeworkDates(removed).map((date) => homeworkStore.refreshDate(bookId, date)))
      void homeworkStore.refreshDateCounts(bookId)
      return removed
    } catch (error) {
      rethrowFriendly(error)
    }
  },

  /** 清空某本作业本的作业；传 date 时只清该日的作业（含跨天归属），返回删除条数；整本清理仅家长 */
  async clearBook(bookId: string, date?: string): Promise<number> {
    const query = date ? `&date=${encodeURIComponent(date)}` : ''
    const { removed } = await api.del<{ removed: number }>(
      `/api/homework?bookId=${encodeURIComponent(bookId)}${query}`,
    )
    if (date) {
      // 只清了某天：该日缓存里的条目（含跨天作业）删除后，其全部归属日的缓存都需刷新
      const affected = db[`${bookId}|${date}`] ?? []
      const dates = [...new Set(affected.flatMap(homeworkDates))]
      await Promise.all(dates.map((d) => homeworkStore.refreshDate(bookId, d)))
    } else {
      const prefix = `${bookId}|`
      const next: HomeworkDB = {}
      for (const [key, items] of Object.entries(db)) {
        if (!key.startsWith(prefix)) next[key] = items
      }
      commit(next)
    }
    commitDateCounts({})
    return removed
  },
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

  /** 从后端拉取某本子的错题列表（分页首页，任务 8.10）并刷新缓存 */
  async refresh(bookId: string): Promise<MistakeItem[]> {
    const page = await api.get<{ items: MistakeItem[]; hasMore: boolean; nextCursor?: string }>(
      `/api/mistakes?bookId=${encodeURIComponent(bookId)}&limit=200`,
    )
    commitMistakes(bookId, page.items)
    return page.items
  },

  /** 拉取某条作业积累的错题（详情页 AI 点评区回显，不进本子级缓存） */
  async getByHomework(homeworkId: string): Promise<MistakeItem[]> {
    const { items } = await api.get<{ items: MistakeItem[] }>(`/api/mistakes/by-homework/${homeworkId}`)
    return items
  },

  /** 删除单条错题后刷新本子缓存 */
  async remove(id: string, bookId: string): Promise<void> {
    await api.del(`/api/mistakes/${id}`)
    await mistakeStore.refresh(bookId)
  },

  /** 清空某本作业本的错题本（家长专属） */
  async clearBook(bookId: string): Promise<number> {
    const { removed } = await api.del<{ removed: number }>(
      `/api/mistakes?bookId=${encodeURIComponent(bookId)}`,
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

/** 订阅孩子列表 */
export function useStudents(): Student[] {
  return useSyncExternalStore(subscribe, () => bookStore.getStudents())
}

/** 订阅当前选中的孩子 id */
export function useCurrentStudentId(): string {
  return useSyncExternalStore(subscribe, () => bookStore.getCurrentStudentId())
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
