import { CloseOutlined, PictureOutlined, SendOutlined } from '@ant-design/icons'
import { Alert, Button, Collapse, Image as AntImage, Input, Tag } from 'antd'
import { useEffect, useRef, useState } from 'react'
import type { ChatMessage, ToolTraceItem } from '../types'

interface ChatPanelProps {
  messages: ChatMessage[]
  busy: boolean
  needsSetup: boolean
  examples: string[]
  onSend: (text: string, image?: string) => void
}

/** 上传图片前压缩：等比缩到最长边 1600px、JPEG 0.85，控制请求体大小并加快模型识别 */
async function compressImage(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('图片解析失败，请换一张试试'))
    el.src = dataUrl
  })
  const maxSide = 1600
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
  const width = Math.max(1, Math.round(img.naturalWidth * scale))
  const height = Math.max(1, Math.round(img.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return dataUrl
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(img, 0, 0, width, height)
  return canvas.toDataURL('image/jpeg', 0.85)
}

const MODE_LABELS: Record<string, string> = {
  llm: '真实模型',
  none: '未配置',
  manual: '手动操作',
}

function ToolTrace({ items, manual }: { items: ToolTraceItem[]; manual?: boolean }) {
  return (
    <div className="trace">
      <div className="trace-title">
        <span className="trace-dot" />
        {manual ? `手动操作触发了 ${items.length} 次工具` : `Agent 调用了 ${items.length} 次工具`}
      </div>
      <Collapse
        size="small"
        ghost
        items={items.map((item) => ({
          key: item.id,
          label: (
            <span className="trace-label">
              <Tag color={item.ok ? 'geekblue' : 'red'} style={{ marginInlineEnd: 8 }}>
                {item.name}
              </Tag>
              <span className="trace-summary">{item.summary}</span>
            </span>
          ),
          children: (
            <>
              <pre>{JSON.stringify(item.args, null, 2)}</pre>
              {item.data !== undefined && <pre>{JSON.stringify(item.data, null, 2)}</pre>}
            </>
          ),
        }))}
      />
    </div>
  )
}

export default function ChatPanel({ messages, busy, needsSetup, examples, onSend }: ChatPanelProps) {
  const [draft, setDraft] = useState('')
  const [pendingImage, setPendingImage] = useState<string>()
  const listRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [messages, busy])

  const pickImage = async (file: File | undefined) => {
    if (!file) return
    if (!file.type.startsWith('image/')) return
    try {
      setPendingImage(await compressImage(file))
    } catch (error) {
      console.error(error)
    }
  }

  const submit = () => {
    const text = draft.trim()
    if ((!text && !pendingImage) || busy) return
    // 有图没字时用默认指令，让模型直接识别并记录图片里的作业
    onSend(text || '请识别图片中各科作业的内容并记录', pendingImage)
    setDraft('')
    setPendingImage(undefined)
  }

  return (
    <section className="panel chat-panel">
      <header className="panel-head">
        <div>
          <h2>和作业小管家说</h2>
          <p className="panel-sub">一句话描述作业情况，Agent 会自动调用工具记录</p>
        </div>
      </header>

      <div className="chat-list" ref={listRef}>
        {messages.map((message) => (
          <div key={message.id} className={`bubble-row ${message.role === 'user' ? 'is-user' : 'is-agent'}`}>
            <div className={`bubble ${message.tone === 'error' ? 'is-error' : ''}`}>
              {message.image && (
                <AntImage
                  className="bubble-image"
                  classNames={{ root: 'bubble-image-wrapper' }}
                  src={message.image}
                  alt="作业图片"
                />
              )}
              <div className="bubble-text">{message.content}</div>
              {message.trace && message.trace.length > 0 && (
                <ToolTrace items={message.trace} manual={message.mode === 'manual'} />
              )}
              {message.role === 'assistant' && message.mode && (
                <div className="bubble-meta">由 {MODE_LABELS[message.mode]} 处理</div>
              )}
            </div>
          </div>
        ))}
        {busy && (
          <div className="bubble-row is-agent">
            <div className="bubble">
              <div className="bubble-text">
                <span className="typing">
                  <i />
                  <i />
                  <i />
                </span>
                正在思考并调用工具…
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="examples">
        {examples.map((example) => (
          <Tag
            key={example}
            style={{ cursor: busy ? 'not-allowed' : 'pointer', padding: '4px 10px' }}
            onClick={() => !busy && onSend(example)}
          >
            {example}
          </Tag>
        ))}
      </div>

      <div className="composer">
        {pendingImage && (
          <div className="image-preview">
            <AntImage src={pendingImage} alt="待发送图片" />
            <Button
              size="small"
              shape="circle"
              className="image-preview-remove"
              icon={<CloseOutlined />}
              onClick={() => setPendingImage(undefined)}
            />
          </div>
        )}
        <Input.TextArea
          value={draft}
          rows={2}
          placeholder="例如：数学口算题卡写完了，用了 25 分钟；也可以拍下作业黑板上传"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              submit()
            }
          }}
        />
        <div className="composer-actions">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => {
              void pickImage(event.target.files?.[0])
              event.target.value = ''
            }}
          />
          <Button
            icon={<PictureOutlined />}
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            title="上传作业图片，AI 自动识别各科作业"
          >
            传图
          </Button>
          <Button
            type="primary"
            icon={<SendOutlined />}
            iconPosition="end"
            onClick={submit}
            disabled={busy || (!draft.trim() && !pendingImage)}
          >
            发送
          </Button>
        </div>
      </div>

      {needsSetup && (
        <Alert
          type="warning"
          showIcon
          className="setup-alert"
          message="当前未配置模型 API Key，AI 对话暂不可用"
          description={
            <>
              请打开右上角「管理后台」，在「模型配置」里填写 API Key 并保存，然后回到这里重新发送。
            </>
          }
        />
      )}
    </section>
  )
}
