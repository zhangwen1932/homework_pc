import { DeleteOutlined } from '@ant-design/icons'
import { Alert, App, Button, Empty, Popconfirm, Tag } from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { mistakeStore } from '../lib/store'
import type { MistakeItem } from '../types'

interface MistakeBookProps {
  bookId: string
  bookName?: string
}

/** 错题本视图：AI 点评作业时按学科规则积累的易错词/易错题，按当前作业本展示 */
export default function MistakeBook({ bookId, bookName }: MistakeBookProps) {
  const { message } = App.useApp()
  const [mistakes, setMistakes] = useState<MistakeItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!bookId) {
      // 尚未选中作业本：不发请求，提示先选择
      setMistakes([])
      setLoaded(true)
      setError('')
      return
    }
    let alive = true
    const sync = () => {
      if (alive) setMistakes(mistakeStore.getByBook(bookId))
    }
    mistakeStore
      .refresh(bookId)
      .then(() => {
        if (alive) setError('')
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (alive) setLoaded(true)
      })
    sync()
    const unsubscribe = mistakeStore.subscribe(sync)
    return () => {
      alive = false
      unsubscribe()
    }
  }, [bookId])

  /** 删除单条错题 */
  const removeMistake = async (mk: MistakeItem) => {
    try {
      await mistakeStore.remove(mk.id, bookId)
      message.success('已删除该条错题')
    } catch (err) {
      message.error(`删除失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  /** 清空当前作业本的错题本 */
  const clearAll = async () => {
    try {
      const removed = await mistakeStore.clearBook(bookId)
      message.success(`已清空错题本（${removed} 条）`)
    } catch (err) {
      message.error(`清空失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  /** 按学科分组（组内按积累时间倒序） */
  const groups = useMemo(() => {
    const map = new Map<string, MistakeItem[]>()
    for (const mk of [...mistakes].sort((a, b) => b.createdAt - a.createdAt)) {
      const list = map.get(mk.subject)
      if (list) list.push(mk)
      else map.set(mk.subject, [mk])
    }
    return [...map.entries()]
  }, [mistakes])

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>错题本{bookName ? ` · ${bookName}` : ''}</h2>
          <p className="panel-sub">AI 点评作业时自动积累的易错词与易错题，共 {mistakes.length} 条</p>
        </div>
        {mistakes.length > 0 && (
          <Popconfirm
            title="清空错题本"
            description="确定清空当前作业本的全部错题吗？"
            okText="清空"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            onConfirm={() => void clearAll()}
          >
            <Button size="small" danger>
              清空错题本
            </Button>
          </Popconfirm>
        )}
      </div>

      <div className="mistake-body">
        {error ? (
          <Alert type="error" showIcon message={`错题加载失败：${error}`} description="请确认后端服务已启动" />
        ) : !loaded ? (
          <Alert type="info" showIcon={false} message="加载中…" />
        ) : !mistakes.length ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            style={{ padding: '40px 0' }}
            description="还没有错题记录，AI 点评作业后会自动积累到这里"
          />
        ) : (
          <div className="mistake-groups">
            {groups.map(([subject, list]) => (
              <div key={subject} className="mistake-group">
                <div className="mistake-group-title">
                  <strong>{subject}</strong>
                  <span className="text-muted">{list.length} 条</span>
                </div>
                {list.map((mk) => (
                  <div key={mk.id} className="mistake-row">
                    <Tag color={mk.type === 'word' ? 'gold' : 'orange'} className="mistake-row-type">
                      {mk.type === 'word' ? '易错词' : '易错题'}
                    </Tag>
                    <span className="mistake-row-content">{mk.content}</span>
                    {mk.note && <span className="mistake-row-note">{mk.note}</span>}
                    {mk.sourceDate && <span className="text-muted mistake-row-date">{mk.sourceDate}</span>}
                    <Popconfirm
                      title="删除错题"
                      description="确定从错题本删除这条记录吗？"
                      okText="删除"
                      cancelText="取消"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => void removeMistake(mk)}
                    >
                      <Button size="small" type="text" danger icon={<DeleteOutlined />} />
                    </Popconfirm>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
