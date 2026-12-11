import { ArrowLeftOutlined } from '@ant-design/icons'
import { Button, Dropdown, Image, Statistic, Table, Tag } from 'antd'
import type { TableProps } from 'antd'
import { useMemo } from 'react'
import { humanizeMinutes } from '../lib/date'
import { useCurrentBookId } from '../lib/store'
import { COMPLETION_LABELS, COMPLETION_TAG_COLOR } from '../lib/tools'
import { homeworkDates, type HomeworkItem, type HomeworkStatus, type VerifyAction } from '../types'
import MistakePanel from './MistakePanel'

const STATUS_TAG_COLOR: Record<HomeworkStatus, string> = {
  todo: 'default',
  doing: 'gold',
  paused: 'warning',
  done: 'success',
}

const STATUS_TEXT: Record<HomeworkStatus, string> = {
  todo: '未开始',
  doing: '进行中',
  paused: '休息中',
  done: '已完成',
}

interface SubjectDetailProps {
  /** 学科名，如「数学」 */
  subject: string
  /** 可选日期（YYYY-MM-DD）；传入时只展示该天的作业明细列表 */
  date?: string
  /** 当前作业本名称（孩子名），用于标题展示 */
  bookName?: string
  /** 该学科（且限定日期）下的作业记录（已按当前作业本过滤） */
  items: HomeworkItem[]
  /** 家长核对：pass=核对通过 redo=打回重做（回到未完成，用时累计） undo=撤销核对 */
  onVerify: (item: HomeworkItem, action: VerifyAction) => void
  /** 切换某条记录的「需跟进」标记 */
  onToggleFollowUp: (item: HomeworkItem) => void
  onBack: () => void
}

function formatClock(ts: number) {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 作业记录表列的额外开关（作业本明细视图需要学科/完成方式列与学科跳转） */
export interface ColumnOptions {
  /** 是否展示学科列 */
  showSubjectColumn?: boolean
  /** 是否展示完成方式列 */
  showCompletionColumn?: boolean
  /** 传入后学科可点击跳转到单科详情 */
  onSelectSubject?: (subject: string) => void
}

/** 作业记录列定义（核对/跟进列依赖核对回调，需在组件内构建；单日视图下日期列冗余可隐藏） */
export function buildColumns(
  onVerify: (item: HomeworkItem, action: VerifyAction) => void,
  onToggleFollowUp: (item: HomeworkItem) => void,
  showDateColumn: boolean,
  options?: ColumnOptions,
): TableProps<HomeworkItem>['columns'] {
  return [
    ...(showDateColumn ? [{ title: '日期', dataIndex: 'date', width: 110 }] : []),
    ...(options?.showSubjectColumn
      ? [
          {
            title: '学科',
            dataIndex: 'subject',
            width: 90,
            render: (subject: string) =>
              options?.onSelectSubject ? (
                <Button size="small" type="link" onClick={() => options.onSelectSubject?.(subject)}>
                  {subject}
                </Button>
              ) : (
                <Tag>{subject}</Tag>
              ),
          },
        ]
      : []),
  {
    title: '作业内容',
    dataIndex: 'title',
    className: 'cell-title',
    render: (_, item) => (
      <div className="subject-item-cell">
        <div className="subject-item-title">
          {item.title}
          {item.followUpAt && <Tag color="red" className="followup-tag">需跟进</Tag>}
          {item.redoCount ? (
            <Tag color="volcano" className="followup-tag" title={`已被家长打回重做 ${item.redoCount} 次${item.status !== 'done' ? '，当前待重做' : ''}`}>
              打回 {item.redoCount} 次
            </Tag>
          ) : null}
        </div>
        {item.note && <div className="subject-item-note">{item.note}</div>}
        {item.images?.length ? (
          <div className="subject-item-images">
            <Image.PreviewGroup items={item.images}>
              {item.images.map((src, idx) => (
                <Image key={idx} src={src} width={36} height={36} style={{ objectFit: 'cover', borderRadius: 6 }} />
              ))}
            </Image.PreviewGroup>
          </div>
        ) : null}
        {item.reviewImages?.length ? (
          <div className="subject-item-review">
            <div className="subject-item-review-label">AI 点评照片</div>
            <div className="subject-item-images">
              <Image.PreviewGroup items={item.reviewImages}>
                {item.reviewImages.map((src, idx) => (
                  <Image key={idx} src={src} width={36} height={36} style={{ objectFit: 'cover', borderRadius: 6 }} />
                ))}
              </Image.PreviewGroup>
            </div>
            {item.feedback && <div className="subject-item-review-text">{item.feedback}</div>}
          </div>
        ) : item.feedback ? (
          <div className="subject-item-review">
            <div className="subject-item-review-label">AI 评语</div>
            <div className="subject-item-review-text">{item.feedback}</div>
          </div>
        ) : null}
      </div>
    ),
  },
  {
    title: '状态',
    dataIndex: 'status',
    width: 90,
    render: (status: HomeworkStatus) => <Tag color={STATUS_TAG_COLOR[status]}>{STATUS_TEXT[status]}</Tag>,
  },
  ...(options?.showCompletionColumn
    ? [
        {
          title: '完成方式',
          dataIndex: 'completionType',
          width: 100,
          render: (type: HomeworkItem['completionType']) =>
            type ? <Tag color={COMPLETION_TAG_COLOR[type]}>{COMPLETION_LABELS[type]}</Tag> : '—',
        },
      ]
    : []),
  {
    title: '预计用时',
    width: 90,
    render: (_, item) => (item.estimatedMinutes ? humanizeMinutes(item.estimatedMinutes) : '—'),
  },
  {
    title: '实际用时',
    width: 90,
    render: (_, item) => (item.actualMinutes ? humanizeMinutes(item.actualMinutes) : '—'),
  },
  {
    title: '开始 / 完成',
    width: 180,
    render: (_, item) =>
      item.startedAt || item.completedAt
        ? `${item.startedAt ? formatClock(item.startedAt) : '—'} ~ ${item.completedAt ? formatClock(item.completedAt) : '—'}`
        : '—',
  },
  {
    title: '核对',
    dataIndex: 'verifiedAt',
    width: 130,
    render: (_, item) => {
      if (item.verifiedAt) {
        return (
          <span className="subject-verify-cell">
            <Tag color="success">已核对</Tag>
            <Button size="small" type="link" onClick={() => onVerify(item, 'undo')}>
              撤销
            </Button>
          </span>
        )
      }
      return (
        <span className="subject-verify-cell">
          <Tag color={item.redoCount ? 'warning' : 'default'}>{item.redoCount ? '待重做' : '未核对'}</Tag>
          {/* 核对时二选一：通过，或打回重做（作业流转回未完成，计时在原基础上累计） */}
          <Dropdown
            menu={{
              items: [
                { key: 'pass', label: '✓ 核对通过' },
                { key: 'redo', label: '↺ 打回重做', danger: true },
              ],
              onClick: ({ key }) => onVerify(item, key as VerifyAction),
            }}
            trigger={['click']}
          >
            <Button size="small" type="link">
              核对
            </Button>
          </Dropdown>
        </span>
      )
    },
  },
  {
    title: '跟进',
    dataIndex: 'followUpAt',
    width: 120,
    render: (_, item) => (
      <Button size="small" type="link" danger={!!item.followUpAt} onClick={() => onToggleFollowUp(item)}>
        {item.followUpAt ? '取消跟进' : '标记跟进'}
      </Button>
    ),
  },
  ]
}

/** 家长端学科详情页：展示某本作业本某个学科（可限定某天）的作业内容、完成情况、用时与错题本 */
export default function SubjectDetail({
  subject,
  date,
  bookName,
  items,
  onVerify,
  onToggleFollowUp,
  onBack,
}: SubjectDetailProps) {
  const currentBookId = useCurrentBookId()
  const sorted = useMemo(
    () => [...items].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt),
    [items],
  )
  const stat = useMemo(() => {
    const done = items.filter((item) => item.status === 'done').length
    const doing = items.filter((item) => item.status === 'doing' || item.status === 'paused').length
    const minutes = items.reduce((sum, item) => sum + (item.actualMinutes ?? item.redoMinutes ?? 0), 0)
    const days = new Set(items.flatMap((item) => homeworkDates(item))).size
    return {
      total: items.length,
      done,
      doing,
      todo: items.length - done - doing,
      doneRate: items.length ? Math.round((done / items.length) * 100) : 0,
      minutes,
      days,
    }
  }, [items])

  return (
    <div className="subject-detail">
      <div className="subject-detail-head">
        <Button icon={<ArrowLeftOutlined />} onClick={onBack}>
          返回
        </Button>
        <div className="subject-detail-title">
          <h2>
            {bookName ? `${bookName} · ` : ''}
            {subject}
            {date ? ` · ${date}` : ''}
          </h2>
          <p>
            {date
              ? `${date} 共 ${stat.total} 条作业 · 完成率 ${stat.doneRate}% · 累计实际用时 ${stat.minutes ? humanizeMinutes(stat.minutes) : '—'}`
              : `共 ${stat.total} 条记录 · 覆盖 ${stat.days} 天 · 完成率 ${stat.doneRate}% · 累计实际用时 ${stat.minutes ? humanizeMinutes(stat.minutes) : '—'}`}
          </p>
        </div>
      </div>

      <section className="stat-cards">
        <div className="stat-card">
          <Statistic title="总记录数" value={stat.total} valueStyle={{ fontSize: 22 }} />
        </div>
        <div className="stat-card">
          <Statistic title="已完成" value={stat.done} valueStyle={{ fontSize: 22 }} />
        </div>
        <div className="stat-card">
          <Statistic title="进行中" value={stat.doing} valueStyle={{ fontSize: 22 }} />
        </div>
        <div className="stat-card">
          <Statistic title="待办" value={stat.todo} valueStyle={{ fontSize: 22 }} />
        </div>
        <div className="stat-card">
          <Statistic title="完成率" value={stat.doneRate} suffix="%" valueStyle={{ fontSize: 22 }} />
        </div>
        <div className="stat-card">
          <Statistic title="累计实际用时" value={stat.minutes ? humanizeMinutes(stat.minutes) : '—'} valueStyle={{ fontSize: 22 }} />
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>作业记录</h2>
          <p className="panel-sub">{date ? '仅展示当天的作业明细，点击图片可放大查看' : '按日期倒序，点击图片可放大查看作业内容'}</p>
        </div>
        <Table<HomeworkItem>
          size="small"
          rowKey="id"
          columns={buildColumns(onVerify, onToggleFollowUp, !date)}
          dataSource={sorted}
          pagination={false}
          className="panel-table"
        />
      </section>

      {/* 该学科的错题本：AI 点评作业照片时积累的易错词/易错题 */}
      {currentBookId && <MistakePanel bookId={currentBookId} subject={subject} />}
    </div>
  )
}
