import {
  ArrowLeftOutlined,
  CloseOutlined,
  DownloadOutlined,
  EditOutlined,
  FilePdfOutlined,
  PlusOutlined,
  PrinterOutlined,
} from '@ant-design/icons'
import {
  App as AntdApp,
  Button,
  DatePicker,
  Descriptions,
  Empty,
  Form,
  Image as AntImage,
  Input,
  InputNumber,
  Modal,
  Select,
  Spin,
  Tag,
  Upload,
} from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useEffect, useRef, useState } from 'react'
import { humanizeMinutes } from '../../lib/date'
import { compressImage } from '../../lib/image'
import { navigate, paths } from '../../lib/router'
import { homeworkStore } from '../../lib/store'
import { STATUS_LABELS, STATUS_TAG_COLOR } from '../../lib/tools'
import { homeworkDates, type HomeworkItem, type HomeworkStatus } from '../../types'
import AiReviewPanel from './AiReviewPanel'

interface HomeworkDetailPageProps {
  /** 路由参数：作业 id（#/homework/:id） */
  id: string
}

/** 状态流转白名单（与后端 homework-service LEGAL_TRANSITIONS 对齐）：done 之外只能流向合法目标态 */
const LEGAL_TRANSITIONS: Record<HomeworkStatus, HomeworkStatus[]> = {
  todo: ['doing', 'done'],
  doing: ['paused', 'done'],
  paused: ['doing', 'done'],
  done: [], // done → todo 仅经家长打回（verifyAction=redo）
}

/** 编辑弹窗状态下拉：当前状态 + 合法目标态（白名单外后端 409，不让用户选到必炸项） */
const statusOptionsFor = (status: HomeworkStatus) =>
  [status, ...LEGAL_TRANSITIONS[status]].map((value) => ({ value, label: STATUS_LABELS[value] }))

/** 单条作业最多上传 9 张图片 */
const MAX_IMAGES = 9

/** 编辑表单值（date 用 Dayjs，提交时再格式化） */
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

/** Form 受控的多图上传器（编辑弹窗内用）：value 为压缩后的 dataURL 数组，onChange(undefined) 表示全部移除 */
function ImagesUpload({ value, onChange }: { value?: string[]; onChange?: (value?: string[]) => void }) {
  const { message } = AntdApp.useApp()
  const [uploading, setUploading] = useState(false)
  /** value 的镜像：多张并发压缩时避免用旧的闭包列表互相覆盖丢图 */
  const listRef = useRef(value)
  useEffect(() => {
    listRef.current = value
  }, [value])

  const images = value ?? []

  const addImage = async (file: File) => {
    setUploading(true)
    try {
      const dataUrl = await compressImage(file)
      const next = [...(listRef.current ?? []), dataUrl].slice(0, MAX_IMAGES)
      listRef.current = next
      onChange?.(next)
    } catch (error) {
      console.error(error)
      message.error('图片读取失败，请换一张试试')
    } finally {
      setUploading(false)
    }
  }

  return (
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
    </div>
  )
}

/** 只读媒体栏：图片预览 + 浏览器端竖向拼接生成 PDF（按需动态加载 jsPDF）+ iframe 预览 + 打印/下载 */
function MediaPanel({ images }: { images: string[] }) {
  const { message } = AntdApp.useApp()
  const [exporting, setExporting] = useState(false)
  /** 已生成的 PDF 预览地址（blob:），生成后嵌在页面里，点下载按钮才落盘 */
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)
  const [pdfName, setPdfName] = useState('作业图片.pdf')
  /** PDF 预览 iframe：打印时直接复用它唤起浏览器打印 */
  const previewRef = useRef<HTMLIFrameElement | null>(null)
  /** PDF 预览地址变化或组件卸载时释放旧的 blob，避免内存泄漏 */
  useEffect(
    () => () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl)
    },
    [pdfUrl],
  )

  /** 唤起浏览器打印预览中的 PDF（blob 与页面同源，iframe 可直接 print） */
  const printPdf = () => {
    const frame = previewRef.current
    frame?.contentWindow?.focus()
    frame?.contentWindow?.print()
  }

  const exportPdf = async () => {
    setExporting(true)
    try {
      const { imagesToPdf } = await import('../../lib/pdf')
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
    <div className="detail-media">
      <AntImage.PreviewGroup>
        <div className="detail-images">
          {images.map((img, index) => (
            <AntImage
              key={`${index}-${img.length}`}
              src={img}
              alt={`作业图片${index + 1}`}
              width={116}
              height={116}
              style={{ borderRadius: 10, objectFit: 'cover' }}
            />
          ))}
        </div>
      </AntImage.PreviewGroup>
      <div className="detail-media-actions">
        <Button icon={<FilePdfOutlined />} loading={exporting} onClick={() => void exportPdf()}>
          生成 PDF
        </Button>
      </div>
      {pdfUrl && (
        <div className="edit-pdf-preview">
          <iframe ref={previewRef} src={pdfUrl} title="作业图片 PDF 预览" />
          <div className="edit-pdf-actions">
            <Button icon={<PrinterOutlined />} onClick={printPdf}>
              打印
            </Button>
            <a href={pdfUrl} download={pdfName}>
              <Button type="primary" icon={<DownloadOutlined />}>
                下载 PDF
              </Button>
            </a>
          </div>
        </div>
      )}
    </div>
  )
}

/** 编辑弹窗：原详情页表单整体移到这里，保存走 PATCH 落库 */
function EditModal({
  item,
  open,
  onClose,
  onSaved,
}: {
  item: HomeworkItem
  open: boolean
  onClose: () => void
  onSaved: (fresh: HomeworkItem) => void
}) {
  const { message } = AntdApp.useApp()
  const [form] = Form.useForm<HomeworkFormValues>()
  const [saving, setSaving] = useState(false)
  /** 计时进行中（含休息暂停）：用时由服务端计算，客户端不可读写 actualMinutes */
  const timingInProgress = Boolean(item.startedAt) && item.status !== 'done'

  /** 每次打开时用最新数据回填表单 */
  useEffect(() => {
    if (!open) return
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
  }, [open, item, form])

  /** 表单保存：PATCH 全部字段落库；改动日期时额外刷新原日期缓存 */
  const handleOk = async () => {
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
        // 计时进行中不发 actualMinutes 键：null 也算客户端覆盖，后端守卫一律 409；收尾用时由服务端写入
        ...(timingInProgress ? {} : { actualMinutes: values.actualMinutes ?? null }),
        // 空字符串表示清空备注
        note: values.note?.trim() ?? '',
        // undefined → null 表示清空全部图片
        images: values.images ?? null,
      }
      const prevDate = item.date
      await homeworkStore.patch(item.id, changes)
      if (changes.date !== prevDate) void homeworkStore.refreshDate(item.bookId ?? '', prevDate)
      message.success('已保存修改')
      onSaved(homeworkStore.getById(item.id) ?? item)
    } catch (error) {
      console.error(error)
      message.error('保存失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title="编辑作业"
      open={open}
      onOk={() => void handleOk()}
      confirmLoading={saving}
      onCancel={onClose}
      okText="保存"
      cancelText="取消"
      width={560}
      maskClosable={false}
    >
      <Form form={form} layout="vertical">
        <Form.Item name="subject" label="科目" rules={[{ required: true, message: '请输入科目' }]}>
          <Input placeholder="如：数学、语文" />
        </Form.Item>
        <Form.Item name="title" label="作业内容" rules={[{ required: true, message: '请输入作业内容' }]}>
          <Input placeholder="如：口算第 12 页" />
        </Form.Item>
        <Form.Item name="status" label="状态" rules={[{ required: true }]}>
          <Select options={statusOptionsFor(item.status)} />
        </Form.Item>
        <Form.Item name="date" label="日期" rules={[{ required: true, message: '请选择日期' }]}>
          <DatePicker style={{ width: '100%' }} allowClear={false} />
        </Form.Item>
        <Form.Item name="estimatedMinutes" label="预计用时（分钟）">
          <InputNumber min={1} max={600} style={{ width: '100%' }} placeholder="留空表示未设置" />
        </Form.Item>
        <Form.Item
          name="actualMinutes"
          label="实际用时（分钟）"
          {...(timingInProgress ? { extra: '计时进行中，用时由服务端计算，完成后自动回填' } : {})}
        >
          <InputNumber min={1} max={600} style={{ width: '100%' }} placeholder="留空表示未设置" disabled={timingInProgress} />
        </Form.Item>
        <Form.Item name="note" label="备注">
          <Input.TextArea rows={2} placeholder="可留空" maxLength={200} />
        </Form.Item>
        <Form.Item name="images" extra={`最多 ${MAX_IMAGES} 张，拍下作业内容，保存后可在详情页生成 PDF`}>
          <ImagesUpload />
        </Form.Item>
      </Form>
    </Modal>
  )
}

/**
 * 作业详情页（#/homework/:id）：只读两列展示——左栏 antd Descriptions 基本信息，
 * 右栏图片 + PDF 生成/预览/打印/下载（无图片时右栏不展示）；编辑收进「编辑」弹窗。
 * 支持直达：刷新/分享链接时若缓存里没有该作业，会从后端按 id 拉取。
 */
export default function HomeworkDetailPage({ id }: HomeworkDetailPageProps) {
  const [editing, setEditing] = useState(false)
  /** undefined = 加载中（缓存未命中，等后端返回）；null = 不存在；其余为作业数据 */
  const [item, setItem] = useState<HomeworkItem | null | undefined>(() => homeworkStore.getById(id))

  /** 缓存未命中时从后端按 id 拉取（详情页直达/刷新场景） */
  useEffect(() => {
    if (item !== undefined) return
    let cancelled = false
    homeworkStore
      .refreshById(id)
      .then((fresh) => {
        if (!cancelled) setItem(fresh)
      })
      .catch((error) => {
        console.error('加载作业详情失败', error)
        if (!cancelled) setItem(null)
      })
    return () => {
      cancelled = true
    }
  }, [id, item])

  /** 编辑保存成功后刷新详情数据 */
  const handleSaved = (fresh: HomeworkItem) => {
    setItem(fresh)
    setEditing(false)
  }

  /** 加载中 */
  if (item === undefined) {
    return (
      <div className="detail-page detail-page-center">
        <Spin tip="加载作业详情…" />
      </div>
    )
  }

  /** 作业不存在（已被删除或 id 无效） */
  if (item === null) {
    return (
      <div className="detail-page detail-page-center">
        <Empty description="没有找到这条作业，可能已被删除">
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(paths.home)}>
            返回首页
          </Button>
        </Empty>
      </div>
    )
  }

  const images = item.images ?? []

  return (
    <div className="detail-page">
      <header className="detail-head">
        <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate(paths.home)}>
          返回
        </Button>
        <div className="detail-title-wrap">
          <div className="detail-title">
            <span className="detail-title-text">{item.title}</span>
            <Tag style={{ marginInlineEnd: 0 }}>{item.subject}</Tag>
            <Tag color={STATUS_TAG_COLOR[item.status]} style={{ marginInlineEnd: 0 }}>
              {STATUS_LABELS[item.status]}
            </Tag>
          </div>
          <div className="detail-sub">
            {homeworkDates(item).join(' ~ ')}
            {item.estimatedMinutes ? ` · 预计 ${humanizeMinutes(item.estimatedMinutes)}` : ''}
            {item.actualMinutes ? ` · 实际 ${humanizeMinutes(item.actualMinutes)}` : ''}
          </div>
        </div>
        <Button icon={<EditOutlined />} onClick={() => setEditing(true)}>
          编辑
        </Button>
      </header>
      <div className="detail-body">
        <div className="detail-columns">
          <section className="detail-col">
            <h3 className="detail-col-title">基本信息</h3>
            <Descriptions
              bordered
              column={1}
              size="middle"
              items={[
                { key: 'subject', label: '科目', children: <Tag>{item.subject}</Tag> },
                { key: 'title', label: '作业内容', children: item.title },
                {
                  key: 'status',
                  label: '状态',
                  children: (
                    <Tag color={STATUS_TAG_COLOR[item.status]}>{STATUS_LABELS[item.status]}</Tag>
                  ),
                },
                {
                  key: 'date',
                  label: '日期',
                  children:
                    item.dates?.length
                      ? `${item.date}（布置日），安排在 ${homeworkDates(item).join('、')} 完成`
                      : item.date,
                },
                {
                  key: 'estimatedMinutes',
                  label: '预计用时',
                  children: item.estimatedMinutes ? humanizeMinutes(item.estimatedMinutes) : '—',
                },
                {
                  key: 'actualMinutes',
                  label: '实际用时',
                  children: item.actualMinutes ? humanizeMinutes(item.actualMinutes) : '—',
                },
                {
                  key: 'startedAt',
                  label: '开始时间',
                  children: item.startedAt ? dayjs(item.startedAt).format('YYYY-MM-DD HH:mm') : '—',
                },
                {
                  key: 'completedAt',
                  label: '完成时间',
                  children: item.completedAt ? dayjs(item.completedAt).format('YYYY-MM-DD HH:mm') : '—',
                },
                { key: 'note', label: '备注', children: item.note || '—' },
              ]}
            />
          </section>
          <section className="detail-col detail-media-col">
            <h3 className="detail-col-title">
              作业图片
              {images.length > 0 && (
                <span className="detail-col-title-extra">共 {images.length} 张，点击可放大</span>
              )}
            </h3>
            {images.length > 0 ? (
              /* key 绑定图片指纹：编辑后图片变化时重挂载，旧 PDF 预览自动随卸载释放 */
              <MediaPanel key={`${images.length}-${images[0]?.length ?? 0}`} images={images} />
            ) : (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无数据" />
            )}
          </section>
        </div>
        <section className="detail-col detail-review">
          <h3 className="detail-col-title">AI 点评</h3>
          <p className="detail-review-tip">
            拍下这份作业的完成情况上传，AI 会识别内容并把评语和优化空间保存到这条作业上。
          </p>
          <AiReviewPanel item={item} onUpdated={setItem} />
        </section>
      </div>
      <EditModal item={item} open={editing} onClose={() => setEditing(false)} onSaved={handleSaved} />
    </div>
  )
}
