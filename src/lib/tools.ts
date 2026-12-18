import type { CompletionType, DailySummary, HomeworkItem, HomeworkStatus, ToolContext, ToolSchema, ToolTraceItem } from '../types'
import { humanizeMinutes } from './date'
import { apiRequest } from './api'
import { auth } from './auth'
import { homeworkStore, mistakeStore, uid } from './store'

export const STATUS_LABELS: Record<HomeworkStatus, string> = {
  todo: '未开始',
  doing: '进行中',
  paused: '休息中',
  done: '已完成',
}

/** 完成方式 → 中文标签（看板标签、AI 摘要与家长端统计共用） */
export const COMPLETION_LABELS: Record<CompletionType, string> = {
  timed: '家里计时',
  school: '学校完成',
  untimed_home: '家里未计时',
}

/** 完成方式 → antd Tag 颜色（看板与家长端统计共用） */
export const COMPLETION_TAG_COLOR: Record<CompletionType, string> = {
  timed: 'green',
  school: 'geekblue',
  untimed_home: 'gold',
}

/** 状态 → antd Tag 颜色（看板与详情页共用） */
export const STATUS_TAG_COLOR: Record<HomeworkStatus, string> = {
  todo: 'default',
  doing: 'processing',
  paused: 'warning',
  done: 'success',
}

/** 学科名 → 稳定色相（同一学科在横幅、tab 标签等处颜色一致） */
function subjectHue(subject: string): number {
  let hash = 0
  for (const char of subject) hash = (hash * 31 + char.charCodeAt(0)) % 360
  return hash
}

/** 学科标签文字颜色（按学科名稳定取色） */
export function subjectTextColor(subject: string): string {
  return `hsl(${subjectHue(subject)} 55% 33%)`
}

const STATUS_ALIASES: Record<string, HomeworkStatus> = {
  todo: 'todo',
  pending: 'todo',
  '未开始': 'todo',
  '未完成': 'todo',
  doing: 'doing',
  in_progress: 'doing',
  resume: 'doing',
  '进行中': 'doing',
  '继续': 'doing',
  paused: 'paused',
  pause: 'paused',
  '暂停': 'paused',
  '暂停中': 'paused',
  '休息一下': 'paused',
  done: 'done',
  finished: 'done',
  '已完成': 'done',
}

const SUBJECT_ALIASES: Record<string, string> = {
  '语': '语文',
  '数': '数学',
  '英': '英语',
  '科': '科学',
  '社': '社会',
  '道法': '道德与法治',
  '政治': '道德与法治',
  '信息': '信息技术',
  '信技': '信息技术',
}

export function normalizeStatus(value: unknown): HomeworkStatus | undefined {
  if (typeof value !== 'string') return undefined
  return STATUS_ALIASES[value.trim().toLowerCase()]
}

export function normalizeSubject(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim().replace(/(作业|功课|课)$/, '')
  if (!trimmed) return undefined
  return SUBJECT_ALIASES[trimmed] ?? trimmed
}

export function statusLabel(status: HomeworkStatus): string {
  return STATUS_LABELS[status]
}

export function buildDailySummary(bookId: string, date: string): DailySummary {
  const items = homeworkStore.getByDate(bookId, date)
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

function describe(item: HomeworkItem): string {
  return `「${item.subject} · ${item.title}」`
}

function makeTrace(
  name: string,
  args: Record<string, unknown>,
  ok: boolean,
  summary: string,
  data?: unknown,
): ToolTraceItem {
  return { id: uid('trace'), name, args, ok, summary, data }
}

function resolveDate(value: unknown, ctx: ToolContext): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return value.trim()
  return ctx.date
}

/** 按 id / 学科 / 标题匹配目标作业，都不传则匹配当天全部 */
function matchItems(items: HomeworkItem[], args: Record<string, unknown>): HomeworkItem[] {
  let matched = items

  if (typeof args.id === 'string' && args.id.trim()) {
    return matched.filter((item) => item.id === args.id)
  }

  const subject = normalizeSubject(args.subject)
  if (subject) matched = matched.filter((item) => item.subject === subject)

  if (typeof args.title === 'string' && args.title.trim()) {
    const keyword = args.title.trim()
    const byTitle = matched.filter((item) => item.title.includes(keyword) || keyword.includes(item.title))
    if (byTitle.length) matched = byTitle
  }

  return matched
}

async function toolById(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolTraceItem> {
  const date = resolveDate(args.date, ctx)

  switch (name) {
    case 'list_homework': {
      const items = await homeworkStore.refreshDate(ctx.bookId, date)
      const summary = items.length
        ? `${date} 共 ${items.length} 项作业：${items.map((item) => `${item.subject}·${item.title}(${statusLabel(item.status)})`).join('、')}`
        : `${date} 还没有记录任何作业`
      return makeTrace(name, { date }, true, summary, {
        date,
        items: items.map((item) => ({
          id: item.id,
          subject: item.subject,
          title: item.title,
          status: item.status,
          estimatedMinutes: item.estimatedMinutes,
          actualMinutes: item.actualMinutes,
          note: item.note,
        })),
      })
    }

    case 'add_homework': {
      const subject = normalizeSubject(args.subject)
      const title = typeof args.title === 'string' ? args.title.trim() : ''
      if (!subject || !title) {
        return makeTrace(name, args, false, '新增失败：学科和作业内容都不能为空')
      }
      const existing = await homeworkStore.refreshDate(ctx.bookId, date)
      const duplicated = existing.find((item) => item.subject === subject && item.title === title)
      if (duplicated) {
        return makeTrace(name, { ...args, date }, true, `${describe(duplicated)} 已存在，没有重复添加`, {
          id: duplicated.id,
          duplicated: true,
        })
      }
      const estimated = Number(args.estimated_minutes)
      const item = await homeworkStore.insert({
        bookId: ctx.bookId,
        date,
        subject,
        title,
        estimatedMinutes: Number.isFinite(estimated) && estimated > 0 ? Math.round(estimated) : undefined,
        note: typeof args.note === 'string' && args.note.trim() ? args.note.trim() : undefined,
      })
      const extra = item.estimatedMinutes ? `，预计 ${humanizeMinutes(item.estimatedMinutes)}` : ''
      return makeTrace(name, { ...args, date }, true, `新增 ${describe(item)}${extra}`, { id: item.id })
    }

    case 'update_homework': {
      const status = normalizeStatus(args.status)
      const actual = Number(args.actual_minutes)
      const hasActual = Number.isFinite(actual) && actual > 0
      const note = typeof args.note === 'string' && args.note.trim() ? args.note.trim() : undefined
      const completionType = args.completion_type as HomeworkItem['completionType']
      const hasCompletionType = completionType === 'school' || completionType === 'untimed_home' || completionType === 'timed'
      if (!status && !hasActual && !note && !hasCompletionType) {
        return makeTrace(name, args, false, '更新失败：没有给出要修改的内容（status / actual_minutes / note / completion_type）')
      }
      const items = await homeworkStore.refreshDate(ctx.bookId, date)
      const targets = matchItems(items, args)
      if (!targets.length) {
        return makeTrace(name, { ...args, date }, false, `${date} 没有找到匹配的作业，可以先用 list_homework 看一下`)
      }
      const changes: Partial<HomeworkItem> & { verifyAction?: 'redo' } = {}
      if (status) changes.status = status
      if (hasActual) changes.actualMinutes = Math.round(actual)
      if (note !== undefined) changes.note = note
      if (hasCompletionType) changes.completionType = completionType
      // 撤销已完成 = 家长打回重做（后端白名单 done → todo 仅经 redo，直接改 status 会 409）
      if (status === 'todo') {
        if (auth.account?.role !== 'parent') {
          return makeTrace(name, args, false, '已完成的作业需要家长打回重做，请联系家长操作')
        }
        if (targets.some((item) => item.status === 'done')) {
          delete changes.status
          changes.verifyAction = 'redo'
        }
      }
      for (const item of targets) {
        // 单条打回（混合批次里非 done 的仍走普通 status 流转）
        const patchChanges = item.status === 'done' && changes.verifyAction ? { ...changes, status: undefined } : changes
        await homeworkStore.patch(item.id, patchChanges)
      }
      const parts: string[] = []
      if (status) {
        parts.push(targets.length === 1 ? `已把 ${describe(targets[0])} 标记为${statusLabel(status)}` : `已把 ${targets.length} 项作业标记为${statusLabel(status)}`)
      }
      if (hasCompletionType) parts.push(`完成方式：${COMPLETION_LABELS[completionType]}`)
      if (hasActual) parts.push(`用时 ${humanizeMinutes(Math.round(actual))}`)
      if (note) parts.push(`备注：${note}`)
      const summary = parts.join('，')
      return makeTrace(name, { ...args, date }, true, summary, {
        date,
        updated: targets.map((item) => ({ id: item.id, subject: item.subject, title: item.title, status: status ?? item.status })),
      })
    }

    case 'delete_homework': {
      const items = await homeworkStore.refreshDate(ctx.bookId, date)
      const targets = matchItems(items, args)
      if (!targets.length) {
        return makeTrace(name, { ...args, date }, false, `${date} 没有找到要删除的作业`)
      }
      for (const item of targets) {
        await homeworkStore.remove(item.id)
      }
      const names = targets.map((item) => `${item.subject}·${item.title}`).join('、')
      return makeTrace(name, { ...args, date }, true, `已删除 ${names}`, { date, deleted: targets.length })
    }

    case 'review_homework': {
      const comment = typeof args.comment === 'string' ? args.comment.trim() : ''
      const suggestion = typeof args.suggestion === 'string' ? args.suggestion.trim() : ''
      if (!comment) {
        return makeTrace(name, args, false, '点评失败：评语（comment）不能为空')
      }
      const items = await homeworkStore.refreshDate(ctx.bookId, date)
      const targets = matchItems(items, args)
      if (!targets.length) {
        return makeTrace(name, { ...args, date }, false, `${date} 没有找到匹配的作业，可以先用 list_homework 看一下`)
      }
      for (const item of targets) {
        await homeworkStore.patch(item.id, {
          feedback: comment,
          ...(suggestion ? { feedbackSuggestion: suggestion } : {}),
        })
      }
      const names = targets.map((item) => `${item.subject}·${item.title}`).join('、')
      return makeTrace(name, { ...args, date }, true, `已为 ${names} 写入 AI 评语${suggestion ? '和优化建议' : ''}`, {
        date,
        reviewed: targets.map((item) => ({ id: item.id, subject: item.subject, title: item.title })),
      })
    }

    case 'get_daily_summary': {
      await homeworkStore.refreshDate(ctx.bookId, date)
      const summary = buildDailySummary(ctx.bookId, date)
      const text = summary.total
        ? `${date} 共 ${summary.total} 项，已完成 ${summary.done} 项（${summary.doneRate}%）${summary.actualMinutes ? `，累计用时 ${humanizeMinutes(summary.actualMinutes)}` : ''}${summary.pending.length ? `；未完成：${summary.pending.map((item) => `${item.subject}·${item.title}`).join('、')}` : '；全部完成 🎉'}`
        : `${date} 还没有记录作业`
      return makeTrace(name, { date }, true, text, summary)
    }

    case 'save_mistakes': {
      const subject = normalizeSubject(args.subject)
      if (!subject) {
        return makeTrace(name, args, false, '积累错题失败：subject（学科）不能为空')
      }
      /** 只保留合法项：type 缺省按易错题处理，content 为空则丢弃；单次最多 20 条 */
      const parsed = (Array.isArray(args.items) ? args.items : [])
        .map((raw) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}))
        .map((raw) => ({
          type: raw.type === 'word' ? 'word' : 'problem',
          content: typeof raw.content === 'string' ? raw.content.trim() : '',
          note: typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim() : undefined,
        }))
        .filter((item) => item.content)
        .slice(0, 20)
      if (!parsed.length) {
        return makeTrace(name, args, false, '积累错题失败：items 需为非空数组，每项需含 type（word/problem）和 content')
      }
      const res = await apiRequest<{ added: number; skipped: number }>('/api/mistakes', {
        method: 'POST',
        body: JSON.stringify({
          bookId: ctx.bookId,
          date,
          subject,
          sourceHomeworkId: typeof args.id === 'string' && args.id.trim() ? args.id.trim() : undefined,
          items: parsed.map((item) => ({ ...item, subject })),
        }),
      })
      void mistakeStore.refresh(ctx.bookId)
      const wordCount = parsed.filter((item) => item.type === 'word').length
      const problemCount = parsed.length - wordCount
      const typeText = [
        wordCount ? `${wordCount} 个易错词` : '',
        problemCount ? `${problemCount} 道易错题` : '',
      ]
        .filter(Boolean)
        .join('、')
      const dupText = res.skipped ? `（${res.skipped} 条此前已积累过，自动跳过）` : ''
      return makeTrace(name, { ...args, date }, true, `已为「${subject}」积累 ${typeText}${dupText}`, {
        added: res.added,
        skipped: res.skipped,
      })
    }

    default:
      return makeTrace(name, args, false, `未知工具：${name}`)
  }
}

export const toolSchemas: ToolSchema[] = [
  {
    type: 'function',
    function: {
      name: 'list_homework',
      description: '查询某一天已经记录的作业清单。在不确定存在哪些作业时先调用它。',
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: '日期，格式 YYYY-MM-DD，默认使用用户正在查看的日期' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_homework',
      description: '新增一项作业（写入当前选中的作业本，一本作业本对应一个孩子）。用户说"今天有/还有/老师布置了……"时使用。',
      parameters: {
        type: 'object',
        properties: {
          subject: { type: 'string', description: '学科，例如 语文、数学、英语' },
          title: { type: 'string', description: '作业内容，尽量简短，例如"口算题卡 第12页"' },
          date: { type: 'string', description: '日期，格式 YYYY-MM-DD，默认用户正在查看的日期' },
          estimated_minutes: { type: 'number', description: '预计完成用时（分钟）' },
          note: { type: 'string', description: '补充备注' },
        },
        required: ['subject', 'title'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_homework',
      description:
        '更新作业状态或用时。用户说"写完了/做完了/还没写/正在写/休息一下（暂停）/继续写"时使用；只传 subject 表示该学科下匹配到的作业都会更新。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '作业 id，最精确的定位方式' },
          subject: { type: 'string', description: '学科，例如 数学' },
          title: { type: 'string', description: '作业内容关键词，用于缩小匹配范围' },
          status: {
            type: 'string',
            enum: ['todo', 'doing', 'paused', 'done'],
            description: 'todo=未开始，doing=进行中（也用于从暂停中继续），paused=暂停休息，done=已完成',
          },
          completion_type: {
            type: 'string',
            enum: ['school', 'untimed_home', 'timed'],
            description:
              '完成方式，标记 done 时可选：school=学校直接完成，untimed_home=家里做完但没计时（点过开始的完成会自动记为 timed 家里计时完成）',
          },
          actual_minutes: { type: 'number', description: '实际用时（分钟）' },
          note: { type: 'string', description: '补充备注' },
          date: { type: 'string', description: '日期，格式 YYYY-MM-DD，默认用户正在查看的日期' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_homework',
      description: '删除记录错误的作业。用户说"删掉/取消/不用做了"时使用。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '作业 id' },
          subject: { type: 'string', description: '学科' },
          title: { type: 'string', description: '作业内容关键词' },
          date: { type: 'string', description: '日期，格式 YYYY-MM-DD' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'review_homework',
      description:
        '把 AI 对某项作业的点评写入记录：评语与优化建议。家长上传作业照片要求点评时，对每个匹配到的作业调用一次。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '作业 id，最精确的定位方式' },
          subject: { type: 'string', description: '学科，例如 数学' },
          title: { type: 'string', description: '作业内容关键词，用于缩小匹配范围' },
          comment: { type: 'string', description: 'AI 评语，2~3 句，先肯定亮点再指出问题' },
          suggestion: { type: 'string', description: '优化空间：1~2 条具体可操作的改进建议' },
          date: { type: 'string', description: '日期，格式 YYYY-MM-DD，默认用户正在查看的日期' },
        },
        required: ['comment'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'save_mistakes',
      description:
        '点评作业时把识别到的错题积累进错题本（按作业本归属，内容重复会自动去重）。学科规则：语文积累易错词和易错题、英语积累易错词和易错题、数学只积累易错题。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '来源作业 id，把错题归属到这条作业' },
          subject: { type: 'string', description: '学科，例如 语文、数学、英语' },
          date: { type: 'string', description: '日期，格式 YYYY-MM-DD，默认用户正在查看的日期' },
          items: {
            type: 'array',
            description: '错题/易错词列表，一次最多 20 条',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: ['word', 'problem'], description: 'word=易错词，problem=易错题' },
                content: { type: 'string', description: '易错词或易错题内容，简短准确（如写错的字词、错题的题干）' },
                note: { type: 'string', description: '补充说明：错在哪里、正确写法或答案' },
              },
              required: ['type', 'content'],
            },
          },
        },
        required: ['subject', 'items'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_daily_summary',
      description: '统计某一天的作业完成情况，包括完成率、累计用时和剩余未完成清单。',
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: '日期，格式 YYYY-MM-DD，默认用户正在查看的日期' },
        },
      },
    },
  },
]

/** 执行一次工具调用（读写都走后端 API），返回可直接展示的轨迹记录 */
export async function executeTool(name: string, rawArgs: unknown, ctx: ToolContext): Promise<ToolTraceItem> {
  const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? (rawArgs as Record<string, unknown>) : {}
  try {
    return await toolById(name, args, ctx)
  } catch (error) {
    return makeTrace(name, args, false, `工具执行异常：${error instanceof Error ? error.message : String(error)}`)
  }
}
