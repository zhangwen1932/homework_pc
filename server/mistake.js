import { Router } from 'express'
import { bookStore, mistakeStore, todayKey, uid } from './store.js'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
/** type：word=易错词 problem=易错题 */
const MISTAKE_TYPES = new Set(['word', 'problem'])
/** 单次批量积累上限 */
const MAX_BATCH = 20

/** 校验 bookId：存在返回作业本，否则返回 undefined */
function findBook(bookId) {
  return typeof bookId === 'string' && bookId ? bookStore.findById(bookId) : undefined
}

/** 规范化批量写入项：只保留合法字段，过滤掉缺 type/content 的项 */
function normalizeItems(body, bookId) {
  if (!Array.isArray(body.items)) return []
  const date = typeof body.date === 'string' && DATE_RE.test(body.date) ? body.date : todayKey()
  return body.items
    .map((raw) => raw ?? {})
    .filter((raw) => {
      const content = typeof raw.content === 'string' ? raw.content.trim() : ''
      return content && MISTAKE_TYPES.has(raw.type)
    })
    .slice(0, MAX_BATCH)
    .map((raw) => ({
      id: uid('mk'),
      bookId,
      subject: typeof raw.subject === 'string' && raw.subject.trim() ? raw.subject.trim() : '其他',
      type: raw.type,
      content: typeof raw.content === 'string' ? raw.content.trim() : '',
      note: typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim() : undefined,
      sourceHomeworkId:
        typeof raw.sourceHomeworkId === 'string' && raw.sourceHomeworkId ? raw.sourceHomeworkId : undefined,
      sourceDate: date,
      createdAt: Date.now(),
    }))
}

/** 错题本（按作业本归属）REST API：AI 点评时积累易错词/易错题，家长端可查看与删除 */
export function mistakesRouter() {
  const router = Router()

  /** GET /api/mistakes?bookId=：某本作业本的错题列表（新的在前） */
  router.get('/', (req, res) => {
    const book = findBook(req.query.bookId)
    if (!book) {
      res.status(400).json({ ok: false, message: '缺少有效的 bookId' })
      return
    }
    res.json({ ok: true, items: mistakeStore.getByBook(book.id) })
  })

  /** GET /api/mistakes/by-homework/:id：某条作业积累的错题（详情页回显） */
  router.get('/by-homework/:id', (req, res) => {
    res.json({ ok: true, items: mistakeStore.getByHomework(req.params.id) })
  })

  /** POST /api/mistakes：批量积累（AI save_mistakes 工具调用），同本子内 type+content 重复的自动跳过 */
  router.post('/', (req, res) => {
    const body = req.body ?? {}
    const book = findBook(body.bookId)
    if (!book) {
      res.status(400).json({ ok: false, message: '缺少有效的 bookId' })
      return
    }
    const items = normalizeItems(body, book.id)
    if (!items.length) {
      res.status(400).json({ ok: false, message: 'items 需为非空数组，每项需含 type（word/problem）和 content' })
      return
    }
    const result = mistakeStore.insertMany(items)
    res.status(201).json({ ok: true, added: result.added, skipped: result.skipped })
  })

  /** DELETE /api/mistakes/:id：删除单条 */
  router.delete('/:id', (req, res) => {
    const removed = mistakeStore.remove(req.params.id)
    if (!removed) {
      res.status(404).json({ ok: false, message: `没有找到 id 为 ${req.params.id} 的错题` })
      return
    }
    res.json({ ok: true })
  })

  /** DELETE /api/mistakes?bookId=：清空某本作业本的错题本 */
  router.delete('/', (req, res) => {
    const book = findBook(req.query.bookId)
    if (!book) {
      res.status(400).json({ ok: false, message: '缺少有效的 bookId' })
      return
    }
    const removed = mistakeStore.clearByBook(book.id)
    res.json({ ok: true, removed })
  })

  return router
}
