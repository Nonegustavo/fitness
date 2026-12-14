/**
 * The side handle's panel (painel.html), in a WebView of its own over the other apps (EdgePanel.kt). It
 * starts none of the app's own work (sync, Garmin, notifications…): the app's page keeps doing that, and is
 * woken when the panel closes, so what was logged here goes out.
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PanelApp } from './PanelApp'
import '../index.css'
import './panel.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PanelApp />
  </StrictMode>,
)
