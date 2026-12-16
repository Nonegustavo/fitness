/**
 * The side handle's panel (painel.html), in a WebView of its own over the other apps (EdgePanel.kt). It
 * starts none of the app's own work (sync, Garmin, the workout's notification…): the app's page keeps doing
 * that, hearing from here what changed.
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { tellAppOfChanges } from '../db/events'
import { startLineFix } from './gridLines'
import { PanelApp } from './PanelApp'
// As fontes da identidade (Folhas 2), servidas pelo próprio app: funcionam sem internet e no Android.
import '@fontsource-variable/inter/wght.css'
import '@fontsource/barlow-condensed/500.css'
import '@fontsource/barlow-condensed/600.css'
import '@fontsource/barlow-condensed/700.css'
import '../index.css'
import './panel.css'

tellAppOfChanges()
// NoneTask's lines one square apart in the tasks widget, whatever the phone's text size.
startLineFix()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PanelApp />
  </StrictMode>,
)
