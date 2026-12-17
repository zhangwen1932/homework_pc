import { PlusOutlined } from '@ant-design/icons'
import { Alert, App, Button, Card, Form, Input, Modal, Popconfirm, Select, Space, Spin, Table, Tag } from 'antd'
import type { TableProps } from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { formatTime, type AdminAccountItem, type AdminFamily, type Paged } from './types'

const PAGE_SIZE = 50

const ROLE_TEXT: Record<string, string> = {
  parent: '家长',
  child: '孩子',
  admin: '管理员',
}

const ROLE_COLOR: Record<string, string> = {
  parent: 'blue',
  child: 'green',
  admin: 'red',
}

interface CreateFormValues {
  username: string
  password: string
  familyId: string
  role: 'parent' | 'child'
  studentId?: string
}

/** 账号运维面板（任务 4.x）：跨家庭列表 + 建号 + 禁用/解禁 + 改密 + 撤销会话 */
export default function AccountsPanel() {
  const { message } = App.useApp()
  const [items, setItems] = useState<AdminAccountItem[]>([])
  const [cursor, setCursor] = useState<string | undefined>()
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [families, setFamilies] = useState<AdminFamily[]>([])
  const [busyId, setBusyId] = useState<string | undefined>()
  const [createOpen, setCreateOpen] = useState(false)
  const [createBusy, setCreateBusy] = useState(false)
  const [createForm] = Form.useForm<CreateFormValues>()
  const [watchRole, setWatchRole] = useState<'parent' | 'child'>('parent')
  /** 改密弹窗目标 */
  const [resetTarget, setResetTarget] = useState<AdminAccountItem | null>(null)
  const [resetPassword, setResetPassword] = useState('')
  const [resetBusy, setResetBusy] = useState(false)

  const load = useCallback(
    async (mode: 'first' | 'more') => {
      const effectiveCursor = mode === 'more' ? cursor : undefined
      if (mode === 'more' && !effectiveCursor) return
      setLoading(true)
      setError('')
      try {
        const params = new URLSearchParams({ limit: String(PAGE_SIZE) })
        if (effectiveCursor) params.set('cursor', effectiveCursor)
        const page = await api.get<Paged<AdminAccountItem>>(`/api/admin/accounts?${params}`)
        setItems((prev) => (mode === 'more' ? [...prev, ...page.items] : page.items))
        setCursor(page.nextCursor)
        setHasMore(page.hasMore)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setLoading(false)
      }
    },
    [cursor],
  )

  useEffect(() => {
    void load('first')
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const data = await api.get<{ families: AdminFamily[] }>('/api/admin/families')
        if (!cancelled) setFamilies(data.families.filter((f) => f.id !== 'family_system'))
      } catch {
        /* 建号表单的家庭下拉失败时提示用户手动刷新 */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const withBusy = useCallback(
    async (id: string, op: () => Promise<unknown>, okText: string) => {
      setBusyId(id)
      try {
        await op()
        message.success(okText)
        await load('first')
      } catch (err) {
        message.error(err instanceof Error ? err.message : String(err))
      } finally {
        setBusyId(undefined)
      }
    },
    [load, message],
  )

  const submitCreate = useCallback(
    async (values: CreateFormValues) => {
      setCreateBusy(true)
      try {
        await api.post('/api/admin/accounts', {
          username: values.username.trim(),
          password: values.password,
          familyId: values.familyId,
          role: values.role,
          ...(values.role === 'child' && values.studentId ? { studentId: values.studentId.trim() } : {}),
        })
        message.success(`已创建${ROLE_TEXT[values.role]}账号 ${values.username.trim()}`)
        setCreateOpen(false)
        createForm.resetFields()
        await load('first')
      } catch (err) {
        message.error(err instanceof Error ? err.message : String(err))
      } finally {
        setCreateBusy(false)
      }
    },
    [createForm, load, message],
  )

  const submitReset = useCallback(async () => {
    if (!resetTarget) return
    setResetBusy(true)
    try {
      await api.post(`/api/admin/accounts/${resetTarget.id}/password`, { newPassword: resetPassword })
      message.success(`已重置 ${resetTarget.username} 的口令并撤销其全部会话`)
      setResetTarget(null)
      setResetPassword('')
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err))
    } finally {
      setResetBusy(false)
    }
  }, [message, resetPassword, resetTarget])

  const columns: TableProps<AdminAccountItem>['columns'] = [
    { title: '用户名', dataIndex: 'username', key: 'username' },
    {
      title: '角色',
      dataIndex: 'role',
      key: 'role',
      width: 90,
      render: (v: string) => <Tag color={ROLE_COLOR[v] ?? 'default'}>{ROLE_TEXT[v] ?? v}</Tag>,
    },
    { title: '家庭', dataIndex: 'familyName', key: 'familyName', width: 110 },
    { title: '学生', dataIndex: 'studentName', key: 'studentName', width: 90, render: (v: string | null) => v ?? '—' },
    {
      title: '授权作业本',
      key: 'books',
      ellipsis: true,
      render: (_: unknown, row: AdminAccountItem) => (row.books?.length ? row.books.join('、') : '—'),
    },
    {
      title: '状态',
      dataIndex: 'enabled',
      key: 'enabled',
      width: 80,
      render: (v: boolean) => (v ? <Tag color="success">启用</Tag> : <Tag>已禁用</Tag>),
    },
    { title: '创建', dataIndex: 'createdAt', key: 'createdAt', width: 140, render: formatTime },
    {
      title: '操作',
      key: 'ops',
      width: 280,
      render: (_: unknown, row: AdminAccountItem) => {
        if (row.role === 'admin') return <span className="console-muted">admin 账号仅 CLI 管理</span>
        return (
          <Space size="small" wrap>
            {row.enabled ? (
              <Popconfirm
                title="禁用该账号？"
                description="将同时撤销其全部会话。"
                okText="禁用"
                cancelText="取消"
                okButtonProps={{ danger: true }}
                onConfirm={() =>
                  void withBusy(row.id, () => api.patch(`/api/admin/accounts/${row.id}`, { enabled: false }), '已禁用')
                }
              >
                <Button size="small" danger loading={busyId === row.id}>
                  禁用
                </Button>
              </Popconfirm>
            ) : (
              <Button
                size="small"
                loading={busyId === row.id}
                onClick={() => void withBusy(row.id, () => api.patch(`/api/admin/accounts/${row.id}`, { enabled: true }), '已启用')}
              >
                解禁
              </Button>
            )}
            <Button size="small" onClick={() => setResetTarget(row)}>
              重置口令
            </Button>
            <Popconfirm
              title="撤销该账号全部会话？"
              okText="撤销"
              cancelText="取消"
              onConfirm={() => void withBusy(row.id, () => api.post(`/api/admin/accounts/${row.id}/revoke-sessions`), '已撤销全部会话')}
            >
              <Button size="small">踢下线</Button>
            </Popconfirm>
          </Space>
        )
      },
    },
  ]

  return (
    <Card size="small">
      <Space style={{ marginBottom: 12 }}>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
          新建账号
        </Button>
        <span className="console-muted">仅限既有家庭内创建家长/孩子账号；新家庭与 admin 账号走服务端 CLI</span>
      </Space>
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}
      {loading && !items.length ? (
        <Spin />
      ) : (
        <>
          <Table<AdminAccountItem> rowKey="id" size="small" columns={columns} dataSource={items} pagination={false} />
          {hasMore && (
            <Button style={{ marginTop: 12 }} loading={loading} onClick={() => void load('more')}>
              加载更多
            </Button>
          )}
        </>
      )}

      <Modal
        title="新建账号"
        open={createOpen}
        okText="创建"
        cancelText="取消"
        confirmLoading={createBusy}
        onOk={() => void createForm.submit()}
        onCancel={() => setCreateOpen(false)}
        destroyOnClose
      >
        <Form<CreateFormValues> form={createForm} layout="vertical" onFinish={(v) => void submitCreate(v)} initialValues={{ role: 'parent' }}>
          <Form.Item name="username" label="用户名" rules={[{ required: true, message: '请输入用户名' }]}>
            <Input placeholder="登录用户名" maxLength={100} />
          </Form.Item>
          <Form.Item name="password" label="初始口令" rules={[{ required: true, message: '请输入初始口令（至少 8 位）' }, { min: 8, message: '至少 8 位' }]}>
            <Input.Password placeholder="至少 8 位" maxLength={200} />
          </Form.Item>
          <Form.Item name="familyId" label="归属家庭" rules={[{ required: true, message: '请选择家庭' }]}>
            <Select
              placeholder="选择家庭"
              options={families.map((f) => ({ value: f.id, label: f.name }))}
            />
          </Form.Item>
          <Form.Item name="role" label="角色" rules={[{ required: true }]}>
            <Select
              options={[
                { value: 'parent', label: '家长' },
                { value: 'child', label: '孩子' },
              ]}
              onChange={(v) => setWatchRole(v)}
            />
          </Form.Item>
          {watchRole === 'child' && (
            <Form.Item name="studentId" label="关联学生 ID" rules={[{ required: true, message: '孩子账号必须关联学生' }]}>
              <Input placeholder="学生 id（数据视图可查）" maxLength={100} />
            </Form.Item>
          )}
        </Form>
      </Modal>

      <Modal
        title={`重置口令：${resetTarget?.username ?? ''}`}
        open={resetTarget !== null}
        okText="重置并踢下线"
        cancelText="取消"
        confirmLoading={resetBusy}
        onOk={() => void submitReset()}
        onCancel={() => {
          setResetTarget(null)
          setResetPassword('')
        }}
        destroyOnClose
      >
        <Input.Password
          value={resetPassword}
          placeholder="新口令（至少 8 位）"
          onChange={(e) => setResetPassword(e.target.value)}
        />
      </Modal>
    </Card>
  )
}
