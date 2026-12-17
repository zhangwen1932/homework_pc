import { useEffect } from 'react'
import { Spin } from 'antd'
import { auth, setAccountScopeHandlers, useAuthState } from './lib/auth'
import { useRoute } from './lib/router'
import LoginForm from './components/LoginForm'
import HomeworkDetailPage from './pages/HomeworkDetail'
import HomePage from './pages/HomePage'

/** 孩子端入口：先检查会话（任务 8.4），未登录只显示登录页且不发业务请求 */
export default function App() {
  const authState = useAuthState()
  const route = useRoute()

  useEffect(() => {
    setAccountScopeHandlers({ resolved: () => undefined, cleared: () => undefined })
    void auth.refresh()
  }, [])

  /** 管理员登录孩子端入口 → 去系统管理端（admin-console 任务 6.2）；家长停留本页看家庭看板 */
  useEffect(() => {
    if (authState.status !== 'authenticated') return
    if (authState.account?.role === 'admin') {
      window.location.href = '/console'
    }
  }, [authState])

  if (authState.status === 'loading') {
    return (
      <div style={{ display: 'grid', placeItems: 'center', minHeight: '80vh' }}>
        <Spin size="large" />
      </div>
    )
  }
  if (authState.status === 'anonymous') {
    return <LoginForm title="作业小管家" onSuccess={() => undefined} />
  }

  if (route.name === 'homeworkDetail') return <HomeworkDetailPage id={route.id} />
  return <HomePage />
}
