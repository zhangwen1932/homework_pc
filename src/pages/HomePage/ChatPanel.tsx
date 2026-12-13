import { CloseOutlined, PictureOutlined, ReloadOutlined, SendOutlined, StopOutlined } from '@ant-design/icons'
import { Alert, Button, Image as AntImage, Input, Tag } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { compressImage } from '../../lib/image'
import type { ChatMessage, ToolTraceItem } from '../../types'

interface ChatPanelProps {
  messages: ChatMessage[]
  busy: boolean
  needsSetup: boolean
  examples: string[]
  onSend: (text: string, image?: string) => void
  /** 请求进行中时提供「停止」按钮，中止误发的请求 */
  onStop?: () => void
}

/** 把一次工具调用翻译成普通用户能看懂的一行操作记录 */
function ToolStep({ item }: { item: ToolTraceItem }) {
  return (
    <li className={`trace-step ${item.ok ? 'is-ok' : 'is-fail'}`}>
      <span className="trace-icon" aria-hidden>
        {item.ok ? '✓' : '!'}
      </span>
      <span className="trace-summary">{item.summary}</span>
    </li>
  )
}

function ToolTrace({ items, manual }: { items: ToolTraceItem[]; manual?: boolean }) {
  return (
    <div className="trace">
      <div className="trace-title">
        <span className="trace-dot" />
        {manual ? '看板操作已同步记录' : '小管家帮你做的事'}
      </div>
      <ul className="trace-steps">
        {items.map((item) => (
          <ToolStep key={item.id} item={item} />
        ))}
      </ul>
    </div>
  )
}

export default function ChatPanel({ messages, busy, needsSetup, examples, onSend, onStop }: ChatPanelProps) {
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
          <p className="panel-sub">像聊天一样说作业，小管家帮你记到右边的作业本</p>
        </div>
      </header>

      <div className="chat-list" ref={listRef}>
        {messages.map((message) => {
          const retryText = message.retryText
          return (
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
                {retryText !== undefined && (
                  <Button
                    size="small"
                    icon={<ReloadOutlined />}
                    className="retry-button"
                    disabled={busy}
                    onClick={() => onSend(retryText, message.retryImage)}
                  >
                    重试
                  </Button>
                )}
                {message.trace && message.trace.length > 0 && (
                  <ToolTrace items={message.trace} manual={message.mode === 'manual'} />
                )}
              </div>
            </div>
          )
        })}
        {busy && (
          <div className="bubble-row is-agent">
            <div className="bubble">
              <div className="bubble-text">
                <span className="typing">
                  <i />
                  <i />
                  <i />
                </span>
                小管家正在记录…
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
          {busy && onStop ? (
            <Button danger icon={<StopOutlined />} onClick={onStop} title="停止本次 AI 请求">
              停止
            </Button>
          ) : (
            <Button
              type="primary"
              icon={<SendOutlined />}
              iconPosition="end"
              onClick={submit}
              disabled={busy || (!draft.trim() && !pendingImage)}
            >
              发送
            </Button>
          )}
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
              请打开右上角「家长端」，在「模型配置」里填写 API Key 并保存，然后回到这里重新发送。
            </>
          }
        />
      )}
    </section>
  )
}
