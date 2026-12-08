import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import AdminApp from './AdminApp'
import './admin.css'
import AntdProvider from '../antdProvider.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AntdProvider>
      <AdminApp />
    </AntdProvider>
  </StrictMode>,
)
