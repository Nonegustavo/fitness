// First of all: it may have to put the address back before the router (in App) reads it.
import './ota/early'
// Then Claude's sign-in, which Supabase Auth sends to the site's address with ?authorization_id=…
import './features/connector/early'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { startCaretInView } from './lib/caretInView'
import { hearPanelChanges } from './db/events'
import { startDailyInsights } from './features/analysis/daily'
import { startDaySummaries } from './features/analysis/daySummary'
import { startAgendaShare } from './features/calendar/share'
import { startPhotoUploads } from './features/food/photos'
import { startGarminSync } from './features/garmin/sync'
import { startHealthConnectSync } from './features/healthconnect/sync'
import { startNotifications } from './features/notifications/native'
import { startWidgetSync } from './features/widget/sync'
import { watchFailures } from './lib/failures'
import { bundleStarted, switchBundle } from './ota/boot'
import { startBackground } from './sync/background'
import { startSync } from './sync/controller'
// As fontes da identidade (Folhas 2), servidas pelo próprio app: funcionam sem internet e no Android.
import '@fontsource-variable/inter/wght.css'
import '@fontsource/barlow-condensed/500.css'
import '@fontsource/barlow-condensed/600.css'
import '@fontsource/barlow-condensed/700.css'
import './index.css'

async function boot() {
  // In the Android app, a newer version already downloaded takes over here: the page reloads into it,
  // and this one starts nothing (no sync begun, no notification scheduled twice). Whatever goes wrong
  // with that, the app opens.
  if (await switchBundle().catch(() => false)) return

  watchFailures()
  hearPanelChanges()
  startBackground()
  startSync()
  // The line being written stays in sight when the keyboard comes up.
  startCaretInView()
  startGarminSync()
  startHealthConnectSync()
  startNotifications()
  startWidgetSync()
  startPhotoUploads()
  startDailyInsights()
  startDaySummaries()
  startAgendaShare()
  // All data lives in IndexedDB first; ask the browser not to evict it under storage pressure.
  void navigator.storage?.persist?.()

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
  bundleStarted()
}

void boot()
