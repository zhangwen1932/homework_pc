import { App as AntdApp, ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import type { ReactNode } from 'react'

/** 全站统一的 antd 主题：延续原有靛蓝主色与圆角风格 */
const theme = {
  token: {
    colorPrimary: '#4f46e5',
    borderRadius: 10,
  },
}

/** ConfigProvider（中文 + 主题）+ App（message 等反馈 API 的上下文） */
export default function AntdProvider({ children }: { children: ReactNode }) {
  return (
    <ConfigProvider locale={zhCN} theme={theme}>
      <AntdApp>{children}</AntdApp>
    </ConfigProvider>
  )
}
