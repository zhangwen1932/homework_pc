import { CloseOutlined, DownloadOutlined, FilePdfOutlined, PlusOutlined } from '@ant-design/icons'
import { App as AntdApp, Button, DatePicker, Form, Image as AntImage, Input, InputNumber, Modal, Select, Upload } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useEffect, useRef, useState } from 'react'
import { compressImage } from '../lib/image'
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

/** 单条作业最多上传 9 张图片 */
const MAX_IMAGES = 9

/** 编辑弹窗表单值（date 用 Dayjs，提交时再格式化） */
interface HomeworkFormValues {
  subject: string
  title: string
  status: HomeworkStatus
  date: Dayjs
  estimatedMinutes?: number | null
  actualMinutes?: number | null
  note?: string
  /** 作业图片 dataURL 列表，undefined 表示未设置 */
  images?: string[]
}

/** Form 受控的多图上传器：value 为压缩后的 dataURL 数组，onChange(undefined) 表示全部移除 */
function ImagesUpload({ value, onChange }: { value?: string[]; onChange?: (value?: string[]) => void }) {
  const { message } = AntdApp.useApp()
  const [uploading, setUploading] = useState(false)
  const [exporting, setExporting] = useState(false)
  /** 已生成的 PDF 预览地址（blob:），生成后嵌在页面里，点下载按钮才落盘 */
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)
  const [pdfName, setPdfName] = useState('作业图片.pdf')
  /** value 的镜像：多张并发压缩时避免用旧的闭包列表互相覆盖丢图 */
  const listRef = useRef(value)
  useEffect(() => {
    listRef.current = value
  }, [value])
  /** PDF 预览地址变化或组件卸载时释放旧的 blob，避免内存泄漏 */
  useEffect(
    () => () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl)
    },
    [pdfUrl],
  )

  const images = value ?? []

  /** 图片增删后旧 PDF 已过期，清掉预览 */
  const clearPdf = () => {
    setPdfUrl(null)
  }

  const addImage = async (file: File) => {
    setUploading(true)
    try {
      const dataUrl = await compressImage(file)
      const next = [...(listRef.current ?? []), dataUrl].slice(0, MAX_IMAGES)
      listRef.current = next
      onChange?.(next)
      clearPdf()
    } catch (error) {
      console.error(error)
      message.error('图片读取失败，请换一张试试')
    } finally {
      setUploading(false)
    }
  }

  /** 把已上传的图片在浏览器端拼接成一个 PDF（jsPDF 按需动态加载），生成后嵌在页面里预览 */
  const exportPdf = async () => {
    if (!images.length) return
    setExporting(true)
    try {
      const { imagesToPdf } = await import('../lib/pdf')
      const blob = await imagesToPdf(images)
      setPdfUrl(URL.createObjectURL(blob))
      setPdfName(`作业图片_${dayjs().format('YYYYMMDD')}.pdf`)
      message.success('PDF 已生成，可在线预览')
    } catch (error) {
      console.error(error)
      message.error('PDF 生成失败，请重试')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div>
      <div className="edit-images">
        {images.map((img, index) => (
        <div key={`${index}-${img.length}`} className="edit-image-item">
          <AntImage
            src={img}
            alt={`作业图片${index + 1}`}
            width={72}
            height={72}
            style={{ borderRadius: 8, objectFit: 'cover' }}
          />
          <Button
            className="edit-image-remove"
            type="primary"
            danger
            shape="circle"
            size="small"
            icon={<CloseOutlined />}
            title="移除这张图片"
            onClick={() => {
              const next = images.filter((_, i) => i !== index)
              listRef.current = next
              onChange?.(next.length ? next : undefined)
              clearPdf()
            }}
          />
        </div>
      ))}
      {images.length < MAX_IMAGES && (
        <Upload
          accept="image/*"
          multiple
          showUploadList={false}
          beforeUpload={(file) => {
            void addImage(file)
            return false
          }}
        >
          <Button icon={<PlusOutlined />} loading={uploading}>
            上传图片
          </Button>
        </Upload>
      )}
      {images.length > 0 && (
        <Button icon={<FilePdfOutlined />} loading={exporting} onClick={() => void exportPdf()}>
          生成 PDF
        </Button>
      )}
      </div>
      {pdfUrl && (
        <div className="edit-pdf-preview">
          <iframe src={pdfUrl} title="作业图片 PDF 预览" />
          <a href={pdfUrl} download={pdfName}>
            <Button type="primary" icon={<DownloadOutlined />}>
              下载 PDF
            </Button>
          </a>
        </div>
      )}
    </div>
  )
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
      images: item.images,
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
        // undefined → null 表示清空全部图片
        images: values.images ?? null,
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
        <Form.Item name="images" label="作业图片" extra={`最多 ${MAX_IMAGES} 张，拍下作业内容，保存后点击图片可放大查看`}>
          <ImagesUpload />
        </Form.Item>
      </Form>
    </Modal>
  )
}
