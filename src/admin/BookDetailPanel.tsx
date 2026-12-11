import { Alert, Select, Statistic, Table } from 'antd'
import type { TableProps } from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { formatDateLabel, humanizeMinutes, todayKey } from '../lib/date'
import { buildColumns } from './SubjectDetail'
import { homeworkDates, type HomeworkItem, type HomeworkStatus, type VerifyAction } from '../types'

interface BookDetailPanelProps {
  /** 当前选中的作业本名 */
  bookName?: string
  /** 当前作业本下的全部作业记录 */
  items: HomeworkItem[]
  /** 家长核对动作：pass=核对通过，redo=打回重做，undo=撤销核对 */
  onVerify: (item: HomeworkItem, action: VerifyAction) => void
  /** 切换某条记录的「需跟进」标记 */
  onToggleFollowUp: (item: HomeworkItem) => void
  /** 点学科进入单科详情页（只看本子内的数据） */
  onSelectSubject: (subject: string) => void
}

interface BookStat {
  total: number
  done: number
  doing: number
  todo: number
  doneRate: number
  minutes: number
  days: number
  unverified: number
  followUps: number
  redos: number
}

const STATUS_FILTER_OPTIONS: Array<{ value: HomeworkStatus | 'all'; label: string }> = [
  { value: 'all', label: '全部状态' },
  { value: 'done', label: '已完成' },
  { value: 'doing', label: '进行中' },
  { value: 'paused', label: '休息中' },
  { value: 'todo', label: '未开始' },
]

/** 家长端「作业本」视图：单个作业本的精细作业展示（统计 + 筛选 + 逐条作业明细） */
export default function BookDetailPanel({
  bookName,
  items,
  onVerify,
  onToggleFollowUp,
  onSelectSubject,
}: BookDetailPanelProps) {
  /** 明细筛选：按学科 / 按状态，'all' 为不过滤 */
  const [subjectFilter, setSubjectFilter] = useState<string>('all')
  const [statusFilter, setStatusFilter] = useState<HomeworkStatus | 'all'>('all')
  /** 日期筛选：明细表只展示选中当天的数据；null 表示暂无可选日期 */
  const [dateFilter, setDateFilter] = useState<string | null>(null)

  const stat = useMemo<BookStat>(() => {
    const done = items.filter((item) => item.status === 'done').length
    const doing = items.filter((item) => item.status === 'doing' || item.status === 'paused').length
    return {
      total: items.length,
      done,
      doing,
      todo: items.length - done - doing,
      doneRate: items.length ? Math.round((done / items.length) * 100) : 0,
      minutes: items.reduce((sum, item) => sum + (item.actualMinutes ?? item.redoMinutes ?? 0), 0),
      days: new Set(items.flatMap((item) => homeworkDates(item))).size,
      unverified: items.filter((item) => item.status === 'done' && !item.verifiedAt).length,
      followUps: items.filter((item) => item.followUpAt).length,
      redos: items.reduce((sum, item) => sum + (item.redoCount ?? 0), 0),
    }
  }, [items])

  /** 本子里出现过的学科（筛选下拉选项） */
  const subjectOptions = useMemo(
    () => [...new Set(items.map((item) => item.subject))].sort().map((subject) => ({ value: subject, label: subject })),
    [items],
  )

  /** 本子里出现过的日期（倒序，附当天作业条数，供日期筛选下拉） */
  const dateOptions = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of items) {
      for (const date of homeworkDates(item)) counts.set(date, (counts.get(date) ?? 0) + 1)
    }
    return [...counts.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, count]) => ({ value: date, label: `${formatDateLabel(date)}（${count} 项）` }))
  }, [items])

  /** 数据到位后自动选中默认日期：今天优先，今天没作业则选最近有作业的一天 */
  useEffect(() => {
    if (!dateOptions.length) return
    if (dateFilter && dateOptions.some((option) => option.value === dateFilter)) return
    const today = todayKey()
    setDateFilter(dateOptions.some((option) => option.value === today) ? today : dateOptions[0].value)
  }, [dateOptions, dateFilter])

  const filtered = useMemo(
    () =>
      items
        .filter((item) => dateFilter !== null && homeworkDates(item).includes(dateFilter))
        .filter((item) => (subjectFilter === 'all' || item.subject === subjectFilter) && (statusFilter === 'all' || item.status === statusFilter))
        .sort((a, b) => b.createdAt - a.createdAt),
    [items, dateFilter, subjectFilter, statusFilter],
  )

  /** 明细已按日期收敛到单天，日期列冗余可隐藏 */
  const columns: TableProps<HomeworkItem>['columns'] = buildColumns(onVerify, onToggleFollowUp, false, {
    showSubjectColumn: true,
    showCompletionColumn: true,
    onSelectSubject,
  })

  return (
    <>
      <div className="book-detail-head">
        <h2>{bookName ? `作业本「${bookName}」` : '作业本明细'}</h2>
        <p className="panel-sub">
          共 {stat.total} 条 · 覆盖 {stat.days} 天 · 完成率 {stat.doneRate}% · 累计实际用时{' '}
          {stat.minutes ? humanizeMinutes(stat.minutes) : '—'} · 点学科名可进入单科详情
        </p>
      </div>

      <section className="stat-cards">
        <div className="stat-card">
          <Statistic title="作业总数" value={stat.total} valueStyle={{ fontSize: 22 }} />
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
          <Statistic title="待核对" value={stat.unverified} valueStyle={{ fontSize: 22 }} />
        </div>
        <div className="stat-card">
          <Statistic title="需跟进" value={stat.followUps} valueStyle={{ fontSize: 22 }} />
        </div>
        <div className="stat-card">
          <Statistic title="打回重做" value={stat.redos} valueStyle={{ fontSize: 22 }} />
        </div>
        <div className="stat-card">
          <Statistic title="累计实际用时" value={stat.minutes ? humanizeMinutes(stat.minutes) : '—'} valueStyle={{ fontSize: 22 }} />
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>作业明细</h2>
          <div className="book-filters">
            <Select
              size="small"
              style={{ minWidth: 168 }}
              placeholder="选择日期"
              value={dateFilter ?? undefined}
              onChange={setDateFilter}
              disabled={!dateOptions.length}
              options={dateOptions}
            />
            <Select
              size="small"
              style={{ minWidth: 120 }}
              value={subjectFilter}
              onChange={setSubjectFilter}
              disabled={!subjectOptions.length}
              options={[{ value: 'all', label: '全部学科' }, ...subjectOptions]}
            />
            <Select
              size="small"
              style={{ minWidth: 110 }}
              value={statusFilter}
              onChange={setStatusFilter}
              options={STATUS_FILTER_OPTIONS}
            />
          </div>
        </div>
        <Table<HomeworkItem>
          size="small"
          rowKey="id"
          columns={columns}
          dataSource={filtered}
          pagination={filtered.length > 50 ? { pageSize: 50, hideOnSinglePage: true } : false}
          className="panel-table"
          locale={{ emptyText: <Alert type="info" showIcon={false} message={dateFilter ? '当天没有符合筛选条件的作业' : '暂无作业数据'} /> }}
        />
      </section>
    </>
  )
}
