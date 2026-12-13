import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const __dirname = dirname(fileURLToPath(import.meta.url))
/** SQLite 数据库文件位置，可用环境变量 SQLITE_FILE 覆盖 */
const DB_FILE = process.env.SQLITE_FILE || join(__dirname, 'data', 'homework.db')

let nextId = 0
export function uid(prefix = 'id') {
  nextId += 1
  return `${prefix}_${Date.now().toString(36)}_${nextId}`
}

/** 本地日期，格式 YYYY-MM-DD */
export function todayKey() {
  const d = new Date()
  const month = `${d.getMonth() + 1}`.padStart(2, '0')
  const day = `${d.getDate()}`.padStart(2, '0')
  return `${d.getFullYear()}-${month}-${day}`
}

mkdirSync(dirname(DB_FILE), { recursive: true })
const db = new DatabaseSync(DB_FILE)

db.exec(`
  CREATE TABLE IF NOT EXISTS homework (
    id TEXT PRIMARY KEY,
    date TEXT NOT NULL,
    subject TEXT NOT NULL,
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'todo',
    estimated_minutes INTEGER,
    actual_minutes INTEGER,
    note TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_homework_date ON homework (date);
  CREATE TABLE IF NOT EXISTS app_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS book (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  -- 孩子：一个孩子可有多本作业本（校内作业本、校外作业本等），按人维度便于后期分析学习情况
  CREATE TABLE IF NOT EXISTS student (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  -- 错题本：AI 点评作业时按学科积累易错词（word）/ 易错题（problem），按作业本归属
  CREATE TABLE IF NOT EXISTS mistake (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL,
    subject TEXT NOT NULL,
    type TEXT NOT NULL,
    content TEXT NOT NULL,
    note TEXT,
    source_homework_id TEXT,
    source_date TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_mistake_book ON mistake (book_id);
`)

/** 旧库迁移：homework 表补 book_id 列（一本作业本对应一个孩子） */
const homeworkHasBookColumn = db
  .prepare('PRAGMA table_info(homework)')
  .all()
  .some((col) => col.name === 'book_id')
if (!homeworkHasBookColumn) {
  db.exec('ALTER TABLE homework ADD COLUMN book_id TEXT')
}

/** 旧库迁移：homework 表补 images 列（作业图片 JSON 数组，最多 9 张） */
const homeworkHasImagesColumn = db
  .prepare('PRAGMA table_info(homework)')
  .all()
  .some((col) => col.name === 'images')
if (!homeworkHasImagesColumn) {
  db.exec('ALTER TABLE homework ADD COLUMN images TEXT')
}

/** 旧库迁移：homework 表补开始/完成时间列（毫秒时间戳，状态流转时由后端记录） */
const homeworkColumns = db.prepare('PRAGMA table_info(homework)').all().map((col) => col.name)
if (!homeworkColumns.includes('started_at')) {
  db.exec('ALTER TABLE homework ADD COLUMN started_at INTEGER')
}
if (!homeworkColumns.includes('completed_at')) {
  db.exec('ALTER TABLE homework ADD COLUMN completed_at INTEGER')
}

/** 旧库迁移：homework 表补核对时间列（毫秒时间戳，家长核对后记录；NULL 表示未核对） */
if (!homeworkColumns.includes('verified_at')) {
  db.exec('ALTER TABLE homework ADD COLUMN verified_at INTEGER')
}

/** 旧库迁移：homework 表补跟进标记列（毫秒时间戳，家长标记需后期跟进；NULL 表示未标记） */
if (!homeworkColumns.includes('follow_up_at')) {
  db.exec('ALTER TABLE homework ADD COLUMN follow_up_at INTEGER')
}

/** 旧库迁移：homework 表补 AI 点评列（评语 / 优化空间 / 点评时间，看板「当天作业情况」上传照片后由 AI 写入） */
if (!homeworkColumns.includes('feedback')) {
  db.exec('ALTER TABLE homework ADD COLUMN feedback TEXT')
}
if (!homeworkColumns.includes('feedback_suggestion')) {
  db.exec('ALTER TABLE homework ADD COLUMN feedback_suggestion TEXT')
}
if (!homeworkColumns.includes('feedback_at')) {
  db.exec('ALTER TABLE homework ADD COLUMN feedback_at INTEGER')
}

/** 旧库迁移：homework 表补点评照片列（AI 点评时上传的作业照片 JSON 数组，最多 36 张） */
if (!homeworkColumns.includes('review_images')) {
  db.exec('ALTER TABLE homework ADD COLUMN review_images TEXT')
}

/** 旧库迁移：homework 表补暂停列（暂停起点毫秒时间戳 + 累计暂停秒数，暂停后实际用时要扣除暂停时长） */
if (!homeworkColumns.includes('paused_at')) {
  db.exec('ALTER TABLE homework ADD COLUMN paused_at INTEGER')
}
if (!homeworkColumns.includes('paused_seconds')) {
  db.exec('ALTER TABLE homework ADD COLUMN paused_seconds INTEGER')
}

/** 旧库迁移：homework 表补跨天日期列（JSON 数组，不含主日期 date；周末作业等同一份作业安排到多天） */
if (!homeworkColumns.includes('dates')) {
  db.exec('ALTER TABLE homework ADD COLUMN dates TEXT')
}

/** 旧库迁移：homework 表补完成方式列（timed=家里计时完成 school=学校完成 untimed_home=家里未计时完成） */
if (!homeworkColumns.includes('completion_type')) {
  db.exec('ALTER TABLE homework ADD COLUMN completion_type TEXT')
}

/** 旧库迁移：homework 表补打回重做列（redo_count=被打回次数 redo_minutes=打回前累计用时 redo_at=最近打回时间） */
if (!homeworkColumns.includes('redo_count')) {
  db.exec('ALTER TABLE homework ADD COLUMN redo_count INTEGER')
}
if (!homeworkColumns.includes('redo_minutes')) {
  db.exec('ALTER TABLE homework ADD COLUMN redo_minutes INTEGER')
}
if (!homeworkColumns.includes('redo_at')) {
  db.exec('ALTER TABLE homework ADD COLUMN redo_at INTEGER')
}

/** 旧库迁移：book 表补 student_id 列（孩子维度：一个孩子可有多本作业本） */
const bookColumns = db.prepare('PRAGMA table_info(book)').all().map((col) => col.name)
if (!bookColumns.includes('student_id')) {
  db.exec('ALTER TABLE book ADD COLUMN student_id TEXT')
}

/** 确保至少有一个孩子和一本默认作业本，并把历史数据挂上去 */
function ensureDefaultBook() {
  /** 首次迁移：把已有的作业本挂到一个默认孩子名下，之后可在管理端改名或新建孩子 */
  let studentId = db.prepare('SELECT id FROM student ORDER BY created_at LIMIT 1').get()?.id
  if (!studentId) {
    studentId = uid('stu')
    const now = Date.now()
    db.prepare('INSERT INTO student (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(
      studentId,
      '孩子',
      now,
      now,
    )
    db.prepare('UPDATE book SET student_id = ? WHERE student_id IS NULL').run(studentId)
  }
  const first = db.prepare('SELECT id FROM book ORDER BY created_at LIMIT 1').get()
  let bookId = first?.id
  if (!bookId) {
    bookId = uid('book')
    const now = Date.now()
    db.prepare(
      'INSERT INTO book (id, name, student_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    ).run(bookId, '默认作业本', studentId, now, now)
  }
  db.prepare('UPDATE homework SET book_id = ? WHERE book_id IS NULL').run(bookId)
}

ensureDefaultBook()

/** 供其他模块（如配置表）复用同一个数据库连接 */
export { db }

/** images 列存 JSON 字符串；空数组/undefined 视为清空 */
function serializeImages(images) {
  return Array.isArray(images) && images.length ? JSON.stringify(images) : null
}

/** 行 → 前端 HomeworkItem 形状（snake_case → camelCase，空值转 undefined） */
function parseImageColumn(raw) {
  if (!raw) return undefined
  try {
    const arr = JSON.parse(raw)
    return Array.isArray(arr) && arr.length ? arr : undefined
  } catch {
    return undefined
  }
}

function toItem(row) {
  if (!row) return undefined
  return {
    id: row.id,
    bookId: row.book_id ?? undefined,
    date: row.date,
    dates: parseImageColumn(row.dates),
    subject: row.subject,
    title: row.title,
    status: row.status,
    estimatedMinutes: row.estimated_minutes ?? undefined,
    actualMinutes: row.actual_minutes ?? undefined,
    startedAt: row.started_at ?? undefined,
    pausedAt: row.paused_at ?? undefined,
    pausedSeconds: row.paused_seconds ?? undefined,
    completedAt: row.completed_at ?? undefined,
    completionType: row.completion_type ?? undefined,
    redoCount: row.redo_count ?? undefined,
    redoMinutes: row.redo_minutes ?? undefined,
    redoAt: row.redo_at ?? undefined,
    note: row.note ?? undefined,
    images: parseImageColumn(row.images),
    verifiedAt: row.verified_at ?? undefined,
    followUpAt: row.follow_up_at ?? undefined,
    reviewImages: parseImageColumn(row.review_images),
    feedback: row.feedback ?? undefined,
    feedbackSuggestion: row.feedback_suggestion ?? undefined,
    feedbackAt: row.feedback_at ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const insertStmt = db.prepare(
  `INSERT INTO homework (id, book_id, date, dates, subject, title, status, estimated_minutes, actual_minutes, note, images, verified_at, created_at, updated_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
)
const byIdStmt = db.prepare('SELECT * FROM homework WHERE id = ?')
const byBookStmt = db.prepare('SELECT * FROM homework WHERE book_id = ? ORDER BY rowid')
const allStmt = db.prepare('SELECT * FROM homework ORDER BY rowid')
const deleteStmt = db.prepare('DELETE FROM homework WHERE id = ?')
const deleteByBookStmt = db.prepare('DELETE FROM homework WHERE book_id = ?')

/** 作业的归属日期全集（布置日 + 跨天扩展，去重升序）；按日期的查询与统计都以它为准 */
function itemDates(item) {
  return [...new Set([item.date, ...(item.dates ?? [])])].sort()
}

/** patch 支持修改的字段：JS 属性名 → 数据库列名 */
const PATCHABLE = {
  date: 'date',
  dates: 'dates',
  subject: 'subject',
  title: 'title',
  status: 'status',
  estimatedMinutes: 'estimated_minutes',
  actualMinutes: 'actual_minutes',
  startedAt: 'started_at',
  pausedAt: 'paused_at',
  pausedSeconds: 'paused_seconds',
  completedAt: 'completed_at',
  completionType: 'completion_type',
  redoCount: 'redo_count',
  redoMinutes: 'redo_minutes',
  redoAt: 'redo_at',
  note: 'note',
  images: 'images',
  reviewImages: 'review_images',
  verifiedAt: 'verified_at',
  followUpAt: 'follow_up_at',
  feedback: 'feedback',
  feedbackSuggestion: 'feedback_suggestion',
  feedbackAt: 'feedback_at',
}

export const homeworkStore = {
  /** 全部数据按归属日期分组：{ 'YYYY-MM-DD': HomeworkItem[] }（跨本子，仅供家长端）；跨天作业会出现在它的每个日期下 */
  getAll() {
    const grouped = {}
    for (const row of allStmt.iterate()) {
      const item = toItem(row)
      for (const date of itemDates(item)) (grouped[date] ??= []).push(item)
    }
    return grouped
  },

  /** 某本作业本的全部数据按归属日期分组（家长端统计卡跟随当前作业本）；跨天作业出现在每个日期下 */
  getByBook(bookId) {
    const grouped = {}
    for (const row of byBookStmt.iterate(bookId)) {
      const item = toItem(row)
      for (const date of itemDates(item)) (grouped[date] ??= []).push(item)
    }
    return grouped
  },

  /** 某个孩子全部作业本的数据按归属日期分组（家长端「每日概览」按孩子维度汇总统计） */
  getByStudent(studentId) {
    const bookIds = new Set(bookStore.getByStudent(studentId).map((book) => book.id))
    const grouped = {}
    for (const row of allStmt.iterate()) {
      const item = toItem(row)
      if (!bookIds.has(item.bookId)) continue
      for (const date of itemDates(item)) (grouped[date] ??= []).push(item)
    }
    return grouped
  },

  /** 某本作业本里处于「进行中/暂停中」的全部记录（同一本子同时只允许一条，暂停也算占用名额） */
  findDoingByBook(bookId) {
    const out = []
    for (const row of byBookStmt.iterate(bookId)) {
      if (row.status === 'doing' || row.status === 'paused') out.push(toItem(row))
    }
    return out
  },

  /** 某本作业本某一天的作业：按归属日期全集命中（跨天作业在其每个日期都能查到） */
  getByDate(date, bookId) {
    return byBookStmt
      .all(bookId)
      .map(toItem)
      .filter((item) => itemDates(item).includes(date))
  },

  /** 某本作业本里哪些日期有数据：[{ date, count, done }]，供日历圈注回显（done=已完成条数；跨天作业计入其每个日期） */
  getDateCounts(bookId) {
    const map = new Map()
    for (const row of byBookStmt.iterate(bookId)) {
      const item = toItem(row)
      const done = item.status === 'done' ? 1 : 0
      for (const date of itemDates(item)) {
        const stat = map.get(date) ?? { date, count: 0, done: 0 }
        stat.count += 1
        stat.done += done
        map.set(date, stat)
      }
    }
    return [...map.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
  },

  findById(id) {
    return toItem(byIdStmt.get(id))
  },

  insert(item) {
    insertStmt.run(
      item.id,
      item.bookId,
      item.date,
      serializeImages(item.dates),
      item.subject,
      item.title,
      item.status,
      item.estimatedMinutes ?? null,
      item.actualMinutes ?? null,
      item.note ?? null,
      serializeImages(item.images),
      item.verifiedAt ?? null,
      item.createdAt,
      item.updatedAt,
    )
  },

  patch(id, changes) {
    const sets = []
    const values = []
    for (const [key, column] of Object.entries(PATCHABLE)) {
      // key 存在即生效（值可为 undefined，表示清空该字段）
      if (!(key in changes)) continue
      sets.push(`${column} = ?`)
      // images/reviewImages/dates 以 JSON 数组字符串落库，传空数组/undefined 即清空
      values.push(key === 'images' || key === 'reviewImages' || key === 'dates' ? serializeImages(changes[key]) : changes[key] ?? null)
    }
    if (!sets.length) return homeworkStore.findById(id)
    sets.push('updated_at = ?')
    values.push(Date.now(), id)
    db.prepare(`UPDATE homework SET ${sets.join(', ')} WHERE id = ?`).run(...values)
    return homeworkStore.findById(id)
  },

  remove(id) {
    const existing = homeworkStore.findById(id)
    if (!existing) return undefined
    deleteStmt.run(id)
    return existing
  },

  /** 清空某本作业本的所有作业；传 date 时只删归属该日的作业（含跨天作业），返回删除条数 */
  clearByBook(bookId, date) {
    if (!date) {
      const info = deleteByBookStmt.run(bookId)
      return Number(info.changes)
    }
    const targets = byBookStmt
      .all(bookId)
      .map(toItem)
      .filter((item) => itemDates(item).includes(date))
    for (const item of targets) deleteStmt.run(item.id)
    return targets.length
  },
}

/** 行 → 前端 HomeworkBook 形状 */
function toBook(row) {
  if (!row) return undefined
  return {
    id: row.id,
    name: row.name,
    /** 归属的孩子 id */
    studentId: row.student_id ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const bookAllStmt = db.prepare('SELECT * FROM book ORDER BY created_at')
const bookByIdStmt = db.prepare('SELECT * FROM book WHERE id = ?')
const bookByStudentStmt = db.prepare('SELECT * FROM book WHERE student_id = ? ORDER BY created_at')
const bookCountByStudentStmt = db.prepare('SELECT COUNT(*) AS n FROM book WHERE student_id = ?')
const bookInsertStmt = db.prepare(
  'INSERT INTO book (id, name, student_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
)

export const bookStore = {
  getAll() {
    return bookAllStmt.all().map(toBook)
  },

  /** 某孩子的全部作业本（新的在前按创建顺序） */
  getByStudent(studentId) {
    return bookByStudentStmt.all(studentId).map(toBook)
  },

  findById(id) {
    return toBook(bookByIdStmt.get(id))
  },

  /** 孩子名下的作业本数量（删除孩子前校验用） */
  countByStudent(studentId) {
    return Number(bookCountByStudentStmt.get(studentId)?.n ?? 0)
  },

  insert(name, studentId) {
    const item = { id: uid('book'), name, studentId, createdAt: Date.now(), updatedAt: Date.now() }
    bookInsertStmt.run(item.id, item.name, item.studentId, item.createdAt, item.updatedAt)
    return item
  },

  /** patch 支持 name 与 studentId（转移归属孩子） */
  patch(id, changes) {
    const existing = bookStore.findById(id)
    if (!existing) return undefined
    const name = typeof changes.name === 'string' ? changes.name : existing.name
    const studentId =
      typeof changes.studentId === 'string' && changes.studentId
        ? changes.studentId
        : (existing.studentId ?? null)
    db.prepare('UPDATE book SET name = ?, student_id = ?, updated_at = ? WHERE id = ?').run(
      name,
      studentId,
      Date.now(),
      id,
    )
    return bookStore.findById(id)
  },

  /** 删除作业本并连带清掉其中的所有作业和错题 */
  remove(id) {
    const existing = bookStore.findById(id)
    if (!existing) return undefined
    deleteByBookStmt.run(id)
    mistakeDeleteByBookStmt.run(id)
    db.prepare('DELETE FROM book WHERE id = ?').run(id)
    return existing
  },
}

/** 行 → 前端 Student 形状 */
function toStudent(row) {
  if (!row) return undefined
  return { id: row.id, name: row.name, createdAt: row.created_at, updatedAt: row.updated_at }
}

const studentAllStmt = db.prepare('SELECT * FROM student ORDER BY created_at')
const studentByIdStmt = db.prepare('SELECT * FROM student WHERE id = ?')
const studentInsertStmt =
  db.prepare('INSERT INTO student (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')

export const studentStore = {
  getAll() {
    return studentAllStmt.all().map(toStudent)
  },

  findById(id) {
    return toStudent(studentByIdStmt.get(id))
  },

  insert(name) {
    const item = { id: uid('stu'), name, createdAt: Date.now(), updatedAt: Date.now() }
    studentInsertStmt.run(item.id, item.name, item.createdAt, item.updatedAt)
    return item
  },

  patch(id, name) {
    db.prepare('UPDATE student SET name = ?, updated_at = ? WHERE id = ?').run(name, Date.now(), id)
    return studentStore.findById(id)
  },

  /** 删除孩子（名下还有作业本时返回 undefined，由路由层提示先删作业本） */
  remove(id) {
    if (bookStore.countByStudent(id) > 0) return undefined
    const existing = studentStore.findById(id)
    if (!existing) return undefined
    db.prepare('DELETE FROM student WHERE id = ?').run(id)
    return existing
  },
}

/** 行 → 前端 MistakeItem 形状（snake_case → camelCase，空值转 undefined） */
function toMistake(row) {
  if (!row) return undefined
  return {
    id: row.id,
    bookId: row.book_id,
    subject: row.subject,
    type: row.type,
    content: row.content,
    note: row.note ?? undefined,
    sourceHomeworkId: row.source_homework_id ?? undefined,
    sourceDate: row.source_date ?? undefined,
    createdAt: row.created_at,
  }
}

const mistakeByBookStmt = db.prepare(
  'SELECT * FROM mistake WHERE book_id = ? ORDER BY created_at DESC, rowid DESC',
)
const mistakeByHomeworkStmt = db.prepare(
  'SELECT * FROM mistake WHERE source_homework_id = ? ORDER BY rowid',
)
const mistakeInsertStmt = db.prepare(
  `INSERT INTO mistake (id, book_id, subject, type, content, note, source_homework_id, source_date, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
)
const mistakeDeleteStmt = db.prepare('DELETE FROM mistake WHERE id = ?')
const mistakeDeleteByBookStmt = db.prepare('DELETE FROM mistake WHERE book_id = ?')

export const mistakeStore = {
  /** 某本作业本的错题/易错词，新的在前 */
  getByBook(bookId) {
    return mistakeByBookStmt.all(bookId).map(toMistake)
  },

  /** 某条作业积累的错题/易错词（详情页 AI 点评区回显用） */
  getByHomework(homeworkId) {
    return mistakeByHomeworkStmt.all(homeworkId).map(toMistake)
  },

  /** 批量积累：同本子内 type+content 完全相同的自动去重跳过，返回 { added, skipped } */
  insertMany(items) {
    const dupStmt = db.prepare('SELECT id FROM mistake WHERE book_id = ? AND type = ? AND content = ?')
    let added = 0
    let skipped = 0
    for (const item of items) {
      if (dupStmt.get(item.bookId, item.type, item.content)) {
        skipped += 1
        continue
      }
      mistakeInsertStmt.run(
        item.id,
        item.bookId,
        item.subject,
        item.type,
        item.content,
        item.note ?? null,
        item.sourceHomeworkId ?? null,
        item.sourceDate ?? null,
        item.createdAt,
      )
      added += 1
    }
    return { added, skipped }
  },

  remove(id) {
    const existing = mistakeDeleteStmt.run(id)
    return Number(existing.changes) ? true : undefined
  },

  /** 清空某本作业本的所有错题，返回删除条数 */
  clearByBook(bookId) {
    const info = mistakeDeleteByBookStmt.run(bookId)
    return Number(info.changes)
  },
}
