import { ArrowLeftOutlined } from '@ant-design/icons'
import { Alert, Button, Progress, Statistic } from 'antd'
import { useMemo } from 'react'
import { humanizeMinutes } from '../lib/date'
import type { HomeworkItem } from '../types'

interface DayDetailProps {
  /** 当天日期，格式 YYYY-MM-DD */
  date: string
  /** 当前作业本名称（孩子名），用于标题展示 */
  bookName?: string
  /** 该日期下的全部作业记录 */
  items: HomeworkItem[]
  /** 点击某学科进入单科作业详情页 */
  onSelectSubject: (subject: string) => void
  onBack: () => void
}

interface DaySubjectRow {
  subject: string
  total: number
  done: number
  doing: number
  todo: number
  minutes: number
  /** 当天需跟进的作业标题列表 */
  followUps: string[]
}

/** 家长端当日详情页：展示某天各学科的作业完成情况，可再进入单科作业详情页 */
export default function DayDetail({ date, bookName, items, onSelectSubject, onBack }: DayDetailProps) {
  /** 当天整体统计 */
  const stat = useMemo(() => {
    const done = items.filter((item) => item.status === 'done').length
    const doing = items.filter((item) => item.status === 'doing' || item.status === 'paused').length
    const minutes = items.reduce((sum, item) => sum + (item.actualMinutes ?? 0), 0)
    return {
      total: items.length,
      done,
      doing,
      todo: items.length - done - doing,
      doneRate: items.length ? Math.round((done / items.length) * 100) : 0,
      minutes,
    }
  }, [items])

  /** 按学科汇总当天的作业情况 */
  const subjectRows = useMemo<DaySubjectRow[]>(() => {
    const map = new Map<string, HomeworkItem[]>()
    for (const item of items) {
      const list = map.get(item.subject)
      if (list) list.push(item)
      else map.set(item.subject, [item])
    }
    return [...map.entries()]
      .map(([subject, list]) => {
        const done = list.filter((item) => item.status === 'done').length
        const doing = list.filter((item) => item.status === 'doing' || item.status === 'paused').length
        return {
          subject,
          total: list.length,
          done,
          doing,
          todo: list.length - done - doing,
          minutes: list.reduce((sum, item) => sum + (item.actualMinutes ?? 0), 0),
          followUps: list.filter((item) => item.followUpAt).map((item) => item.title),
        }
      })
      .sort((a, b) => b.total - a.total)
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
            {date} 当日情况
          </h2>
          <p>
            共 {stat.total} 条作业 · 完成率 {stat.doneRate}% · 累计实际用时{' '}
            {stat.minutes ? humanizeMinutes(stat.minutes) : '—'}
          </p>
        </div>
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
          <Statistic title="累计实际用时" value={stat.minutes ? humanizeMinutes(stat.minutes) : '—'} valueStyle={{ fontSize: 22 }} />
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>当日各科情况</h2>
          <p className="panel-sub">点击「详情」进入单科作业详情页</p>
        </div>
        <div className="subject-list">
          {subjectRows.map((row) => {
            const percent = row.total ? Math.round((row.done / row.total) * 100) : 0
            return (
              <div key={row.subject} className="subject-row">
                <div className="subject-row-head">
                  <strong>{row.subject}</strong>
                  <span>
                    {row.total} 项 · 完成 {row.done} · 进行中 {row.doing} ·{' '}
                    {row.minutes ? humanizeMinutes(row.minutes) : '—'}
                    <Button size="small" type="link" onClick={() => onSelectSubject(row.subject)}>
                      详情
                    </Button>
                  </span>
                </div>
                <Progress percent={percent} size="small" strokeColor={{ '0%': '#6366f1', '100%': '#10b981' }} />
                {row.followUps.length > 0 && (
                  <div className="subject-row-followups">
                    <span className="subject-row-followups-label">需跟进</span>
                    {row.followUps.join('、')}
                  </div>
                )}
              </div>
            )
          })}
          {!subjectRows.length && <Alert type="info" showIcon={false} message="当天没有作业记录" />}
        </div>
      </section>
    </div>
  )
}
