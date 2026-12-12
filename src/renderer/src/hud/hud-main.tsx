import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../styles/tokens.css'
import '../styles/base.css'
import '../styles/poe-chrome.css'
import '../styles/hud.css'
import '../styles/inlays.css'
import { Hud } from './Hud'

const rootEl = document.getElementById('root')
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <Hud />
    </StrictMode>
  )
}
