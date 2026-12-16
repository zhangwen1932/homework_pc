import { Button, Tag } from 'antd'
import { useCallback, useEffect, useRef, useState } from 'react'
import ChatPanel from './ChatPanel'
import HomeworkBoard from './HomeworkBoard'
import { runAgent } from '../../lib/agent'
import { shiftDateKey, todayKey } from '../../lib/date'
import { getLlmStatus } from '../../lib/llm'
import { bookStore, homeworkStore, uid, useBooks, useCurrentBookId, useHomework } from '../../lib/store'
import { executeTool } from '../../lib/tools'
import type { AgentMode, ChatMessage } from '../../types'

const EXAMPLES = [
  '数学口算题卡写完了，用了 25 分钟',
  '明天有英语单词听写，预计 15 分钟',
  '语文还有一篇作文',
  '今天作业完成得怎么样？',
]

/** 首页：左边 AI 聊天面板 + 右边作业看板 */
export default function HomePage() {
  const [dateKey, setDateKey] = useState(todayKey)
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: uid('msg'),
      role: 'assistant',
      content:
        '你好，我是作业小管家 👋\n用一句话告诉我孩子的作业情况，比如「数学口算写完了，用了 25 分钟」，我就帮你记到右边选中的作业本上；也可以拍下作业照片，我来识别记录。',
    },
  ])
  const [busy, setBusy] = useState(false)
  /** 当前进行中请求的 AbortController，用于「停止」按钮中止误发的请求 */
  const abortRef = useRef<AbortController | null>(null)
  const [mode, setMode] = useState<AgentMode>('none')
  const [modeNote, setModeNote] = useState('检测模型中…')
  const books = useBooks()
  const bookId = useCurrentBookId()
  const bookName = books.find((book) => book.id === bookId)?.name
  const items = useHomework(bookId, dateKey)

  useEffect(() => {
    void getLlmStatus().then((status) => {
      console.log('status', status)
      setMode(status.configured ? 'llm' : 'none')
      setModeNote(status.configured ? `真实模型 · ${status.model}` : '未配置 API Key')
    })
  }, [])

  /** 拉取作业本列表（按孩子划分），并确保当前选中的本子有效 */
  useEffect(() => {
    bookStore.refresh().catch((error) => {
      console.error('加载作业本失败', error)
    })
  }, [])

  /** 看板数据从后端拉取，切换日期或本子时重新加载 */
  useEffect(() => {
    if (!bookId) return
    homeworkStore.refreshDate(bookId, dateKey).catch((error) => {
      console.error('加载作业数据失败', error)
    })
  }, [bookId, dateKey])

  /** 拉取当前本子哪些日期有数据，供日历圈注回显 */
  useEffect(() => {
    if (!bookId) return
    homeworkStore.refreshDateCounts(bookId).catch((error) => {
      console.error('加载日期数据失败', error)
    })
  }, [bookId])

  const handleSend = useCallback(
    async (text: string, image?: string) => {
      setMessages((prev) => [...prev, { id: uid('msg'), role: 'user', content: text, image }])
      setBusy(true)
      const controller = new AbortController()
      abortRef.current = controller
      try {
        const result = await runAgent(text, { date: dateKey, bookId, bookName }, image, controller.signal)
        console.log('result', result)
        setMessages((prev) => [
          ...prev,
          {
            id: uid('msg'),
            role: 'assistant',
            content: result.reply,
            trace: result.trace,
            mode: result.mode,
            tone: result.tone === 'error' ? 'error' : undefined,
            retryText: result.tone === 'error' ? text : undefined,
            retryImage: result.tone === 'error' ? image : undefined,
          },
        ])
      } catch (error) {
        if (controller.signal.aborted) {
          // 用户主动停止：不算失败，保留重试入口方便误点后一键重发
          setMessages((prev) => [
            ...prev,
            {
              id: uid('msg'),
              role: 'assistant',
              content: '已停止本次请求。',
              tone: 'normal',
              retryText: text,
              retryImage: image,
            },
          ])
        } else {
          setMessages((prev) => [
            ...prev,
            {
              id: uid('msg'),
              role: 'assistant',
              content: `出错了：${error instanceof Error ? error.message : String(error)}`,
              tone: 'error',
              retryText: text,
              retryImage: image,
            },
          ])
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null
        setBusy(false)
      }
    },
    [dateKey, bookId, bookName],
  )

  /** 中止当前进行中的 AI 请求（误传图片/发错内容时不必干等结果） */
  const handleStop = useCallback(() => {
    abortRef.current?.abort()
  }, [])

  /** 看板上的手动按钮复用同一套工具，保证两边的行为一致 */
  const handleAction = useCallback(
    async (name: string, args: Record<string, unknown>) => {
      try {
        const trace = await executeTool(name, args, { date: dateKey, bookId, bookName })
        setMessages((prev) => [
          ...prev,
          { id: uid('msg'), role: 'assistant', content: trace.summary, trace: [trace], mode: 'manual' },
        ])
      } catch (error) {
        setMessages((prev) => [
          ...prev,
          {
            id: uid('msg'),
            role: 'assistant',
            content: `操作失败：${error instanceof Error ? error.message : String(error)}`,
            tone: 'error',
          },
        ])
      }
    },
    [dateKey, bookId, bookName],
  )

  return (
    <div className="app">
      <header className="app-head">
        <div>
          <h1>作业小管家</h1>
          <p>自然语言记作业：模型负责理解，工具负责读写数据，Agent 负责把两者串起来</p>
        </div>
        <div className="head-side">
          <Tag color={mode === 'llm' ? 'success' : 'warning'} style={{ marginInlineEnd: 0 }}>
            {modeNote}
          </Tag>
          <Button
            size="small"
            onClick={() => {
              void import('../../lib/auth').then(({ auth }) => auth.logout()).then(() => window.location.reload())
            }}
          >
            退出登录
          </Button>
        </div>
      </header>

      <main className="layout">
        <ChatPanel
          messages={messages}
          busy={busy}
          needsSetup={mode === 'none'}
          examples={EXAMPLES}
          onSend={handleSend}
          onStop={handleStop}
        />
        <HomeworkBoard
          dateKey={dateKey}
          items={items}
          onShiftDate={(delta) => setDateKey((current) => shiftDateKey(current, delta))}
          onToday={() => setDateKey(todayKey())}
          onAction={handleAction}
          onClear={() => {
            if (bookId) void homeworkStore.clearBook(bookId, dateKey)
          }}
        />
      </main>
    </div>
  )
}
