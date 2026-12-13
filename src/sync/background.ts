import { Capacitor, registerPlugin } from '@capacitor/core'
import { useSyncExternalStore } from 'react'

/**
 * The background sync of the Android app. A native service (BackgroundService.kt) keeps the app alive
 * after it leaves the screen, so the web app's own work keeps going: it sends what is still on the phone
 * and brings what changed elsewhere, and Claude reads fresh data without the app being opened. Without
 * the service, the phone freezes the app seconds after it leaves the screen, and nothing here runs.
 */
export interface BackgroundStatus {
  /** On unless turned off in Ajustes. */
  enabled: boolean
  /** The service is keeping the app alive now. */
  running: boolean
  /** Android won't hold the app back to save battery. */
  batteryUnrestricted: boolean
  /** A Xiaomi (HyperOS), which also needs Início automático. */
  xiaomi: boolean
}

interface BackgroundPlugin {
  status(): Promise<BackgroundStatus>
  setEnabled(options: { enabled: boolean }): Promise<BackgroundStatus>
  askBatteryExemption(): Promise<void>
  openAppSettings(): Promise<void>
}

export const Background = registerPlugin<BackgroundPlugin>('Background')

/** How often the app, hidden and kept alive, syncs: often enough for Claude, easy on the battery. */
export const HIDDEN_SYNC_EVERY_MS = 5 * 60_000

/** Whether a hidden app kept alive should sync now (visible apps keep their own rhythm). */
export function hiddenSyncDue(now: number, lastHiddenSync: number, keptAlive: boolean): boolean {
  return keptAlive && now - lastHiddenSync >= HIDDEN_SYNC_EVERY_MS
}

/** Only in an APK that has the service: older ones don't, and the page then works as before. */
export const backgroundSupported = (): boolean =>
  Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('Background')

let status: BackgroundStatus | undefined
const listeners = new Set<() => void>()

function setStatus(next: BackgroundStatus | undefined) {
  status = next
  for (const listener of listeners) listener()
}

/** Asks the native side how things stand. */
export async function refreshBackground(): Promise<BackgroundStatus | undefined> {
  if (!backgroundSupported()) return undefined
  try {
    setStatus(await Background.status())
  } catch {
    setStatus(undefined)
  }
  return status
}

/** Turns the background sync on or off (the service starts or stops at once). */
export async function setBackgroundEnabled(enabled: boolean): Promise<void> {
  if (!backgroundSupported()) return
  setStatus(await Background.setEnabled({ enabled }))
}

/** The service is keeping this app alive. */
export const keptAlive = (): boolean => !!status?.enabled && !!status.running

/** The app may do its periodic work now: on screen, or kept alive in the background. */
export const awake = (): boolean => document.visibilityState === 'visible' || keptAlive()

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useBackgroundStatus = (): BackgroundStatus | undefined => useSyncExternalStore(subscribe, () => status)

/** Keeps the status current: when the app starts, leaves and comes back (the service starts as it comes back). */
export function startBackground(): void {
  if (!backgroundSupported()) return
  void refreshBackground()
  document.addEventListener('visibilitychange', () => {
    // The service starts in onResume, a moment after the page is shown.
    setTimeout(() => void refreshBackground(), document.visibilityState === 'visible' ? 1_000 : 0)
  })
}
