import { Router } from 'express'
import { requireAdmin } from './auth.js'
import { bookStore, homeworkStore, studentStore, todayKey, uid } from './store.js'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const STATUSES = new Set(['todo', 'doing', 'paused', 'done'])
/** 完成方式：timed=家里计时完成（自动判定），school=学校直接完成，untimed_home=家里未计时完成 */
const COMPLETION_TYPES = new Set(['timed', 'school', 'untimed_home'])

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
    actualMinutes: items.reduce((sum, item) => sum + (item.actualMinutes ?? item.redoMinutes ?? 0), 0),
    pending: items
      .filter((item) => item.status !== 'done')
      .map((item) => ({ id: item.id, subject: item.subject, title: item.title, status: item.status })),
  }
}

/** 孩子（学生）REST API：一个孩子可有多本作业本（校内/校外等） */
export function studentsRouter() {
  const router = Router()

  /** GET /api/students：孩子列表 + 每人名下作业本数量（删除校验用） */
  router.get('/', (_req, res) => {
    const students = studentStore.getAll()
    const bookCounts = {}
    for (const student of students) bookCounts[student.id] = bookStore.countByStudent(student.id)
    res.json({ ok: true, students, bookCounts })
  })

  /** POST /api/students：新建孩子（仅管理员） */
  router.post('/', requireAdmin, (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
    if (!name) {
      res.status(400).json({ ok: false, message: '孩子名称不能为空' })
      return
    }
    res.status(201).json({ ok: true, student: studentStore.insert(name) })
  })

  /** PATCH /api/students/:id：重命名（仅管理员） */
  router.patch('/:id', requireAdmin, (req, res) => {
    const existing = studentStore.findById(req.params.id)
    if (!existing) {
      res.status(404).json({ ok: false, message: `没有找到 id 为 ${req.params.id} 的孩子` })
      return
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
    if (!name) {
      res.status(400).json({ ok: false, message: '孩子名称不能为空' })
      return
    }
    res.json({ ok: true, student: studentStore.patch(req.params.id, name) })
  })

  /** DELETE /api/students/:id：删除孩子；名下还有作业本时拒绝（仅管理员） */
  router.delete('/:id', requireAdmin, (req, res) => {
    if (bookStore.countByStudent(req.params.id) > 0) {
      res.status(409).json({
        ok: false,
        message: '该孩子名下还有作业本，先删除或转移作业本后再删除',
      })
      return
    }
    const removed = studentStore.remove(req.params.id)
    if (!removed) {
      res.status(404).json({ ok: false, message: `没有找到 id 为 ${req.params.id} 的孩子` })
      return
    }
    res.json({ ok: true, removed })
  })

  return router
}

/** 作业本 REST API：作业本挂在孩子名下，一个孩子可有多本 */
export function booksRouter() {
  const router = Router()

  /** GET /api/books?studentId=：作业本列表，可按孩子过滤 */
  router.get('/', (req, res) => {
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : ''
    const books = studentId ? bookStore.getByStudent(studentId) : bookStore.getAll()
    res.json({ ok: true, books })
  })

  /** POST /api/books：新建作业本，必须指定归属孩子（仅管理员，家长在家长端操作） */
  router.post('/', requireAdmin, (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
    if (!name) {
      res.status(400).json({ ok: false, message: '作业本名称不能为空' })
      return
    }
    const studentId = typeof req.body?.studentId === 'string' ? req.body.studentId : ''
    if (!studentId || !studentStore.findById(studentId)) {
      res.status(400).json({ ok: false, message: '请先选择归属的孩子' })
      return
    }
    res.status(201).json({ ok: true, book: bookStore.insert(name, studentId) })
  })

  /** PATCH /api/books/:id：重命名或转移归属孩子（仅管理员） */
  router.patch('/:id', requireAdmin, (req, res) => {
    const existing = bookStore.findById(req.params.id)
    if (!existing) {
      res.status(404).json({ ok: false, message: `没有找到 id 为 ${req.params.id} 的作业本` })
      return
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
    if (req.body?.name !== undefined && !name) {
      res.status(400).json({ ok: false, message: '作业本名称不能为空' })
      return
    }
    const studentId = typeof req.body?.studentId === 'string' ? req.body.studentId : undefined
    if (studentId !== undefined && !studentStore.findById(studentId)) {
      res.status(400).json({ ok: false, message: '归属的孩子不存在' })
      return
    }
    res.json({ ok: true, book: bookStore.patch(req.params.id, { name: name || undefined, studentId }) })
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

  /** GET /api/homework?date=&bookId=&studentId=：查数据；带 studentId 返回该孩子全部作业本数据（家长端每日概览），带 bookId 返回该本全部数据，不带参数返回全部（管理员） */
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
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : ''
    if (studentId) {
      res.json({ ok: true, data: homeworkStore.getByStudent(studentId) })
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
    /**
     * 家长打回重做：作业回到未完成列表（todo）；
     * 本轮实际用时折入 redoMinutes 累计保留，计时相关状态清空，孩子重新完成后在原基础上叠加。
     */
    const isRedo = body.verifyAction === 'redo'
    if (isRedo) {
      changes.status = 'todo'
      changes.verifiedAt = undefined
      changes.redoCount = (existing.redoCount ?? 0) + 1
      changes.redoAt = now
      changes.redoMinutes = (existing.redoMinutes ?? 0) + (existing.actualMinutes ?? 0)
      changes.actualMinutes = undefined
      changes.startedAt = undefined
      changes.completedAt = undefined
      changes.pausedAt = undefined
      changes.pausedSeconds = 0
      changes.completionType = undefined
    } else if (changes.status && changes.status !== existing.status) {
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
        if (body.actualMinutes === undefined) {
          /** 打回重做后再完成：本轮推算用时叠加在打回前累计（redoMinutes）之上，计时在原来基础上增加 */
          const redoBase = existing.redoMinutes ?? 0
          if (existing.startedAt) {
            const pausedMs = (existing.pausedSeconds ?? 0) * 1000
              + (existing.status === 'paused' && existing.pausedAt ? now - existing.pausedAt : 0)
            changes.actualMinutes = redoBase + Math.max(1, Math.round((now - existing.startedAt - pausedMs) / 60000))
          } else if (redoBase) {
            // 打回重做后未点开始的未计时完成：保留打回前的累计用时
            changes.actualMinutes = redoBase
          }
        }
        // 完成方式：点过开始（含休息中）→ 家里计时完成；没点开始的直接完成 → 按弹窗选择记录（学校完成/家里未计时完成）
        if (existing.startedAt) {
          changes.completionType = 'timed'
        } else if (typeof body.completionType === 'string' && COMPLETION_TYPES.has(body.completionType)) {
          changes.completionType = body.completionType
        }
      } else {
        // 回退到未开始：清空计时与完成方式，下次开始重新记录
        changes.startedAt = undefined
        changes.completedAt = undefined
        changes.pausedAt = undefined
        changes.pausedSeconds = 0
        changes.completionType = undefined
      }
    }

    /** 家长核对：verifyAction=pass 核对通过（redo 已在上面处理）；verified=false 撤销核对 */
    if (!isRedo && body.verifyAction === 'pass') {
      changes.verifiedAt = now
    } else if (typeof body.verified === 'boolean') {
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

  /** DELETE /api/homework?bookId=&date=：清空作业本；带 date 时只清该日的作业（含跨天归属） */
  router.delete('/', (req, res) => {
    const book = findBook(req.query.bookId)
    if (!book) {
      res.status(400).json({ ok: false, message: '缺少有效的 bookId' })
      return
    }
    const removed = homeworkStore.clearByBook(book.id, req.query.date)
    res.json({ ok: true, removed })
  })

  return router
}
