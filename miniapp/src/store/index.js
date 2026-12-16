/**
 * 全局响应式数据层：与 Web 版 src/lib/store.ts 同一套业务规则。
 * React 版的 useSyncExternalStore 订阅在这里换成 Vue reactive 状态，
 * 页面用 computed 依赖 state 的字段即可自动更新。
 * 真实数据源是后端 SQLite，写操作先落库再刷新对应缓存。
 */
import { reactive } from 'vue'
import { request } from '../api/request'
import { homeworkDates } from '../utils/format'

const CURRENT_STUDENT_KEY = 'hw_current_student'
const CURRENT_BOOK_KEY = 'hw_current_book'

export const state = reactive({
  /** 作业本列表（数据源 /api/books） */
  books: [],
  /** 孩子列表（数据源 /api/students） */
  students: [],
  /** 当前选中的孩子 id，持久化到本地存储 */
  currentStudentId: uni.getStorageSync(CURRENT_STUDENT_KEY) || '',
  /** 当前选中的作业本 id，持久化到本地存储 */
  currentBookId: uni.getStorageSync(CURRENT_BOOK_KEY) || '',
  /** 当前本子 → 日期 → 作业列表；缓存键 = `${bookId}|${date}` */
  db: {},
  /** 日期 → 该日作业统计 { total, done }，供日历圈注（数据源 /api/homework/dates） */
  dateCounts: {},
  /** bookId → 错题列表（数据源 /api/mistakes） */
  mistakesByBook: {},
})

function cacheKey(bookId, date) {
  return `${bookId}|${date}`
}

function commitCurrentStudent(id) {
  state.currentStudentId = id
  uni.setStorageSync(CURRENT_STUDENT_KEY, id)
}

function commitCurrentBook(id) {
  state.currentBookId = id
  uni.setStorageSync(CURRENT_BOOK_KEY, id)
}

/** 孩子（学生）与作业本的读写、当前选中状态（本子挂在孩子名下） */
export const bookStore = {
  getByStudent(studentId) {
    return state.books.filter((book) => book.studentId === studentId)
  },

  /**
   * 拉取孩子与作业本列表；级联校验：
   * 当前孩子被删除时切到第一个孩子；当前本子不属于当前孩子时切到该孩子第一本
   */
  async refresh() {
    const [{ books: list }, { students: stuList }] = await Promise.all([
      request('/api/books'),
      request('/api/students'),
    ])
    state.books = list
    state.students = stuList
    let sid = state.currentStudentId
    if (!stuList.some((student) => student.id === sid)) {
      sid = stuList[0]?.id ?? ''
      commitCurrentStudent(sid)
    }
    const ownBooks = list.filter((book) => book.studentId === sid)
    if (!ownBooks.some((book) => book.id === state.currentBookId)) {
      commitCurrentBook(ownBooks[0]?.id ?? '')
    }
    return list
  },

  /** 切换当前作业本 */
  select(id) {
    commitCurrentBook(id)
  },

  /** 切换当前孩子：当前本子不属于新孩子时自动切到该孩子第一本 */
  selectStudent(id) {
    commitCurrentStudent(id)
    const ownBooks = state.books.filter((book) => book.studentId === id)
    if (!ownBooks.some((book) => book.id === state.currentBookId)) {
      commitCurrentBook(ownBooks[0]?.id ?? '')
    }
  },
}

/** 孩子（学生）管理（数据源 /api/students） */
export const studentStore = {
  /** 拉取孩子列表（含每人名下作业本数量） */
  async refresh() {
    const payload = await request('/api/students')
    state.students = payload.students
    return payload
  },

  async insert(name) {
    const { student } = await request('/api/students', {
      method: 'POST',
      body: { name },
    })
    await studentStore.refresh()
    return student
  },

  async patch(id, name) {
    const { student } = await request(`/api/students/${id}`, {
      method: 'PATCH',
      body: { name },
    })
    await studentStore.refresh()
    return student
  },

  /** 删除孩子（名下还有作业本时后端拒绝），成功后刷新孩子与本子缓存 */
  async remove(id) {
    const { removed } = await request(`/api/students/${id}`, { method: 'DELETE' })
    await Promise.all([studentStore.refresh(), bookStore.refresh()])
    return removed
  },

  /** 新建作业本（指定归属孩子），成功后刷新本子列表 */
  async createBook(name, studentId) {
    const { book } = await request('/api/books', {
      method: 'POST',
      body: { name, studentId },
    })
    await bookStore.refresh()
    return book
  },

  /** 重命名或转移作业本归属，成功后刷新本子列表 */
  async patchBook(id, changes) {
    const { book } = await request(`/api/books/${id}`, {
      method: 'PATCH',
      body: changes,
    })
    await bookStore.refresh()
    return book
  },
}

/** 作业缓存（当前本子 → 日期 → 列表），所有工具的读写都经过这里 */
export const homeworkStore = {
  get currentBookId() {
    return state.currentBookId
  },

  /** 读某本子某天缓存（同步），需要最新数据先调用 refreshDate */
  getByDate(bookId, date) {
    return state.db[cacheKey(bookId, date)] ?? []
  },

  /** 按作业 id 在已加载的日期缓存里查找（详情页直达时优先用缓存） */
  getById(id) {
    for (const items of Object.values(state.db)) {
      const found = items.find((item) => item.id === id)
      if (found) return found
    }
    return null
  },

  /** 按作业 id 从后端拉取单条（缓存为空时用），并刷新其归属日期的缓存 */
  async refreshById(id) {
    const { item } = await request(`/api/homework/${id}`)
    const bookId = item.bookId ?? ''
    await Promise.all(homeworkDates(item).map((date) => homeworkStore.refreshDate(bookId, date)))
    return item
  },

  /** 从后端拉取当前本子哪些日期有数据（含完成数），供日历圈注回显 */
  async refreshDateCounts(bookId) {
    const { dates } = await request(
      `/api/homework/dates?bookId=${encodeURIComponent(bookId)}`,
    )
    const next = {}
    for (const { date, count, done } of dates) next[date] = { total: count, done }
    state.dateCounts = next
  },

  /** 从后端拉取某本子某天的数据并刷新缓存 */
  async refreshDate(bookId, date) {
    const { items } = await request(
      `/api/homework?date=${date}&bookId=${encodeURIComponent(bookId)}`,
    )
    state.db[cacheKey(bookId, date)] = items
    return items
  },

  /** 新增作业，成功后刷新归属日期的缓存 */
  async insert(payload) {
    const { item } = await request('/api/homework', {
      method: 'POST',
      body: payload,
    })
    const bookId = item.bookId ?? payload.bookId
    await Promise.all(homeworkDates(item).map((date) => homeworkStore.refreshDate(bookId, date)))
    homeworkStore.refreshDateCounts(payload.bookId).catch(() => {})
    return item
  },

  /**
   * 局部更新字段；estimated/actualMinutes 传 null 表示清空，note 传空字符串、
   * images 传 null/空数组表示清空。跨天作业改动前后的归属日期缓存都要刷新。
   */
  async patch(id, changes) {
    const before = homeworkStore.getById(id)
    const { item } = await request(`/api/homework/${id}`, {
      method: 'PATCH',
      body: changes,
    })
    const bookId = item.bookId ?? ''
    await Promise.all(homeworkDates(item).map((date) => homeworkStore.refreshDate(bookId, date)))
    if (before) {
      await Promise.all(
        homeworkDates(before).map((date) => homeworkStore.refreshDate(bookId, date)),
      )
    }
    homeworkStore.refreshDateCounts(bookId).catch(() => {})
    return item
  },

  async remove(id) {
    const { removed } = await request(`/api/homework/${id}`, { method: 'DELETE' })
    const bookId = removed.bookId ?? ''
    await Promise.all(homeworkDates(removed).map((date) => homeworkStore.refreshDate(bookId, date)))
    homeworkStore.refreshDateCounts(bookId).catch(() => {})
    return removed
  },

  /** 清空某本作业本的作业；传 date 时只清该日的作业（含跨天归属），返回删除条数 */
  async clearBook(bookId, date) {
    const query = date ? `&date=${encodeURIComponent(date)}` : ''
    const { removed } = await request(
      `/api/homework?bookId=${encodeURIComponent(bookId)}${query}`,
      { method: 'DELETE' },
    )
    if (date) {
      const affected = state.db[cacheKey(bookId, date)] ?? []
      const dates = [...new Set(affected.flatMap(homeworkDates))]
      await Promise.all(dates.map((d) => homeworkStore.refreshDate(bookId, d)))
    } else {
      const prefix = `${bookId}|`
      const next = {}
      for (const [key, items] of Object.entries(state.db)) {
        if (!key.startsWith(prefix)) next[key] = items
      }
      state.db = next
    }
    state.dateCounts = {}
    return removed
  },
}

/** 错题本缓存（按作业本归属） */
export const mistakeStore = {
  /** 读某本子的错题缓存（同步），需要最新数据先调用 refresh */
  getByBook(bookId) {
    return state.mistakesByBook[bookId] ?? []
  },

  /** 从后端拉取某本子的错题列表并刷新缓存 */
  async refresh(bookId) {
    const { items } = await request(`/api/mistakes?bookId=${encodeURIComponent(bookId)}`)
    state.mistakesByBook = { ...state.mistakesByBook, [bookId]: items }
    return items
  },

  /** 拉取某条作业积累的错题（详情页 AI 点评区回显，不进本子级缓存） */
  async getByHomework(homeworkId) {
    const { items } = await request(`/api/mistakes/by-homework/${homeworkId}`)
    return items
  },

  /** 删除单条错题后刷新本子缓存 */
  async remove(id, bookId) {
    await request(`/api/mistakes/${id}`, { method: 'DELETE' })
    await mistakeStore.refresh(bookId)
  },

  /** 清空某本作业本的错题本 */
  async clearBook(bookId) {
    const { removed } = await request(`/api/mistakes?bookId=${encodeURIComponent(bookId)}`, {
      method: 'DELETE',
    })
    state.mistakesByBook = { ...state.mistakesByBook, [bookId]: [] }
    return removed
  },
}
