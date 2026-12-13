import { Capacitor, registerPlugin } from '@capacitor/core'
import { useSyncExternalStore } from 'react'
import { onScreenChange, wokenUp } from '../lib/screen'

/**
 * The background sync of the Android app. A native service (BackgroundService.kt) keeps the app alive
 * after it leaves the screen and wakes its page every 5 minutes, so the web app's own work keeps going: it
 * sends what is still on the phone and brings what changed elsewhere, and Claude reads fresh data without
 * the app being opened. Without the service, the phone freezes the app seconds after it leaves the screen;
 * without the wakes, the WebView suspends the page a minute later, and no timer here fires.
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
  /** The work the page was woken for is done: it can be suspended, and the phone can sleep. */
  rest(): Promise<void>
}

export const Background = registerPlugin<BackgroundPlugin>('Background')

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

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useBackgroundStatus = (): BackgroundStatus | undefined => useSyncExternalStore(subscribe, () => status)

type Job = () => Promise<unknown>
const jobs: Job[] = []

/**
 * Work for each time the service wakes the page, every 5 minutes with the app off the screen. The jobs run
 * in the order they were added (the starts in main.tsx: the sync goes first), and each decides whether it
 * is its time by the clock, not by a timer: timers stand still while the page is suspended.
 */
export function onWake(job: Job): void {
  jobs.push(job)
}

/** After the jobs, the time for what they set off: sending what came in, NoneTask's agenda. */
const SETTLE_MS = 5_000

/** The jobs, one after the other: one that fails keeps its own error and doesn't take the next ones with it. */
async function wake(): Promise<void> {
  for (const job of jobs) {
    try {
      await job()
    } catch (error) {
      console.warn('Trabalho em segundo plano', error)
    }
  }
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
  await Background.rest().catch(() => undefined)
}

/** Keeps the status current (the service starts as the app comes back) and does the work of each wake. */
export function startBackground(): void {
  if (!backgroundSupported()) return
  void refreshBackground()
  // The service starts in onResume, a moment after the page is shown.
  onScreenChange((on) => setTimeout(() => void refreshBackground(), on ? 1_000 : 0))
  document.addEventListener('visibilitychange', () => {
    if (wokenUp()) void wake()
  })
}
