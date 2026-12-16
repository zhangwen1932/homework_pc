import { KeyOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { App, Alert, Button, Input, Popconfirm, Select, Space, Switch, Tag } from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { api, apiRequest, isApiError } from '../lib/api'
import type { HomeworkBook } from '../types'

/** 孩子账号行（GET /api/accounts 返回形状） */
interface ChildAccountRow {
  accountId: string
  username: string
  enabled: boolean
  studentId?: string
  books: HomeworkBook[]
}

/** 家长账号管理面板（任务 8.7）：孩子账号创建、启停、口令重置、会话撤销与作业本授权 */
export default function AccountsPanel({ books, students }: { books: HomeworkBook[]; students: { id: string; name: string }[] }) {
  const { message } = App.useApp()
  const [accounts, setAccounts] = useState<ChildAccountRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [newUsername, setNewUsername] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [newStudentId, setNewStudentId] = useState<string | null>(null)
  /** 正在重置口令的账号与其新口令输入 */
  const [resettingId, setResettingId] = useState<string | null>(null)
  const [resetPassword, setResetPassword] = useState('')
  /** 正在授权的账号与其选中作业本 */
  const [grantingId, setGrantingId] = useState<string | null>(null)
  const [grantBookId, setGrantBookId] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      const data = await api.get<{ accounts: ChildAccountRow[] }>('/api/accounts')
      setAccounts(data.accounts)
      setLoaded(true)
    } catch (err) {
      message.error(isApiError(err) ? err.message : String(err))
    }
  }, [message])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const withBusy = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
    } catch (err) {
      message.error(isApiError(err) ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const createAccount = () =>
    withBusy(async () => {
      if (!newUsername.trim() || !newPassword || !newStudentId) {
        message.warning('请填写用户名、初始口令并选择关联的孩子')
        return
      }
      await api.post('/api/accounts', { username: newUsername.trim(), password: newPassword, studentId: newStudentId })
      setNewUsername('')
      setNewPassword('')
      setNewStudentId(null)
      message.success('已创建孩子账号')
      await refresh()
    })

  const toggleEnabled = (row: ChildAccountRow, enabled: boolean) =>
    withBusy(async () => {
      await api.patch(`/api/accounts/${row.accountId}`, { enabled })
      message.success(enabled ? `已启用 ${row.username}` : `已停用 ${row.username}，其会话已全部失效`)
      await refresh()
    })

  const resetPwd = (row: ChildAccountRow) =>
    withBusy(async () => {
      await api.post(`/api/accounts/${row.accountId}/password`, { newPassword: resetPassword })
      setResettingId(null)
      setResetPassword('')
      message.success(`已重置 ${row.username} 的口令，其全部会话已撤销`)
    })

  const revokeSessions = (row: ChildAccountRow) =>
    withBusy(async () => {
      await api.post(`/api/accounts/${row.accountId}/revoke-sessions`)
      message.success(`已撤销 ${row.username} 的全部会话`)
    })

  const grant = (row: ChildAccountRow) =>
    withBusy(async () => {
      if (!grantBookId) {
        message.warning('请选择要授权的作业本')
        return
      }
      await api.put('/api/grants', { accountId: row.accountId, bookId: grantBookId })
      setGrantingId(null)
      setGrantBookId(null)
      message.success('已授权作业本')
      await refresh()
    })

  const revoke = (row: ChildAccountRow, bookId: string) =>
    withBusy(async () => {
      await apiRequest('/api/grants', { method: 'DELETE', body: { accountId: row.accountId, bookId } })
      message.success('已撤销授权')
      await refresh()
    })

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>账号与授权</h2>
        <p className="panel-sub">
          为孩子创建登录账号并授权作业本；孩子只能看到被授权的作业本。停用账号会立即让其登录失效。
          <Button size="small" type="text" icon={<ReloadOutlined />} onClick={() => void refresh()} />
        </p>
      </div>
      <div className="config-body">
        <div className="book-manage-create">
          <Input
            value={newUsername}
            placeholder="孩子账号用户名，比如 dabaobao"
            maxLength={100}
            onChange={(e) => setNewUsername(e.target.value)}
          />
          <Input.Password
            value={newPassword}
            placeholder="初始口令（8 位以上，含字母和数字）"
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <Select
            style={{ minWidth: 120 }}
            placeholder="关联孩子"
            value={newStudentId ?? undefined}
            onChange={(id) => setNewStudentId(id)}
            options={students.map((student) => ({ value: student.id, label: student.name }))}
          />
          <Button type="primary" icon={<PlusOutlined />} loading={busy} onClick={() => void createAccount()}>
            创建账号
          </Button>
        </div>

        <div className="book-manage-list">
          {accounts.map((row) => (
            <div key={row.accountId} className="book-manage-row" style={{ flexWrap: 'wrap' }}>
              <strong className="book-manage-name">{row.username}</strong>
              <Tag color={row.enabled ? 'success' : 'default'}>{row.enabled ? '已启用' : '已停用'}</Tag>
              <span className="text-muted">
                {students.find((student) => student.id === row.studentId)?.name ?? '未关联孩子'}
              </span>
              <span className="text-muted">
                授权本子：
                {row.books.length
                  ? row.books.map((book) => (
                      <Tag
                        key={book.id}
                        closable
                        onClose={() => void revoke(row, book.id)}
                        color="geekblue"
                      >
                        {book.name}
                      </Tag>
                    ))
                  : '无'}
              </span>
              <Space size={4} wrap>
                {grantingId === row.accountId ? (
                  <>
                    <Select
                      size="small"
                      style={{ minWidth: 120 }}
                      placeholder="选择作业本"
                      value={grantBookId ?? undefined}
                      onChange={(id) => setGrantBookId(id)}
                      options={books
                        .filter((book) => book.studentId === row.studentId)
                        .map((book) => ({ value: book.id, label: book.name }))}
                    />
                    <Button size="small" type="primary" disabled={busy} onClick={() => void grant(row)}>
                      授权
                    </Button>
                    <Button size="small" onClick={() => setGrantingId(null)}>
                      取消
                    </Button>
                  </>
                ) : (
                  <Button
                    size="small"
                    onClick={() => {
                      setGrantingId(row.accountId)
                      setGrantBookId(null)
                    }}
                  >
                    授权作业本
                  </Button>
                )}
                {resettingId === row.accountId ? (
                  <>
                    <Input.Password
                      size="small"
                      value={resetPassword}
                      placeholder="新口令（8 位以上，含字母和数字）"
                      onChange={(e) => setResetPassword(e.target.value)}
                    />
                    <Button size="small" type="primary" disabled={busy} onClick={() => void resetPwd(row)}>
                      确认重置
                    </Button>
                    <Button size="small" onClick={() => setResettingId(null)}>
                      取消
                    </Button>
                  </>
                ) : (
                  <Button
                    size="small"
                    icon={<KeyOutlined />}
                    onClick={() => {
                      setResettingId(row.accountId)
                      setResetPassword('')
                    }}
                  >
                    重置口令
                  </Button>
                )}
                <Popconfirm
                  title="撤销全部会话"
                  description="该账号的所有登录将立即失效。"
                  okText="撤销"
                  cancelText="取消"
                  onConfirm={() => void revokeSessions(row)}
                >
                  <Button size="small" disabled={busy}>
                    撤销会话
                  </Button>
                </Popconfirm>
                <Switch
                  checked={row.enabled}
                  disabled={busy}
                  checkedChildren="启用"
                  unCheckedChildren="停用"
                  onChange={(enabled) => void toggleEnabled(row, enabled)}
                />
                {row.enabled && <span className="text-muted">停用后其全部会话立即失效</span>}
              </Space>
            </div>
          ))}
          {loaded && !accounts.length && (
            <Alert type="warning" showIcon={false} message="还没有孩子账号；先在「孩子与作业本」里添加孩子，再在这里创建账号" />
          )}
        </div>
      </div>
    </section>
  )
}
