import { Alert, Button, Progress, Statistic, Table, Tag } from 'antd'
import type { TableProps } from 'antd'
import { useMemo } from 'react'
import { humanizeMinutes, shiftDateKey, todayKey } from '../lib/date'
import { COMPLETION_LABELS } from '../lib/tools'
import { homeworkDates, type HomeworkItem } from '../types'

interface DailyRow {
  date: string
  total: number
  done: number
  doing: number
  todo: number
  /** 完成方式分布：家里计时 / 学校完成 / 家里未计时 */
  timed: number
  school: number
  untimedHome: number
  unverified: number
  /** 需跟进的作业条数，大于 0 时日期显示红点 */
  followUps: number
  /** 当天被家长打回重做的次数合计 */
  redos: number
  minutes: number
  doneRate: number
}

interface SubjectRow {
  subject: string
  total: number
  done: number
  minutes: number
}

/** 近 14 天趋势图的单日数据点 */
interface TrendDay {
  date: string
  total: number
  done: number
  minutes: number
}

function summarize(items: HomeworkItem[]) {
  const done = items.filter((item) => item.status === 'done').length
  const doing = items.filter((item) => item.status === 'doing' || item.status === 'paused').length
  return { total: items.length, done, doing, todo: items.length - done - doing }
}

function groupBy(items: HomeworkItem[], key: (item: HomeworkItem) => string) {
  const map = new Map<string, HomeworkItem[]>()
  for (const item of items) {
    const group = key(item)
    const list = map.get(group)
    if (list) list.push(item)
    else map.set(group, [item])
  }
  return map
}

function buildDailyColumns(onOpenDate: (date: string) => void): TableProps<DailyRow>['columns'] {
  return [
    {
      title: '日期',
      dataIndex: 'date',
      render: (_, row) => (
        <span className="date-cell">
          {row.date}
          {row.followUps > 0 && (
            <span className="date-dot" title={`当天有 ${row.followUps} 项作业需跟进`} />
          )}
        </span>
      ),
    },
    { title: '总数', dataIndex: 'total' },
    { title: '完成', dataIndex: 'done' },
    {
      title: '完成方式',
      dataIndex: 'timed',
      render: (_, row) => {
        const marked = row.timed + row.school + row.untimedHome
        if (!row.done || !marked) return '—'
        return (
          <span className="cell-completion">
            {row.timed > 0 && <Tag color="green">计时 {row.timed}</Tag>}
            {row.school > 0 && <Tag color="geekblue">学校 {row.school}</Tag>}
            {row.untimedHome > 0 && <Tag color="gold">未计时 {row.untimedHome}</Tag>}
          </span>
        )
      },
    },
    { title: '进行中', dataIndex: 'doing' },
    { title: '待办', dataIndex: 'todo' },
    {
      title: '打回',
      dataIndex: 'redos',
      render: (_, row) =>
        row.redos > 0 ? <Tag color="volcano" className="followup-tag">打回 {row.redos}</Tag> : 0,
    },
    {
      title: '未核对',
      dataIndex: 'unverified',
      render: (_, row) =>
        row.unverified > 0 ? <span className="cell-unverified">{row.unverified}</span> : row.unverified,
    },
    {
      title: '完成率',
      dataIndex: 'doneRate',
      render: (_, row) => (
        <div className="bar-cell">
          <Progress
            percent={row.doneRate}
            size="small"
            showInfo={false}
            strokeColor={{ '0%': '#6366f1', '100%': '#10b981' }}
            style={{ width: 90, marginInlineEnd: 8 }}
          />
          {row.doneRate}%
        </div>
      ),
    },
    { title: '实际用时', dataIndex: 'minutes', render: (minutes: number) => humanizeMinutes(minutes) },
    {
      title: '操作',
      width: 80,
      render: (_, row) => (
        <Button size="small" type="link" onClick={() => onOpenDate(row.date)}>
          详情
        </Button>
      ),
    },
  ]
}

/** 纯 CSS 柱状图：无第三方依赖，后期注意力曲线等图表可在此基础上扩展 */
function TrendBars({ rows, pick, titleFor, ariaLabel }: {
  rows: TrendDay[]
  pick: (row: TrendDay) => number
  titleFor: (row: TrendDay) => string
  ariaLabel: string
}) {
  const max = Math.max(...rows.map(pick), 1)
  return (
    <div className="chart-block" role="img" aria-label={ariaLabel}>
      <div className="chart-bars">
        {rows.map((row) => {
          const value = pick(row)
          return (
            <div key={row.date} className="chart-bar-slot">
              <div
                className={value ? 'chart-bar' : 'chart-bar empty'}
                style={{ height: `${Math.max((value / max) * 100, 3)}%` }}
                title={titleFor(row)}
              />
            </div>
          )
        })}
      </div>
      <div className="chart-x-labels">
        {rows.map((row) => (
          <span key={row.date}>{row.date.slice(5)}</span>
        ))}
      </div>
    </div>
  )
}

interface OverviewDashboardProps {
  /** 当前孩子名（副标题展示） */
  studentName?: string
  /** 孩子全部作业本的作业记录（每日概览始终按孩子维度汇总，不区分本子） */
  items: HomeworkItem[]
  loaded: boolean
  /** 点每日表「详情」进入当日详情页 */
  onOpenDate: (date: string) => void
  /** 点学科分布「详情」进入单科详情页 */
  onSelectSubject: (subject: string) => void
}

/** 家长端「每日概览」Dashboard：统计卡 + 趋势图表 + 完成方式分布 + 每日表 + 学科分布，按孩子全部作业本汇总 */
export default function OverviewDashboard({ studentName, items, loaded, onOpenDate, onSelectSubject }: OverviewDashboardProps) {
  const overview = useMemo(() => {
    const s = summarize(items)
    const minutes = items.reduce((sum, item) => sum + (item.actualMinutes ?? item.redoMinutes ?? 0), 0)
    return {
      ...s,
      minutes,
      redos: items.reduce((sum, item) => sum + (item.redoCount ?? 0), 0),
      doneRate: s.total ? Math.round((s.done / s.total) * 100) : 0,
      /** 完成方式分布：家里计时 / 学校完成 / 家里未计时 */
      timed: items.filter((item) => item.completionType === 'timed').length,
      school: items.filter((item) => item.completionType === 'school').length,
      untimedHome: items.filter((item) => item.completionType === 'untimed_home').length,
    }
  }, [items])

  const dailyRows = useMemo<DailyRow[]>(() => {
    /** 按归属日期分组：跨天作业（周末作业等）计入它安排的每一天 */
    const byDate = new Map<string, HomeworkItem[]>()
    for (const item of items) {
      for (const date of homeworkDates(item)) {
        const list = byDate.get(date)
        if (list) list.push(item)
        else byDate.set(date, [item])
      }
    }
    return [...byDate.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([date, list]) => {
        const s = summarize(list)
        return {
          date,
          ...s,
          timed: list.filter((item) => item.completionType === 'timed').length,
          school: list.filter((item) => item.completionType === 'school').length,
          untimedHome: list.filter((item) => item.completionType === 'untimed_home').length,
          unverified: list.filter((item) => !item.verifiedAt).length,
          followUps: list.filter((item) => item.followUpAt).length,
          redos: list.reduce((sum, item) => sum + (item.redoCount ?? 0), 0),
          minutes: list.reduce((sum, item) => sum + (item.actualMinutes ?? item.redoMinutes ?? 0), 0),
          doneRate: s.total ? Math.round((s.done / s.total) * 100) : 0,
        }
      })
  }, [items])

  const subjectRows = useMemo<SubjectRow[]>(
    () =>
      [...groupBy(items, (item) => item.subject).entries()]
        .map(([subject, list]) => ({
          subject,
          total: list.length,
          done: list.filter((item) => item.status === 'done').length,
          minutes: list.reduce((sum, item) => sum + (item.actualMinutes ?? 0), 0),
        }))
        .sort((a, b) => b.total - a.total),
    [items],
  )

  /** 近 14 天（含今天）趋势：没有数据的天补 0，保证轴连续 */
  const trendDays = useMemo<TrendDay[]>(() => {
    const byDate = new Map(dailyRows.map((row) => [row.date, row]))
    const days: TrendDay[] = []
    for (let i = 13; i >= 0; i--) {
      const date = shiftDateKey(todayKey(), -i)
      const row = byDate.get(date)
      days.push({ date, total: row?.total ?? 0, done: row?.done ?? 0, minutes: row?.minutes ?? 0 })
    }
    return days
  }, [dailyRows])

  /** 完成方式分布（已标记的作业里各方式占比） */
  const mixRows = [
    { key: 'timed', label: COMPLETION_LABELS.timed, count: overview.timed, color: '#10b981' },
    { key: 'school', label: COMPLETION_LABELS.school, count: overview.school, color: '#6366f1' },
    { key: 'untimed_home', label: COMPLETION_LABELS.untimed_home, count: overview.untimedHome, color: '#f59e0b' },
  ]
  const mixMarked = mixRows.reduce((sum, row) => sum + row.count, 0)

  return (
    <>
      <section className="stat-cards">
        <div className="stat-card">
          <Statistic title="总记录数" value={overview.total} valueStyle={{ fontSize: 22 }} />
        </div>
        <div className="stat-card">
          <Statistic title="总体完成率" value={overview.doneRate} suffix="%" valueStyle={{ fontSize: 22 }} />
        </div>
        <div className="stat-card">
          <Statistic title="已完成" value={overview.done} valueStyle={{ fontSize: 22 }} />
        </div>
        <div className="stat-card">
          <Statistic title="待办" value={overview.todo} valueStyle={{ fontSize: 22 }} />
        </div>
        <div className="stat-card">
          <Statistic
            title="完成方式（计时/学校/未计时）"
            value={`${overview.timed} / ${overview.school} / ${overview.untimedHome}`}
            valueStyle={{ fontSize: 22 }}
          />
        </div>
        <div className="stat-card">
          <Statistic title="打回重做" value={overview.redos} valueStyle={{ fontSize: 22 }} />
        </div>
        <div className="stat-card">
          <Statistic title="累计实际用时" value={overview.minutes ? humanizeMinutes(overview.minutes) : '—'} valueStyle={{ fontSize: 22 }} />
        </div>
      </section>

      <main className="admin-grid">
        <section className="panel">
          <div className="panel-head">
            <h2>学习趋势</h2>
            <p className="panel-sub">{studentName ? `${studentName} · ` : ''}近 14 天完成量与实际用时（后续将在此扩展注意力集中时长曲线）</p>
          </div>
          <div className="trend-body">
            <div className="trend-grid">
              <div>
                <div className="chart-block-title">每日完成数</div>
                <TrendBars
                  rows={trendDays}
                  pick={(row) => row.done}
                  titleFor={(row) => `${row.date} · 完成 ${row.done}/${row.total}`}
                  ariaLabel="近 14 天每日完成数柱状图"
                />
              </div>
              <div>
                <div className="chart-block-title">每日实际用时</div>
                <TrendBars
                  rows={trendDays}
                  pick={(row) => row.minutes}
                  titleFor={(row) => `${row.date} · 用时 ${row.minutes ? humanizeMinutes(row.minutes) : '—'}`}
                  ariaLabel="近 14 天每日实际用时柱状图"
                />
              </div>
            </div>
            <div className="completion-mix">
              <div className="chart-block-title">完成方式分布{mixMarked ? `（共标记 ${mixMarked} 条）` : ''}</div>
              <div className="completion-mix-bar">
                {mixMarked === 0 ? (
                  <span className="completion-mix-empty">还没有标记完成方式的作业</span>
                ) : (
                  mixRows.map((row) =>
                    row.count ? (
                      <div
                        key={row.key}
                        style={{ width: `${(row.count / mixMarked) * 100}%`, background: row.color }}
                        title={`${row.label} ${row.count} 条`}
                      />
                    ) : null,
                  )
                )}
              </div>
              <div className="completion-mix-legend">
                {mixRows.map((row) => (
                  <span key={row.key}>
                    <i className="legend-dot" style={{ background: row.color }} />
                    {row.label} {row.count}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>学科分布</h2>
            <p className="panel-sub">当前孩子全部作业本的学科任务量与用时</p>
          </div>
          <div className="subject-list">
            {subjectRows.map((row) => {
              const percent = overview.total ? Math.round((row.total / overview.total) * 100) : 0
              return (
                <div key={row.subject} className="subject-row">
                  <div className="subject-row-head">
                    <strong>{row.subject}</strong>
                    <span>
                      {row.total} 项 · 完成 {row.done} · {row.minutes ? humanizeMinutes(row.minutes) : '—'}
                      <Button size="small" type="link" onClick={() => onSelectSubject(row.subject)}>
                        详情
                      </Button>
                    </span>
                  </div>
                  <Progress
                    percent={percent}
                    size="small"
                    strokeColor={{ '0%': '#6366f1', '100%': '#10b981' }}
                  />
                </div>
              )
            })}
            {loaded && !subjectRows.length && <Alert type="info" showIcon={false} message="暂无数据" />}
          </div>
        </section>

        <section className="panel span-all">
          <div className="panel-head">
            <h2>每日概览</h2>
            <p className="panel-sub">按日期统计完成情况，点「详情」查看当天各科情况</p>
          </div>
          <Table<DailyRow>
            size="small"
            rowKey="date"
            columns={buildDailyColumns(onOpenDate)}
            dataSource={dailyRows}
            loading={!loaded}
            pagination={false}
            className="panel-table"
          />
        </section>
      </main>
    </>
  )
}
