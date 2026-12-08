import { useRoute } from './lib/router'
import HomeworkDetailPage from './pages/HomeworkDetail'
import HomePage from './pages/HomePage'

/** 应用入口：只做路由分发，页面实现都在 src/pages 下 */
export default function App() {
  const route = useRoute()
  if (route.name === 'homeworkDetail') return <HomeworkDetailPage id={route.id} />
  return <HomePage />
}
