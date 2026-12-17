import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import ConsoleApp from './ConsoleApp'
import './console.css'
import AntdProvider from '../antdProvider.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AntdProvider>
      <ConsoleApp />
    </AntdProvider>
  </StrictMode>,
)
