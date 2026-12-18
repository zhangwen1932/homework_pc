import { DeleteOutlined, DoubleRightOutlined, EditOutlined } from '@ant-design/icons'
import {
  Badge,
  Button,
  Card,
  DatePicker,
  Empty,
  Image as AntImage,
  Popconfirm,
  Progress,
  Select,
  Statistic,
  Tabs,
  Tag,
} from 'antd'
import dayjs from 'dayjs'
import { useEffect, useState, type ReactNode } from 'react'
import { humanizeMinutes, todayKey } from '../../lib/date'
import { useAccount } from '../../lib/auth'
import { navigate, paths } from '../../lib/router'
import { apiRequest } from '../../lib/api'
import { bookStore, homeworkStore, useBooks, useCurrentBookId, useCurrentStudentId, useHomeworkDates, useHomeworkVersion, useStudents } from '../../lib/store'
import { COMPLETION_LABELS, COMPLETION_TAG_COLOR, STATUS_LABELS, STATUS_TAG_COLOR, subjectTextColor } from '../../lib/tools'
import { homeworkDates, type HomeworkItem } from '../../types'
import CompletionModal from './CompletionModal'
import DoingBanner from './DoingBanner'
import PostponeModal from './PostponeModal'

interface HomeworkBoardProps {
  dateKey: string
  items: HomeworkItem[]
  onShiftDate: (delta: number) => void
  onToday: () => void
  onAction: (name: string, args: Record<string, unknown>) => void
  /** 清空当前选中的作业本的当天数据 */
  onClear: () => void
}

/** 卡片上展示的累计休息时长：休息中实时走秒（含本次休息），其余显示已累计值，无休息时不渲染 */
function RestTime({ pausedAt, pausedSeconds }: { pausedAt?: number; pausedSeconds?: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (pausedAt === undefined) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [pausedAt])
  const seconds =
    (pausedSeconds ?? 0) + (pausedAt !== undefined ? Math.max(0, Math.floor((now - pausedAt) / 1000)) : 0)
  if (seconds <= 0) return null
  const label = seconds < 60 ? `${seconds} 秒` : humanizeMinutes(Math.round(seconds / 60))
  return <span className="card-rest">休息 {label}</span>
}

/** 跨天标识：作业归属多天时显示日期列表（周末作业周五布置、周六日继续做的场景） */
function CrossDayTag({ item }: { item: HomeworkItem }) {
  const dates = homeworkDates(item)
  if (dates.length <= 1) return null
  const label = dates.map((d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`).join('·')
  return (
    <Tag color="purple" title={`这份作业安排在 ${dates.join('、')} 完成，哪天做完都算`}>
      {label}
    </Tag>
  )
}

/** 顶部统计：当天全部作业的累计休息总时长，有作业休息中时实时走秒 */
function TotalRestTime({ items }: { items: HomeworkItem[] }) {
  const [now, setNow] = useState(() => Date.now())
  const resting = items.some((item) => item.pausedAt !== undefined)
  useEffect(() => {
    if (!resting) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [resting])
  const seconds = items.reduce(
    (sum, item) =>
      sum +
      (item.pausedSeconds ?? 0) +
      (item.pausedAt !== undefined ? Math.max(0, Math.floor((now - item.pausedAt) / 1000)) : 0),
    0,
  )
  return (
    <Statistic
      title="休息时长"
      value={seconds > 0 ? humanizeMinutes(Math.round(seconds / 60)) : '—'}
      valueStyle={{ fontSize: 16, fontWeight: 700 }}
    />
  )
}

export default function HomeworkBoard({
  dateKey,
  items,
  onShiftDate,
  onToday,
  onAction,
  onClear,
}: HomeworkBoardProps) {
  const done = items.filter((item) => item.status === 'done').length
  const rate = items.length ? Math.round((done / items.length) * 100) : 0
  const minutes = items.reduce((sum, item) => sum + (item.actualMinutes ?? item.redoMinutes ?? 0), 0)
  /** 撤销已完成 = 家长打回重做（后端仅家长可走 redo），孩子不显示该按钮 */
  const isParent = useAccount()?.role === 'parent'
  /** 哪些日期有数据（日历圈注） */
  const dateCounts = useHomeworkDates()

  /** 孩子 + 作业本两级切换器：一个孩子名下可有多本作业本（校内/校外等），由家长端维护 */
  const students = useStudents()
  const currentStudentId = useCurrentStudentId()
  const books = useBooks()
  const currentBookId = useCurrentBookId()
  const currentBook = books.find((book) => book.id === currentBookId)
  /** 当前孩子名下的本子（级联过滤） */
  const studentBooks = books.filter((book) => book.studentId === currentStudentId)

  /** 当天未完成的作业（一键顺延的对象） */
  const pendingItems = items.filter((item) => item.status !== 'done')

  /** 一键顺延弹窗开关（日期选择与提交在 PostponeModal 内部管理） */
  const [postponeOpen, setPostponeOpen] = useState(false)
  /** 直接点「完成」且没点过开始时弹出选择：学校完成 / 家里未计时完成（点过开始的完成自动记为家里计时） */
  const [completionTarget, setCompletionTarget] = useState<HomeworkItem | null>(null)

  /** 全孩子范围内唯一进行中的作业（可能是别的本子、别的日期开始的），用于顶部横幅展示 */
  const [doingItem, setDoingItem] = useState<HomeworkItem | null>(null)
  const homeworkVersion = useHomeworkVersion()
  useEffect(() => {
    let cancelled = false
    void (async () => {
      if (!currentStudentId) {
        if (!cancelled) setDoingItem(null)
        return
      }
      try {
        const dayMs = 86_400_000
        const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10)
        const payload = await apiRequest<{ items: HomeworkItem[] }>(
          `/api/homework?studentId=${encodeURIComponent(currentStudentId)}&from=${fmt(Date.now() - 30 * dayMs)}&to=${fmt(Date.now() + 180 * dayMs)}&limit=100`,
        )
        const found = payload.items.find((item) => item.status === 'doing' || item.status === 'paused')
        if (!cancelled) setDoingItem(found ?? null)
      } catch {
        if (!cancelled) setDoingItem(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [currentStudentId, homeworkVersion])

  /** 点横幅定位后要高亮的卡片 */
  const [highlightId, setHighlightId] = useState<string | null>(null)
  /** 当前激活的学科 tab：卡片按学科放在 Tabs 里，antd 未激活过的面板不挂载 DOM，定位前必须先切过去 */
  const [activeTab, setActiveTab] = useState<string>()

  /** 目标卡片渲染出来后平滑滚动到它，随后自动解除高亮 */
  useEffect(() => {
    if (!highlightId) return
    const node = document.getElementById(`hw-card-${highlightId}`)
    if (!node) return
    node.scrollIntoView({ behavior: 'smooth', block: 'center' })
    const timer = setTimeout(() => setHighlightId(null), 2400)
    return () => clearTimeout(timer)
  }, [highlightId, items, activeTab])

  /** 点「正在进行」横幅：切到该作业所在的本子、日期和学科 tab，并高亮对应卡片 */
  const focusDoingItem = () => {
    if (!doingItem) return
    if (doingItem.bookId && doingItem.bookId !== currentBookId) bookStore.select(doingItem.bookId)
    if (doingItem.date !== dateKey) onShiftDate(dayjs(doingItem.date).diff(dayjs(dateKey), 'day'))
    setActiveTab(doingItem.subject)
    setHighlightId(doingItem.id)
  }

  /** 卡片底部操作按钮：状态流转（开始/暂停/继续/完成）+ 编辑 + 删除 */
  const renderActions = (item: HomeworkItem): ReactNode[] => [
    ...(item.status === 'todo'
      ? [
          <Button
            key="start"
            size="small"
            disabled={!!doingItem && doingItem.id !== item.id}
            title={
              doingItem && doingItem.id !== item.id
                ? doingItem.status === 'paused'
                  ? `《${doingItem.title}》休息中，请先继续或完成`
                  : `《${doingItem.title}》正在进行中，请先完成`
                : undefined
            }
            onClick={() => onAction('update_homework', { id: item.id, status: 'doing' })}
          >
            开始
          </Button>,
        ]
      : []),
    ...(item.status === 'doing'
      ? [
          <Button
            key="pause"
            size="small"
            onClick={() => onAction('update_homework', { id: item.id, status: 'paused' })}
          >
            暂停
          </Button>,
        ]
      : []),
    ...(item.status === 'paused'
      ? [
          <Button
            key="resume"
            size="small"
            type="primary"
            onClick={() => onAction('update_homework', { id: item.id, status: 'doing' })}
          >
            继续
          </Button>,
        ]
      : []),
    ...(item.status !== 'done'
      ? [
          <Button
            key="done"
            size="small"
            type={item.status === 'paused' ? 'default' : 'primary'}
            onClick={() => {
              // 点过开始（含休息中）→ 家里计时完成，直接标记；没点开始 → 弹窗选择学校完成/家里未计时完成
              if (item.startedAt) {
                onAction('update_homework', { id: item.id, status: 'done' })
              } else {
                setCompletionTarget(item)
              }
            }}
          >
            完成
          </Button>,
        ]
      : []),
    ...(item.status === 'done' && isParent
      ? [
          <Button key="undo" size="small" onClick={() => onAction('update_homework', { id: item.id, status: 'todo' })}>
            撤销
          </Button>,
        ]
      : []),
    <Button key="edit" size="small" icon={<EditOutlined />} onClick={() => navigate(paths.homeworkDetail(item.id))}>
      详情
    </Button>,
    <Popconfirm
      key="delete"
      title="删除作业"
      description="确定删除这条作业记录吗？"
      okText="删除"
      cancelText="取消"
      okButtonProps={{ danger: true }}
      onConfirm={() => onAction('delete_homework', { id: item.id })}
    >
      <Button size="small" danger icon={<DeleteOutlined />} />
    </Popconfirm>,
  ]

  const groups = new Map<string, HomeworkItem[]>()
  for (const item of items) {
    const list = groups.get(item.subject)
    if (list) list.push(item)
    else groups.set(item.subject, [item])
  }

  /** 切本子/日期后原学科可能不存在了：激活 tab 不在 groups 里时回落到第一个学科，避免面板空白 */
  const firstSubject = [...groups.keys()][0]
  useEffect(() => {
    if (activeTab && !groups.has(activeTab)) setActiveTab(firstSubject)
  }, [activeTab, firstSubject, groups])

  return (
    <section className="panel board-panel">
      <header className="panel-head">
        <div>
          <div className="board-title">
            <h2>当前作业本</h2>
            <Select
              size="small"
              style={{ minWidth: 96 }}
              placeholder="选择孩子"
              value={currentStudentId || undefined}
              onChange={(id) => bookStore.selectStudent(id)}
              options={students.map((student) => ({ value: student.id, label: student.name }))}
            />
            <Select
              size="small"
              style={{ minWidth: 128 }}
              placeholder="选择作业本"
              value={currentBookId || undefined}
              onChange={(id) => bookStore.select(id)}
              options={studentBooks.map((book) => ({ value: book.id, label: book.name }))}
            />
          </div>
          {/* <p className="panel-sub">{currentBook ? `当前：${currentBook.name}` : '作业本由家长在家长端创建'}</p> */}
        </div>
        <DatePicker
          value={dayjs(dateKey)}
          allowClear={false}
          cellRender={(current, info) => {
            if (info.type !== 'date' || !dayjs.isDayjs(current)) return info.originNode
            const key = current.format('YYYY-MM-DD')
            const stat = dateCounts[key]
            if (!stat) return info.originNode
            /** 圈注颜色：今天蓝圈 > 全部完成绿圈 > 有未完成红圈 */
            const classes = ['date-cell']
            if (key === dayjs().format('YYYY-MM-DD')) classes.push('date-cell-today')
            else if (stat.done >= stat.total) classes.push('date-cell-done')
            else classes.push('date-cell-pending')
            return (
              <div className={classes.join(' ')} title={`${key} 有 ${stat.total} 条作业，已完成 ${stat.done} 条`}>
                {info.originNode}
              </div>
            )
          }}
          onOpenChange={(open) => {
            if (open && currentBookId) void homeworkStore.refreshDateCounts(currentBookId)
          }}
          onChange={(date) => {
            if (!date) return
            const delta = date.diff(dayjs(dateKey), 'day')
            if (delta !== 0) onShiftDate(delta)
          }}
        />
      </header>

      <div className="stats">
        <Statistic title="已完成" value={done} suffix={`/${items.length}`} valueStyle={{ fontSize: 16, fontWeight: 700 }} />
        {/* <Statistic title="进行中" value={doing} valueStyle={{ fontSize: 16, fontWeight: 700 }} /> */}
        <Statistic title="完成率" value={rate} suffix="%" valueStyle={{ fontSize: 16, fontWeight: 700 }} />
        <Statistic
          title="累计用时"
          value={minutes ? humanizeMinutes(minutes) : '—'}
          valueStyle={{ fontSize: 16, fontWeight: 700 }}
        />
        <TotalRestTime items={items} />
      </div>
      <div className="progress-row">
        <Progress percent={rate} showInfo={false} strokeColor={{ '0%': '#6366f1', '100%': '#10b981' }} />
      </div>

      {doingItem && (
        <DoingBanner item={doingItem} currentBookId={currentBookId} dateKey={dateKey} onFocus={focusDoingItem} />
      )}

      <div className="board-body">
        {items.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            style={{ padding: '48px 12px' }}
            description={
              <>
                这一天还没有作业记录。
                <br />
                可以在左边说一句「明天有英语单词听写」试试。
              </>
            }
          />
        ) : (
          <Tabs
            className="board-tabs"
            activeKey={activeTab}
            onChange={setActiveTab}
            items={Array.from(groups, ([subject, group]) => {
              /** 该学科未完成数，用角标挂在 tab 文字右上角 */
              const pending = group.filter((item) => item.status !== 'done').length
              return {
                key: subject,
                label: (
                  <Badge count={pending} size="small" color="#ef4444" offset={[4, -3]} title={`${pending} 项未完成`}>
                    <span className="board-tab-label" style={{ color: subjectTextColor(subject) }}>
                      {subject}
                    </span>
                  </Badge>
                ),
                children: group.map((item) => (
                  <Card
                    key={item.id}
                    id={`hw-card-${item.id}`}
                    size="small"
                    className={`hw-card hw-card-${item.status}${highlightId === item.id ? ' hw-card-highlight' : ''}`}
                    actions={renderActions(item)}
                  >
                    <div className="card-title">{item.title}</div>
                    {item.images?.length ? (
                      <div className="card-image">
                        <AntImage.PreviewGroup>
                          {item.images.map((img, index) => (
                            <AntImage
                              key={`${index}-${img.length}`}
                              src={img}
                              alt={`作业图片${index + 1}`}
                              width={64}
                              height={64}
                              style={{ borderRadius: 8, objectFit: 'cover' }}
                            />
                          ))}
                        </AntImage.PreviewGroup>
                      </div>
                    ) : null}
                    <div className="card-meta">
                      <Tag color={STATUS_TAG_COLOR[item.status]}>{STATUS_LABELS[item.status]}</Tag>
                      {/* 被家长打回重做：显示打回标记，提示需重做后再交给家长核对 */}
                      {item.redoCount ? (
                        <Tag
                          color="volcano"
                          className="followup-tag"
                          title={`被家长打回重做 ${item.redoCount} 次${item.status !== 'done' ? '，需重做完成后再交家长核对' : ''}`}
                        >
                          打回 {item.redoCount} 次
                        </Tag>
                      ) : null}
                      {item.completionType ? (
                        <Tag color={COMPLETION_TAG_COLOR[item.completionType]}>{COMPLETION_LABELS[item.completionType]}</Tag>
                      ) : null}
                      <CrossDayTag item={item} />
                      {item.feedbackAt ? (
                        <Tag className="feedback-tag" color="orange" title="查看 AI 评语" onClick={() => navigate(paths.homeworkDetail(item.id))}>
                          AI 评语
                        </Tag>
                      ) : null}
                      {item.estimatedMinutes ? <span>预计 {humanizeMinutes(item.estimatedMinutes)}</span> : null}
                      {/* 已完成显示总用时；打回待重做时显示打回前累计用时，提醒计时会在原基础上累加 */}
                      {item.actualMinutes ? (
                        <span>实际 {humanizeMinutes(item.actualMinutes)}</span>
                      ) : item.redoMinutes ? (
                        <span>累计 {humanizeMinutes(item.redoMinutes)}</span>
                      ) : null}
                      <RestTime pausedAt={item.pausedAt} pausedSeconds={item.pausedSeconds} />
                      {item.note ? <span className="card-note">{item.note}</span> : null}
                    </div>
                  </Card>
                )),
              }
            })}
          />
        )}
      </div>

      <footer className="board-foot">
        <span className="board-foot-pending">
          今日待完成 <strong>{items.length - done}</strong> 项
        </span>
        {pendingItems.length > 0 && (
          <Button
            size="small"
            color="purple"
            variant="solid"
            icon={<DoubleRightOutlined />}
            disabled={!currentBookId}
            onClick={() => setPostponeOpen(true)}
          >
            一键顺延未完成
          </Button>
        )}
        {dateKey !== todayKey() && (
          <Button size="small" onClick={onToday}>
            回到今天
          </Button>
        )}
        <Popconfirm
          title="清空当天作业"
          description={`确定清空「${currentBook?.name ?? '当前作业本'}」在 ${dateKey} 这天的作业记录吗？（其他日期不受影响）`}
          okText="清空"
          cancelText="取消"
          okButtonProps={{ danger: true }}
          onConfirm={onClear}
        >
          <Button size="small" danger>
            清空本子
          </Button>
        </Popconfirm>
      </footer>

      <PostponeModal
        open={postponeOpen}
        onClose={() => setPostponeOpen(false)}
        pendingItems={pendingItems}
        dateKey={dateKey}
        currentBookId={currentBookId}
      />

      <CompletionModal target={completionTarget} onClose={() => setCompletionTarget(null)} onAction={onAction} />
    </section>
  )
}
