import { Alert, Button, Card, DatePicker, Input, Space, Spin, Table, Tooltip } from 'antd'
import type { TableProps } from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { formatTime, type AdminAuditItem, type Paged } from './types'

const PAGE_SIZE = 50

/** 审计日志面板（任务 5.1）：按账号/动作/时间窗筛选，签名游标分页，只读 */
export default function AuditPanel() {
  const [items, setItems] = useState<AdminAuditItem[]>([])
  const [cursor, setCursor] = useState<string | undefined>()
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [accountId, setAccountId] = useState('')
  const [action, setAction] = useState('')
  const [fromMs, setFromMs] = useState<number | undefined>()
  const [toMs, setToMs] = useState<number | undefined>()

  const filtersKey = `${accountId.trim()}|${action.trim()}|${fromMs ?? ''}|${toMs ?? ''}`

  const load = useCallback(
    async (mode: 'first' | 'more') => {
      const effectiveCursor = mode === 'more' ? cursor : undefined
      if (mode === 'more' && !effectiveCursor) return
      setLoading(true)
      setError('')
      try {
        const params = new URLSearchParams({ limit: String(PAGE_SIZE) })
        if (accountId.trim()) params.set('accountId', accountId.trim())
        if (action.trim()) params.set('action', action.trim())
        if (fromMs !== undefined) params.set('from', String(fromMs))
        if (toMs !== undefined) params.set('to', String(toMs))
        if (effectiveCursor) params.set('cursor', effectiveCursor)
        const page = await api.get<Paged<AdminAuditItem>>(`/api/admin/audit-logs?${params}`)
        setItems((prev) => (mode === 'more' ? [...prev, ...page.items] : page.items))
        setCursor(page.nextCursor)
        setHasMore(page.hasMore)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setLoading(false)
      }
    },
    // eslint 忽略：filtersKey 是全部筛选的派生键，等价于逐项依赖
    [accountId, action, fromMs, toMs, cursor],
  )

  useEffect(() => {
    setItems([])
    setCursor(undefined)
    void load('first')
    // eslint 忽略：filtersKey 变化即重查
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtersKey])

  const columns: TableProps<AdminAuditItem>['columns'] = [
    { title: '时间', dataIndex: 'createdAt', key: 'createdAt', width: 150, render: formatTime },
    { title: '操作者', dataIndex: 'accountUsername', key: 'accountUsername', width: 110, render: (v: string | null) => v ?? '（系统）' },
    { title: '动作', dataIndex: 'action', key: 'action', width: 220, className: 'mono' },
    {
      title: '目标',
      dataIndex: 'target',
      key: 'target',
      width: 180,
      ellipsis: true,
      render: (v: string | null) => v ?? '—',
    },
    { title: '详情', dataIndex: 'detail', key: 'detail', ellipsis: true, render: (v: string | null) => v ?? '—' },
    {
      title: '请求 ID',
      dataIndex: 'requestId',
      key: 'requestId',
      width: 140,
      ellipsis: true,
      render: (v: string | null) =>
        v ? (
          <Tooltip title={v}>
            <span className="mono">{v}</span>
          </Tooltip>
        ) : (
          '—'
        ),
    },
  ]

  return (
    <Card size="small">
      <Space wrap style={{ marginBottom: 12 }}>
        <Input
          allowClear
          placeholder="操作者账号 ID"
          style={{ width: 200 }}
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
        />
        <Input
          allowClear
          placeholder="动作（如 admin_password_reset）"
          style={{ width: 260 }}
          value={action}
          onChange={(e) => setAction(e.target.value)}
        />
        <DatePicker
          showTime
          style={{ width: 190 }}
          placeholder="起始时间"
          onChange={(d) => setFromMs(d ? d.valueOf() : undefined)}
        />
        <DatePicker showTime style={{ width: 190 }} placeholder="结束时间" onChange={(d) => setToMs(d ? d.valueOf() : undefined)} />
      </Space>
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}
      {loading && !items.length ? (
        <Spin />
      ) : (
        <>
          <Table<AdminAuditItem> rowKey="id" size="small" columns={columns} dataSource={items} pagination={false} />
          {hasMore && (
            <Button style={{ marginTop: 12 }} loading={loading} onClick={() => void load('more')}>
              加载更多
            </Button>
          )}
        </>
      )}
    </Card>
  )
}
