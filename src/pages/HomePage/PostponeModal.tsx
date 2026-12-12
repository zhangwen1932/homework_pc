import { DatePicker, Modal, message } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useEffect, useState } from 'react'
import { homeworkStore } from '../../lib/store'
import type { HomeworkItem } from '../../types'

interface PostponeModalProps {
  open: boolean
  onClose: () => void
  /** 当天未完成的作业（顺延对象） */
  pendingItems: HomeworkItem[]
  /** 当前查看的日期（顺延目标默认为它的下一天） */
  dateKey: string
  /** 当前选中的作业本 id，未选中时禁止顺延 */
  currentBookId?: string
}

/** 一键顺延弹窗：把当天未完成的作业都挂到目标日期（周五布置周末作业、周六日接着做的场景） */
export default function PostponeModal({ open, onClose, pendingItems, dateKey, currentBookId }: PostponeModalProps) {
  const [target, setTarget] = useState<Dayjs | null>(null)
  const [submitting, setSubmitting] = useState(false)

  /** 每次打开时把目标日期重置为当前日期的下一天 */
  useEffect(() => {
    if (open) setTarget(dayjs(dateKey).add(1, 'day'))
  }, [open, dateKey])

  /** 确认顺延：把目标日期并进每条未完成作业的跨天日期，作业会同时出现在这些天里 */
  const handleOk = async () => {
    const targetDate = target?.format('YYYY-MM-DD')
    if (!targetDate || !currentBookId) return
    setSubmitting(true)
    try {
      for (const item of pendingItems) {
        const dates = [...new Set([...(item.dates ?? []), targetDate])].filter((d) => d !== item.date).sort()
        await homeworkStore.patch(item.id, { dates })
      }
      message.success(`已把 ${pendingItems.length} 项未完成作业顺延到 ${targetDate}`)
      onClose()
    } catch (error) {
      message.error(`顺延失败：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      title="顺延未完成作业"
      open={open}
      okText="顺延"
      cancelText="取消"
      confirmLoading={submitting}
      onOk={() => void handleOk()}
      onCancel={onClose}
    >
      <p style={{ marginBottom: 12 }}>
        把当天 <strong>{pendingItems.length}</strong> 项未完成的作业加到目标日期，这些作业会同时出现在两天里，哪天做完都算完成。
      </p>
      <DatePicker
        style={{ width: '100%' }}
        value={target}
        allowClear={false}
        disabledDate={(current) => current.format('YYYY-MM-DD') === dateKey}
        onChange={setTarget}
      />
    </Modal>
  )
}
