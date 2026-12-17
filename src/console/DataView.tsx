import { Alert, Button, Card, DatePicker, Input, Select, Space, Spin, Table, Tag } from 'antd'
import type { TableProps } from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { formatTime, type AdminBook, type AdminFamily, type AdminHomeworkItem, type AdminMistakeItem, type AdminStudent, type Paged } from './types'

/** 数据视图种类：学生 / 作业本 / 作业 / 错题，全部只读 */
export type DataViewKind = 'students' | 'books' | 'homework' | 'mistakes'

type AnyRow = AdminStudent | AdminBook | AdminHomeworkItem | AdminMistakeItem

const STATUS_TEXT: Record<string, string> = {
  todo: '未开始',
  doing: '进行中',
  paused: '休息中',
  done: '已完成',
}

const STATUS_COLOR: Record<string, string> = {
  todo: 'default',
  doing: 'processing',
  paused: 'warning',
  done: 'success',
}

function fmtDate(ts: number): string {
  return formatTime(ts).slice(0, 10)
}

const PAGE_SIZE = 50

interface DataViewFilters {
  familyId?: string
  studentId?: string
  bookId?: string
  from: string
  to: string
}

function buildListUrl(kind: DataViewKind, filters: DataViewFilters, cursor?: string): string {
  const params = new URLSearchParams({ limit: String(PAGE_SIZE) })
  if (filters.familyId) params.set('familyId', filters.familyId)
  if (filters.studentId) params.set('studentId', filters.studentId)
  if (filters.bookId) params.set('bookId', filters.bookId)
  if (kind === 'homework') {
    params.set('from', filters.from)
    params.set('to', filters.to)
  }
  if (cursor) params.set('cursor', cursor)
  return `/api/admin/${kind}?${params}`
}

/** 通用「加载更多」签名游标分页：追加数据，筛选变化时重置 */
function usePagedList(kind: DataViewKind, filters: DataViewFilters) {
  const [items, setItems] = useState<AnyRow[]>([])
  const [cursor, setCursor] = useState<string | undefined>()
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(
    async (mode: 'first' | 'more') => {
      const effectiveCursor = mode === 'more' ? cursor : undefined
      if (mode === 'more' && !effectiveCursor) return
      setLoading(true)
      setError('')
      try {
        const page = await api.get<Paged<AnyRow>>(buildListUrl(kind, filters, effectiveCursor))
        setItems((prev) => (mode === 'more' ? [...prev, ...page.items] : page.items))
        setCursor(page.nextCursor)
        setHasMore(page.hasMore)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setLoading(false)
      }
    },
    [kind, filters.familyId, filters.studentId, filters.bookId, filters.from, filters.to, cursor],
  )

  useEffect(() => {
    setItems([])
    setCursor(undefined)
    void load('first')
  }, [kind, filters.familyId, filters.studentId, filters.bookId, filters.from, filters.to])

  return { items, hasMore, loading, error, loadMore: () => void load('more') }
}

export default function DataView({ kind }: { kind: DataViewKind }) {
  const [families, setFamilies] = useState<AdminFamily[]>([])
  const [familyId, setFamilyId] = useState<string | undefined>()
  const [studentId, setStudentId] = useState('')
  const [bookId, setBookId] = useState('')
  const [range, setRange] = useState<{ from: string; to: string }>(() => {
    const now = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    const to = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    const fromDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
    const from = `${fromDate.getFullYear()}-${pad(fromDate.getMonth() + 1)}-${pad(fromDate.getDate())}`
    return { from, to }
  })

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const data = await api.get<{ families: AdminFamily[] }>('/api/admin/families')
        if (!cancelled) setFamilies(data.families)
      } catch {
        /* 家庭列表失败时筛选退化为手动输入 */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const filters: DataViewFilters = {
    familyId,
    studentId: studentId.trim() || undefined,
    bookId: bookId.trim() || undefined,
    from: range.from,
    to: range.to,
  }
  const paged = usePagedList(kind, filters)

  const studentColumns: TableProps<AdminStudent>['columns'] = [
    { title: '姓名', dataIndex: 'name', key: 'name' },
    { title: 'ID', dataIndex: 'id', key: 'id', className: 'mono' },
    { title: '家庭', dataIndex: 'familyId', key: 'familyId', className: 'mono' },
    { title: '作业本数', dataIndex: 'bookCount', key: 'bookCount', width: 90 },
    { title: '创建', dataIndex: 'createdAt', key: 'createdAt', width: 110, render: fmtDate },
  ]
  const bookColumns: TableProps<AdminBook>['columns'] = [
    { title: '作业本', dataIndex: 'name', key: 'name' },
    { title: '学生', dataIndex: 'studentName', key: 'studentName', width: 110 },
    { title: '家庭', dataIndex: 'familyId', key: 'familyId', className: 'mono' },
    { title: 'ID', dataIndex: 'id', key: 'id', className: 'mono' },
    { title: '创建', dataIndex: 'createdAt', key: 'createdAt', width: 110, render: fmtDate },
  ]
  const homeworkColumns: TableProps<AdminHomeworkItem>['columns'] = [
    { title: '日期', dataIndex: 'date', key: 'date', width: 100 },
    { title: '学科', dataIndex: 'subject', key: 'subject', width: 90, render: (v: string) => <Tag>{v}</Tag> },
    { title: '内容', dataIndex: 'title', key: 'title', ellipsis: true },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 90,
      render: (v: string) => <Tag color={STATUS_COLOR[v] ?? 'default'}>{STATUS_TEXT[v] ?? v}</Tag>,
    },
    { title: '学生', dataIndex: 'studentName', key: 'studentName', width: 90 },
    { title: '作业本', dataIndex: 'bookName', key: 'bookName', width: 120, ellipsis: true },
    {
      title: '用时',
      key: 'minutes',
      width: 100,
      render: (_: unknown, row: AdminHomeworkItem) => (row.actualMinutes != null ? `${row.actualMinutes} 分` : '—'),
    },
  ]
  const mistakeColumns: TableProps<AdminMistakeItem>['columns'] = [
    { title: '时间', dataIndex: 'createdAt', key: 'createdAt', width: 140, render: formatTime },
    { title: '学科', dataIndex: 'subject', key: 'subject', width: 90, render: (v: string) => <Tag>{v}</Tag> },
    { title: '类型', dataIndex: 'type', key: 'type', width: 80, render: (v: string) => (v === 'word' ? '词语' : '题目') },
    { title: '内容', dataIndex: 'content', key: 'content', ellipsis: true },
    { title: '学生', dataIndex: 'studentName', key: 'studentName', width: 90 },
    { title: '作业本', dataIndex: 'bookName', key: 'bookName', width: 120, ellipsis: true },
  ]

  const columns = (
    kind === 'students' ? studentColumns : kind === 'books' ? bookColumns : kind === 'homework' ? homeworkColumns : mistakeColumns
  ) as TableProps<AnyRow>['columns']

  return (
    <Card size="small">
      <Space wrap style={{ marginBottom: 12 }}>
        <Select
          allowClear
          placeholder="按家庭筛选"
          style={{ width: 200 }}
          value={familyId}
          onChange={(v) => setFamilyId(v)}
          options={families.map((f) => ({ value: f.id, label: `${f.name}（${f.studentCount} 学生）` }))}
        />
        {kind !== 'students' && (
          <Input
            allowClear
            placeholder="学生 ID"
            style={{ width: 180 }}
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
          />
        )}
        {(kind === 'homework' || kind === 'mistakes') && (
          <Input
            allowClear
            placeholder="作业本 ID"
            style={{ width: 180 }}
            value={bookId}
            onChange={(e) => setBookId(e.target.value)}
          />
        )}
        {kind === 'homework' && (
          <>
            <DatePicker
              style={{ width: 150 }}
              onChange={(d) => d && setRange((prev) => ({ ...prev, from: d.format('YYYY-MM-DD') }))}
              placeholder={`起 ${range.from}`}
            />
            <DatePicker
              style={{ width: 150 }}
              onChange={(d) => d && setRange((prev) => ({ ...prev, to: d.format('YYYY-MM-DD') }))}
              placeholder={`止 ${range.to}`}
            />
          </>
        )}
      </Space>
      {paged.error && <Alert type="error" showIcon message={paged.error} style={{ marginBottom: 12 }} />}
      {paged.loading && !paged.items.length ? (
        <Spin />
      ) : (
        <>
          <Table<AnyRow> rowKey="id" size="small" columns={columns} dataSource={paged.items} pagination={false} />
          {paged.hasMore && (
            <Button style={{ marginTop: 12 }} loading={paged.loading} onClick={paged.loadMore}>
              加载更多
            </Button>
          )}
        </>
      )}
    </Card>
  )
}
