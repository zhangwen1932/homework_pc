import { Button, Modal } from 'antd'
import type { HomeworkItem } from '../../types'

interface CompletionModalProps {
  /** 待选择完成方式的作业，null 时不弹 */
  target: HomeworkItem | null
  onClose: () => void
  /** 复用看板的动作分发（update_homework），保持与点过开始的完成一致的数据链路 */
  onAction: (name: string, args: Record<string, unknown>) => void
}

/** 直接点「完成」且没点过开始时弹出：选择学校完成 / 家里未计时完成（点过开始的完成自动记为家里计时） */
export default function CompletionModal({ target, onClose, onAction }: CompletionModalProps) {
  return (
    <Modal
      title={target ? `《${target.title}》是在哪里完成的？` : ''}
      open={target !== null}
      footer={null}
      onCancel={onClose}
    >
      <p style={{ marginBottom: 16 }}>这份作业没有点过「开始」计时，请选择它的完成方式：</p>
      <div style={{ display: 'flex', gap: 12 }}>
        <Button
          block
          size="large"
          onClick={() => {
            if (target) {
              onAction('update_homework', { id: target.id, status: 'done', completion_type: 'school' })
            }
            onClose()
          }}
        >
          学校直接完成了
        </Button>
        <Button
          block
          size="large"
          onClick={() => {
            if (target) {
              onAction('update_homework', { id: target.id, status: 'done', completion_type: 'untimed_home' })
            }
            onClose()
          }}
        >
          在家里做完，但没计时
        </Button>
      </div>
    </Modal>
  )
}
