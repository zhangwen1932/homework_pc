import { LockOutlined, UserOutlined } from '@ant-design/icons'
import { Alert, Button, Form, Input } from 'antd'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { auth } from '../lib/auth'
import type { AccountIdentity } from '../types'

interface LoginValues {
  username: string
  password: string
}

/** 共享登录页（任务 8.4）：孩子端、家长端与管理端入口都先经它建立会话 */
export default function LoginForm({
  title,
  onSuccess,
  onBack,
  footer,
}: {
  title: string
  onSuccess: (account: AccountIdentity) => void
  onBack?: () => void
  /** 登录卡片底部的附加内容（提示、拒绝信息等） */
  footer?: ReactNode
}) {
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async ({ username, password }: LoginValues) => {
    setLoading(true)
    setError('')
    try {
      const account = await auth.login(username.trim(), password)
      onSuccess(account)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-wrap">
      <div className="login-card">
        <h1>{title}</h1>
        <Form<LoginValues> layout="vertical" requiredMark={false} onFinish={(values) => void submit(values)}>
          <Form.Item label="用户名" name="username" rules={[{ required: true, message: '请输入用户名' }]}>
            <Input prefix={<UserOutlined />} placeholder="请输入用户名" autoFocus />
          </Form.Item>
          <Form.Item label="密码" name="password" rules={[{ required: true, message: '请输入密码' }]}>
            <Input.Password prefix={<LockOutlined />} placeholder="请输入密码" />
          </Form.Item>
          {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
          <Button type="primary" htmlType="submit" block loading={loading}>
            登录
          </Button>
          {onBack && (
            <Button block style={{ marginTop: 12 }} onClick={onBack}>
              返回
            </Button>
          )}
          {footer}
        </Form>
      </div>
    </div>
  )
}
