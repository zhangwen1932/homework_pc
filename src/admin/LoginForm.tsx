import { LockOutlined, UserOutlined } from '@ant-design/icons'
import { Alert, Button, Form, Input } from 'antd'
import { useState } from 'react'

/** 开发期直连后端(5173 → 3001，后端已开 CORS)；生产环境同源部署走相对路径 */
const API_BASE = import.meta.env.DEV ? 'http://localhost:3001' : ''

export interface Me {
  username: string
  role: 'admin' | 'user'
}

interface LoginValues {
  username: string
  password: string
}

export default function LoginForm({ onSuccess, onBack }: { onSuccess: (me: Me) => void; onBack?: () => void }) {
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async ({ username, password }: LoginValues) => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ username: username.trim(), password }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message || '登录失败')
      onSuccess({ username: json.username, role: json.role })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-wrap">
      <div className="login-card">
        <h1>作业小管家 · 管理端</h1>
        <p className="login-sub">家长端无需登录，此处仅供管理员配置使用</p>
        <Form<LoginValues> layout="vertical" requiredMark={false} onFinish={(values) => void submit(values)}>
          <Form.Item label="用户名" name="username" rules={[{ required: true, message: '请输入用户名' }]}>
            <Input prefix={<UserOutlined />} placeholder="admin" autoFocus />
          </Form.Item>
          <Form.Item label="密码" name="password" rules={[{ required: true, message: '请输入密码' }]}>
            <Input.Password prefix={<LockOutlined />} placeholder="请输入密码" />
          </Form.Item>
          {error && (
            <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />
          )}
          <Button type="primary" htmlType="submit" block loading={loading}>
            进入管理端
          </Button>
          {onBack && (
            <Button block style={{ marginTop: 12 }} onClick={onBack}>
              返回家长端
            </Button>
          )}
        </Form>
      </div>
    </div>
  )
}
