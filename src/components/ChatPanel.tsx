import { SendOutlined } from '@ant-design/icons'
import { Alert, Button, Collapse, Input, Tag } from 'antd'
import { useEffect, useRef, useState } from 'react'
import type { ChatMessage, ToolTraceItem } from '../types'

interface ChatPanelProps {
  messages: ChatMessage[]
  busy: boolean
  needsSetup: boolean
  examples: string[]
  onSend: (text: string) => void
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
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [messages, busy])

  const submit = () => {
    const text = draft.trim()
    if (!text || busy) return
    setDraft('')
    onSend(text)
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
        <Input.TextArea
          value={draft}
          rows={2}
          placeholder="例如：数学口算题卡写完了，用了 25 分钟；明天有英语单词听写"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              submit()
            }
          }}
        />
        <Button type="primary" icon={<SendOutlined />} iconPosition="end" onClick={submit} disabled={busy || !draft.trim()}>
          发送
        </Button>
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
