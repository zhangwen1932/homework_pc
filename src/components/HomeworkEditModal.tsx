import { App as AntdApp, DatePicker, Form, Input, InputNumber, Modal, Select } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useEffect, useState } from 'react'
import { homeworkStore } from '../lib/store'
import { STATUS_LABELS } from '../lib/tools'
import type { HomeworkItem, HomeworkStatus } from '../types'

interface HomeworkEditModalProps {
  /** 当前编辑的作业；null 表示关闭弹窗 */
  item: HomeworkItem | null
  onClose: () => void
}

/** 状态 → 下拉选项 */
const STATUS_OPTIONS = (Object.keys(STATUS_LABELS) as HomeworkStatus[]).map((value) => ({
  value,
  label: STATUS_LABELS[value],
}))

/** 编辑弹窗表单值（date 用 Dayjs，提交时再格式化） */
interface HomeworkFormValues {
  subject: string
  title: string
  status: HomeworkStatus
  date: Dayjs
  estimatedMinutes?: number | null
  actualMinutes?: number | null
  note?: string
}

/** 编辑作业弹窗：全字段可编辑，保存走 PATCH 落库 */
export default function HomeworkEditModal({ item, onClose }: HomeworkEditModalProps) {
  const { message } = AntdApp.useApp()
  const [form] = Form.useForm<HomeworkFormValues>()
  const [saving, setSaving] = useState(false)

  /** 弹窗打开（item 变化）时用当前作业回填表单 */
  useEffect(() => {
    if (!item) return
    form.setFieldsValue({
      subject: item.subject,
      title: item.title,
      status: item.status,
      date: dayjs(item.date),
      estimatedMinutes: item.estimatedMinutes,
      actualMinutes: item.actualMinutes,
      note: item.note,
    })
  }, [item, form])

  /** 表单保存：PATCH 全部字段落库；改动日期时额外刷新原日期缓存 */
  const handleSave = async () => {
    if (!item) return
    let values: HomeworkFormValues
    try {
      values = await form.validateFields()
    } catch (validation) {
      // 表单校验错误（含 errorFields）由表单自己展示
      if (validation && typeof validation === 'object' && 'errorFields' in validation) return
      throw validation
    }
    setSaving(true)
    try {
      // estimated/actualMinutes 传 null 让后端清空该字段（undefined 会被 JSON 丢弃）
      const changes: Parameters<typeof homeworkStore.patch>[1] = {
        subject: values.subject.trim(),
        title: values.title.trim(),
        status: values.status,
        date: values.date.format('YYYY-MM-DD'),
        estimatedMinutes: values.estimatedMinutes ?? null,
        actualMinutes: values.actualMinutes ?? null,
        // 空字符串表示清空备注
        note: values.note?.trim() ?? '',
      }
      const prevDate = item.date
      await homeworkStore.patch(item.id, changes)
      if (changes.date !== prevDate) void homeworkStore.refreshDate(item.bookId ?? '', prevDate)
      message.success('已保存修改')
      onClose()
    } catch (error) {
      console.error(error)
      message.error('保存失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={!!item}
      title="编辑作业"
      okText="保存"
      cancelText="取消"
      confirmLoading={saving}
      onOk={() => void handleSave()}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form form={form} layout="vertical">
        <Form.Item name="subject" label="科目" rules={[{ required: true, message: '请输入科目' }]}>
          <Input placeholder="如：数学、语文" />
        </Form.Item>
        <Form.Item name="title" label="作业内容" rules={[{ required: true, message: '请输入作业内容' }]}>
          <Input placeholder="如：口算第 12 页" />
        </Form.Item>
        <Form.Item name="status" label="状态" rules={[{ required: true }]}>
          <Select options={STATUS_OPTIONS} />
        </Form.Item>
        <Form.Item name="date" label="日期" rules={[{ required: true, message: '请选择日期' }]}>
          <DatePicker style={{ width: '100%' }} allowClear={false} />
        </Form.Item>
        <Form.Item name="estimatedMinutes" label="预计用时（分钟）">
          <InputNumber min={1} max={600} style={{ width: '100%' }} placeholder="留空表示未设置" />
        </Form.Item>
        <Form.Item name="actualMinutes" label="实际用时（分钟）">
          <InputNumber min={1} max={600} style={{ width: '100%' }} placeholder="留空表示未设置" />
        </Form.Item>
        <Form.Item name="note" label="备注">
          <Input.TextArea rows={2} placeholder="可留空" maxLength={200} />
        </Form.Item>
      </Form>
    </Modal>
  )
}
