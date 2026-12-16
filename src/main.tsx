import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { captureInstallPrompt } from './ui/install'
import { keepAppUpdated } from './ui/updates'
import { trackVisualViewport } from './ui/viewport'

captureInstallPrompt()
trackVisualViewport()
keepAppUpdated()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
