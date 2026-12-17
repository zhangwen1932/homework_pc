import {
  AuditOutlined,
  CloudServerOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  LogoutOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import { Alert, App, Button, Card, Space, Spin, Statistic, Table, Tag, Typography } from 'antd'
import type { TableProps } from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { auth, useAuthState } from '../lib/auth'
import { api } from '../lib/api'
import LoginForm from '../components/LoginForm'
import DataView, { type DataViewKind } from './DataView'
import AccountsPanel from './AccountsPanel'
import AuditPanel from './AuditPanel'
import LlmPanel from './LlmPanel'
import { formatTime, type AdminCounts, type AdminFamily } from './types'

/** 管理端菜单视图（任务 6.2/6.3） */
type ConsoleView = 'overview' | 'data' | 'accounts' | 'audit' | 'llm'

const DATA_KINDS: { kind: DataViewKind; label: string }[] = [
  { kind: 'students', label: '学生' },
  { kind: 'books', label: '作业本' },
  { kind: 'homework', label: '作业' },
  { kind: 'mistakes', label: '错题' },
]

const VIEW_TITLES: Record<ConsoleView, string> = {
  overview: '总览',
  data: '数据视图',
  accounts: '账号运维',
  audit: '审计日志',
  llm: 'LLM 运维',
}

const familyColumns: TableProps<AdminFamily>['columns'] = [
  { title: '家庭', dataIndex: 'name', key: 'name' },
  { title: 'ID', dataIndex: 'id', key: 'id', className: 'mono' },
  { title: '学生', dataIndex: 'studentCount', key: 'studentCount', width: 80 },
  { title: '账号', dataIndex: 'accountCount', key: 'accountCount', width: 80 },
  {
    title: '创建时间',
    dataIndex: 'createdAt',
    key: 'createdAt',
    width: 160,
    render: (ts: number) => formatTime(ts),
  },
]

function OverviewPanel() {
  const [counts, setCounts] = useState<AdminCounts | null>(null)
  const [families, setFamilies] = useState<AdminFamily[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const data = await api.get<{ counts: AdminCounts; families: AdminFamily[] }>('/api/admin/overview')
        if (cancelled) return
        setCounts(data.counts)
        setFamilies(data.families)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  if (error) return <Alert type="error" showIcon message={error} />
  if (!counts) return <Spin />
  return (
    <div className="console-stack">
      <div className="console-counts">
        <Card size="small"><Statistic title="家庭" value={counts.families} /></Card>
        <Card size="small"><Statistic title="学生" value={counts.students} /></Card>
        <Card size="small"><Statistic title="账号" value={counts.accounts} /></Card>
        <Card size="small"><Statistic title="作业本" value={counts.books} /></Card>
        <Card size="small"><Statistic title="作业" value={counts.homework} /></Card>
        <Card size="small"><Statistic title="错题" value={counts.mistakes} /></Card>
      </div>
      <Card size="small" title="家庭">
        <Table<AdminFamily> rowKey="id" size="small" columns={familyColumns} dataSource={families} pagination={false} />
      </Card>
    </div>
  )
}

/** 系统管理端（admin-console-ops / admin-identity-and-access）：仅 admin 角色可用 */
export default function ConsoleApp() {
  const authState = useAuthState()
  const { message } = App.useApp()
  const [view, setView] = useState<ConsoleView>('overview')
  const [dataKind, setDataKind] = useState<DataViewKind>('students')
  /** 非 admin 角色登录后的拒绝提示 */
  const [denied, setDenied] = useState('')

  useEffect(() => {
    void auth.refresh()
  }, [])

  const account = authState.account

  const handleLoginSuccess = useCallback(
    (loggedIn: NonNullable<typeof account>) => {
      if (loggedIn.role !== 'admin') {
        setDenied(`账号「${loggedIn.username}」不是管理员（角色 ${loggedIn.role}），无法进入系统管理端`)
        void auth.logout()
      } else {
        setDenied('')
        setView('overview')
      }
    },
    [],
  )

  const logout = useCallback(async () => {
    await auth.logout()
    setView('overview')
  }, [])

  if (authState.status === 'loading') {
    return <div className="login-wrap login-loading">会话恢复中…</div>
  }

  if (authState.status === 'anonymous') {
    return (
      <LoginForm
        title="作业小管家 · 系统管理端"
        onSuccess={handleLoginSuccess}
        footer={
          <>
            {denied && <Alert type="warning" showIcon message={denied} style={{ marginBottom: 12 }} />}
            <Typography.Text type="secondary" className="console-login-hint">
              仅管理员可登录；学生与家长入口：<a href="/">孩子端</a> · <a href="/admin">家长端</a>
            </Typography.Text>
          </>
        }
      />
    )
  }

  if (account?.role !== 'admin') {
    return (
      <div className="login-wrap">
        <div className="login-card">
          <Alert
            type="warning"
            showIcon
            message="无权限"
            description={`当前账号角色为 ${account?.role ?? '未知'}，系统管理端仅限管理员。`}
          />
          <Space direction="vertical" style={{ width: '100%', marginTop: 12 }} size="small">
            <Button block onClick={() => void logout()}>登出并切换账号</Button>
            <Space style={{ width: '100%' }} justify="space-between">
              <a href="/">孩子端</a>
              <a href="/admin">家长端</a>
            </Space>
          </Space>
        </div>
      </div>
    )
  }

  return (
    <div className="console">
      <header className="console-head">
        <span className="console-title">作业小管家 · 系统管理端</span>
        <span className="console-spacer" />
        <span className="console-user">
          {account.username}
          <Tag color="red" style={{ marginLeft: 8 }}>admin</Tag>
        </span>
        <Button size="small" icon={<LogoutOutlined />} onClick={() => void logout()}>
          登出
        </Button>
      </header>
      <div className="console-layout">
        <nav className="console-menu" aria-label="系统管理端菜单">
          <button
            type="button"
            className={view === 'overview' ? 'console-menu-item active' : 'console-menu-item'}
            onClick={() => setView('overview')}
          >
            <DashboardOutlined /> 总览
          </button>
          <div className="console-menu-group">
            <button type="button" className="console-menu-label">
              <DatabaseOutlined /> 数据视图（只读）
            </button>
            {DATA_KINDS.map((item) => (
              <button
                key={item.kind}
                type="button"
                className={
                  view === 'data' && dataKind === item.kind ? 'console-menu-item sub active' : 'console-menu-item sub'
                }
                onClick={() => {
                  setDataKind(item.kind)
                  setView('data')
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={view === 'accounts' ? 'console-menu-item active' : 'console-menu-item'}
            onClick={() => setView('accounts')}
          >
            <TeamOutlined /> 账号运维
          </button>
          <button
            type="button"
            className={view === 'audit' ? 'console-menu-item active' : 'console-menu-item'}
            onClick={() => setView('audit')}
          >
            <AuditOutlined /> 审计日志
          </button>
          <button
            type="button"
            className={view === 'llm' ? 'console-menu-item active' : 'console-menu-item'}
            onClick={() => setView('llm')}
          >
            <CloudServerOutlined /> LLM 运维
          </button>
        </nav>
        <main className="console-main">
          <h2 className="console-view-title">{VIEW_TITLES[view]}</h2>
          {view === 'overview' && <OverviewPanel />}
          {view === 'data' && <DataView kind={dataKind} />}
          {view === 'accounts' && <AccountsPanel />}
          {view === 'audit' && <AuditPanel />}
          {view === 'llm' && <LlmPanel />}
        </main>
      </div>
    </div>
  )
}
