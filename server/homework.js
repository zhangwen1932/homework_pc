import { Router } from 'express'
import { requireAdmin } from './auth.js'
import { bookStore, homeworkStore, todayKey, uid } from './store.js'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const STATUSES = new Set(['todo', 'doing', 'paused', 'done'])

function resolveDate(value) {
  return typeof value === 'string' && DATE_RE.test(value) ? value : todayKey()
}

function finiteMinutes(value) {
  const num = Number(value)
  return Number.isFinite(num) && num > 0 ? Math.round(num) : undefined
}

/** 作业图片：仅保留字符串项；max 为上限（作业图片 9 张、点评照片 36 张）；空列表返回 undefined（清空） */
function normalizeImages(input, max = 9) {
  if (!Array.isArray(input)) return undefined
  const list = input.filter((s) => typeof s === 'string' && s).slice(0, max)
  return list.length ? list : undefined
}

/**
 * 跨天日期（周末作业等同一份作业安排到多天做）：
 * 仅保留 YYYY-MM-DD 字符串，去重升序并剔除与主日期 date 相同的项；
 * 空列表返回 undefined（即清空，作业只归属布置日）。
 */
function normalizeDates(input, date) {
  if (!Array.isArray(input)) return undefined
  const list = [...new Set(input.filter((s) => typeof s === 'string' && DATE_RE.test(s) && s !== date))].sort()
  return list.length ? list : undefined
}

/** 校验 bookId：存在返回作业本，否则返回 undefined */
function findBook(bookId) {
  return typeof bookId === 'string' && bookId ? bookStore.findById(bookId) : undefined
}

/**
 * 唯一进行中约束：同一本子同时只允许一条「进行中」。
 * 已有其他进行中的作业时返回该记录（由调用方拒绝请求），否则返回 undefined。
 */
function findOtherDoing(bookId, excludeId) {
  return homeworkStore.findDoingByBook(bookId).find((item) => item.id !== excludeId)
}

function toDailySummary(date, bookId) {
  const items = homeworkStore.getByDate(date, bookId)
  const done = items.filter((item) => item.status === 'done').length
  const doing = items.filter((item) => item.status === 'doing' || item.status === 'paused').length
  const todo = items.length - done - doing
  return {
    date,
    total: items.length,
    done,
    doing,
    todo,
    doneRate: items.length ? Math.round((done / items.length) * 100) : 0,
    actualMinutes: items.reduce((sum, item) => sum + (item.actualMinutes ?? 0), 0),
    pending: items
      .filter((item) => item.status !== 'done')
      .map((item) => ({ id: item.id, subject: item.subject, title: item.title, status: item.status })),
  }
}

/** 作业本（按孩子划分）REST API */
export function booksRouter() {
  const router = Router()

  /** GET /api/books：作业本列表 */
  router.get('/', (_req, res) => {
    res.json({ ok: true, books: bookStore.getAll() })
  })

  /** POST /api/books：新建作业本（仅管理员，家长在家长端操作） */
  router.post('/', requireAdmin, (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
    if (!name) {
      res.status(400).json({ ok: false, message: '作业本名称不能为空' })
      return
    }
    res.status(201).json({ ok: true, book: bookStore.insert(name) })
  })

  /** PATCH /api/books/:id：重命名（仅管理员） */
  router.patch('/:id', requireAdmin, (req, res) => {
    const existing = bookStore.findById(req.params.id)
    if (!existing) {
      res.status(404).json({ ok: false, message: `没有找到 id 为 ${req.params.id} 的作业本` })
      return
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
    if (!name) {
      res.status(400).json({ ok: false, message: '作业本名称不能为空' })
      return
    }
    res.json({ ok: true, book: bookStore.patch(req.params.id, name) })
  })

  /** DELETE /api/books/:id：删除作业本，连带清掉其中的作业（仅管理员） */
  router.delete('/:id', requireAdmin, (req, res) => {
    const removed = bookStore.remove(req.params.id)
    if (!removed) {
      res.status(404).json({ ok: false, message: `没有找到 id 为 ${req.params.id} 的作业本` })
      return
    }
    res.json({ ok: true, removed })
  })

  return router
}

/** 作业数据 REST API，结构化字段与前端 HomeworkItem 类型保持一致 */
export function homeworkRouter() {
  const router = Router()

  /** GET /api/homework?date=&bookId=：查某本作业本某天数据；不带 date 时带 bookId 返回该本全部数据（家长端统计卡），否则返回全部（管理员） */
  router.get('/', (req, res) => {
    const date = req.query.date
    if (typeof date === 'string' && date) {
      if (!DATE_RE.test(date)) {
        res.status(400).json({ ok: false, message: 'date 需为 YYYY-MM-DD 格式' })
        return
      }
      const book = findBook(req.query.bookId)
      if (!book) {
        res.status(400).json({ ok: false, message: '缺少有效的 bookId' })
        return
      }
      res.json({ ok: true, date, items: homeworkStore.getByDate(date, book.id) })
      return
    }
    const book = findBook(req.query.bookId)
    if (req.query.bookId && !book) {
      res.status(400).json({ ok: false, message: '缺少有效的 bookId' })
      return
    }
    if (book) {
      res.json({ ok: true, data: homeworkStore.getByBook(book.id) })
      return
    }
    res.json({ ok: true, data: homeworkStore.getAll() })
  })

  /** GET /api/homework/dates?bookId=：某本作业本里哪些日期有数据（按日期分组计数） */
  router.get('/dates', (req, res) => {
    const book = findBook(req.query.bookId)
    if (!book) {
      res.status(400).json({ ok: false, message: '缺少有效的 bookId' })
      return
    }
    res.json({ ok: true, dates: homeworkStore.getDateCounts(book.id) })
  })

  /** GET /api/homework/summary?date=&bookId=：某本作业本当日的完成情况统计 */
  router.get('/summary', (req, res) => {
    const book = findBook(req.query.bookId)
    if (!book) {
      res.status(400).json({ ok: false, message: '缺少有效的 bookId' })
      return
    }
    const date = resolveDate(req.query.date)
    res.json({ ok: true, summary: toDailySummary(date, book.id) })
  })

  /** GET /api/homework/:id：按 id 查单条作业（详情页直达/刷新用） */
  router.get('/:id', (req, res) => {
    const item = homeworkStore.findById(req.params.id)
    if (!item) {
      res.status(404).json({ ok: false, message: `没有找到 id 为 ${req.params.id} 的作业` })
      return
    }
    res.json({ ok: true, item })
  })

  /** POST /api/homework：在某本作业本里新增一项作业 */
  router.post('/', (req, res) => {
    const body = req.body ?? {}
    const book = findBook(body.bookId)
    if (!book) {
      res.status(400).json({ ok: false, message: '缺少有效的 bookId' })
      return
    }
    const subject = typeof body.subject === 'string' ? body.subject.trim() : ''
    const title = typeof body.title === 'string' ? body.title.trim() : ''
    if (!subject || !title) {
      res.status(400).json({ ok: false, message: 'subject 和 title 都不能为空' })
      return
    }
    const status = typeof body.status === 'string' && STATUSES.has(body.status) ? body.status : 'todo'
    const now = Date.now()
    const date = resolveDate(body.date)
    const item = {
      id: uid('hw'),
      bookId: book.id,
      date,
      subject,
      title,
      status,
      estimatedMinutes: finiteMinutes(body.estimatedMinutes),
      actualMinutes: finiteMinutes(body.actualMinutes),
      note: typeof body.note === 'string' && body.note.trim() ? body.note.trim() : undefined,
      images: normalizeImages(body.images),
      dates: normalizeDates(body.dates, date),
      createdAt: now,
      updatedAt: now,
    }
    // 唯一进行中约束：新建即进行中时，同本子已有进行中的作业则拒绝
    const otherDoing = item.status === 'doing' ? findOtherDoing(item.bookId, item.id) : undefined
    if (otherDoing) {
      res.status(400).json({ ok: false, message: `《${otherDoing.title}》正在进行中，请先完成后再开始其他作业` })
      return
    }
    homeworkStore.insert(item)
    res.status(201).json({ ok: true, item })
  })

  /** PATCH /api/homework/:id：局部更新 */
  router.patch('/:id', (req, res) => {
    const existing = homeworkStore.findById(req.params.id)
    if (!existing) {
      res.status(404).json({ ok: false, message: `没有找到 id 为 ${req.params.id} 的作业` })
      return
    }
    const body = req.body ?? {}
    const changes = {}
    if (typeof body.subject === 'string' && body.subject.trim()) changes.subject = body.subject.trim()
    if (typeof body.title === 'string' && body.title.trim()) changes.title = body.title.trim()
    if (typeof body.status === 'string' && STATUSES.has(body.status)) changes.status = body.status
    if (body.estimatedMinutes !== undefined) changes.estimatedMinutes = finiteMinutes(body.estimatedMinutes)
    if (body.actualMinutes !== undefined) changes.actualMinutes = finiteMinutes(body.actualMinutes)
    if (typeof body.note === 'string') changes.note = body.note.trim() || undefined
    if (typeof body.date === 'string' && DATE_RE.test(body.date)) changes.date = body.date
    /** dates（跨天日期）传 null 或空数组表示清空，作业只归属布置日 */
    if (body.dates !== undefined) changes.dates = normalizeDates(body.dates, changes.date ?? existing.date)
    /** images 传 null 或空数组表示清空图片 */
    if (body.images !== undefined) changes.images = normalizeImages(body.images)
    /** reviewImages（AI 点评照片）传 null 或空数组表示清空，上限 36 张 */
    if (body.reviewImages !== undefined) changes.reviewImages = normalizeImages(body.reviewImages, 36)

    /** 状态流转时自动记录开始/完成/暂停时间（前端按钮与 AI 工具都走这里，计时规则保持一致） */
    const now = Date.now()
    if (changes.status && changes.status !== existing.status) {
      if (changes.status === 'doing' && existing.status === 'paused' && existing.pausedAt) {
        // 从休息中继续：保留原始 startedAt（暂停前的已作业时长不能丢），
        // 只把刚结束的这段休息累计进暂停时长，总用时 = 完成时间 - 开始时间 - 暂停时长
        changes.completedAt = undefined
        changes.pausedSeconds = Math.round((existing.pausedSeconds ?? 0) + (now - existing.pausedAt) / 1000)
        changes.pausedAt = undefined
      } else if (changes.status === 'doing') {
        // 全新开始（或重新开始）：记录起点并重置暂停记录
        changes.startedAt = now
        changes.completedAt = undefined
        changes.pausedSeconds = 0
        changes.pausedAt = undefined
      } else if (changes.status === 'paused') {
        // 暂停：记录暂停起点（仅进行中的作业可暂停）
        if (existing.status === 'doing') {
          changes.pausedAt = now
        } else {
          delete changes.status
        }
      } else if (changes.status === 'done') {
        // 完成：记录完成时间；有开始时间且客户端没显式给实际用时 → 自动按差值推算（不足 1 分钟按 1 分钟），暂停时长要扣除
        changes.completedAt = now
        if (existing.status === 'paused') changes.pausedAt = undefined
        if (existing.startedAt && body.actualMinutes === undefined) {
          const pausedMs = (existing.pausedSeconds ?? 0) * 1000
            + (existing.status === 'paused' && existing.pausedAt ? now - existing.pausedAt : 0)
          changes.actualMinutes = Math.max(1, Math.round((now - existing.startedAt - pausedMs) / 60000))
        }
      } else {
        // 回退到未开始：清空计时，下次开始重新记录
        changes.startedAt = undefined
        changes.completedAt = undefined
        changes.pausedAt = undefined
        changes.pausedSeconds = 0
      }
    }

    /** 家长核对：verified 为 true 记录核对时间，false 撤销核对 */
    if (typeof body.verified === 'boolean') {
      changes.verifiedAt = body.verified ? now : undefined
    }

    /** 跟进标记：followUp 为 true 记录标记时间，false 取消标记 */
    if (typeof body.followUp === 'boolean') {
      changes.followUpAt = body.followUp ? now : undefined
    }

    /** AI 点评：评语 / 优化空间；写入时自动记录点评时间，传空字符串清空 */
    const feedback = typeof body.feedback === 'string' ? body.feedback.trim() : undefined
    const feedbackSuggestion = typeof body.feedbackSuggestion === 'string' ? body.feedbackSuggestion.trim() : undefined
    if (feedback !== undefined) changes.feedback = feedback || undefined
    if (feedbackSuggestion !== undefined) changes.feedbackSuggestion = feedbackSuggestion || undefined
    if ((feedback !== undefined || feedbackSuggestion !== undefined) && (feedback || feedbackSuggestion)) {
      changes.feedbackAt = now
    }

    if (!Object.keys(changes).length) {
      res.status(400).json({ ok: false, message: '没有给出要修改的内容' })
      return
    }
    // 唯一进行中约束：开始某条作业时，同本子已有进行中的其他作业则拒绝
    const otherDoing = changes.status === 'doing' && changes.status !== existing.status
      ? findOtherDoing(existing.bookId, req.params.id)
      : undefined
    if (otherDoing) {
      res.status(400).json({ ok: false, message: `《${otherDoing.title}》正在进行中，请先完成后再开始其他作业` })
      return
    }
    const item = homeworkStore.patch(req.params.id, changes)
    res.json({ ok: true, item })
  })

  /** DELETE /api/homework/:id：删除单条 */
  router.delete('/:id', (req, res) => {
    const removed = homeworkStore.remove(req.params.id)
    if (!removed) {
      res.status(404).json({ ok: false, message: `没有找到 id 为 ${req.params.id} 的作业` })
      return
    }
    res.json({ ok: true, removed })
  })

  /** DELETE /api/homework?bookId=：清空某本作业本 */
  router.delete('/', (req, res) => {
    const book = findBook(req.query.bookId)
    if (!book) {
      res.status(400).json({ ok: false, message: '缺少有效的 bookId' })
      return
    }
    const removed = homeworkStore.clearByBook(book.id)
    res.json({ ok: true, removed })
  })

  return router
}
