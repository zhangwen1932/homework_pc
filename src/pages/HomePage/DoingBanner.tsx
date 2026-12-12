import { useEffect, useState } from 'react'
import { useBooks } from '../../lib/store'
import { subjectTextColor } from '../../lib/tools'
import type { HomeworkItem } from '../../types'

function formatElapsed(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = totalSeconds % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

/** 进行中作业的实时计时器：工作中显示已作业时长（扣除历史暂停），休息中实时统计本次休息时长，每秒刷新 */
function ElapsedTimer({
  startedAt,
  baseMinutes,
  pausedAt,
  pausedSeconds,
}: {
  startedAt: number
  baseMinutes?: number
  pausedAt?: number
  pausedSeconds?: number
}) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  if (pausedAt !== undefined) {
    // 休息中：从暂停起点开始实时走秒，统计本次休息时长
    const rest = Math.max(0, Math.floor((now - pausedAt) / 1000))
    return <span className="doing-timer doing-rest-timer">{formatElapsed(rest)}</span>
  }
  const seconds = Math.max(0, (baseMinutes ?? 0) * 60 + Math.floor((now - startedAt) / 1000) - (pausedSeconds ?? 0))
  return <span className="doing-timer">{formatElapsed(seconds)}</span>
}

interface DoingBannerProps {
  /** 全孩子范围内唯一进行中/休息中的作业 */
  item: HomeworkItem
  /** 当前选中的作业本 id（不同本子的作业会在横幅上标注本子名） */
  currentBookId?: string
  /** 当前查看的日期（其他日期开始的作业会标注日期） */
  dateKey: string
  /** 点击横幅：定位并高亮对应卡片 */
  onFocus: () => void
}

/** 顶部「正在进行」横幅：展示当前进行中/休息中的作业，点击可定位到对应卡片 */
export default function DoingBanner({ item, currentBookId, dateKey, onFocus }: DoingBannerProps) {
  const books = useBooks()
  return (
    <div
      className={`doing-banner${item.status === 'paused' ? ' is-paused' : ''}`}
      title="点击定位到这条作业"
      onClick={onFocus}
    >
      <span className="doing-banner-label">{item.status === 'paused' ? '休息中' : '正在进行'}</span>
      <div className="doing-banner-info">
        <span className="doing-banner-subject" style={{ color: subjectTextColor(item.subject) }}>
          {item.subject}
        </span>
        <span className="doing-banner-title" title={item.title}>
          {item.title}
        </span>
        {item.bookId !== currentBookId && (
          <span className="doing-banner-date">{books.find((book) => book.id === item.bookId)?.name}</span>
        )}
        {item.date !== dateKey && <span className="doing-banner-date">{item.date} 开始</span>}
      </div>
      <span className="doing-banner-timer">
        {item.status === 'paused' ? '本次休息' : '已用时'}{' '}
        <ElapsedTimer
          startedAt={item.startedAt ?? item.updatedAt}
          baseMinutes={item.actualMinutes ?? item.redoMinutes}
          pausedAt={item.pausedAt}
          pausedSeconds={item.pausedSeconds}
        />
      </span>
    </div>
  )
}
