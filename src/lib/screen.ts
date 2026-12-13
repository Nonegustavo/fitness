/**
 * Whether the user has the app on the screen. In the Android app the page's own visibility doesn't tell:
 * to work in the background, the hidden page is woken every few minutes (BackgroundService.kt), and while
 * awake it reads as visible, with nobody looking. What depends on the user being there asks here, instead
 * of `visibilityState` and `visibilitychange`; the work for those moments goes in `onWake`
 * (src/sync/background.ts).
 */

declare global {
  /** The Android app's answer (BackgroundPlugin.kt). Absent in the browser and in an APK that doesn't wake the page. */
  var fitnessScreen: { isOn(): boolean } | undefined
}

/** Without the native side, the page's visibility is the whole truth. */
const appOnScreen = (): boolean => globalThis.fitnessScreen?.isOn() ?? true

export const onScreen = (): boolean => document.visibilityState === 'visible' && appOnScreen()

/** The page was woken to work, with the app off the screen. */
export const wokenUp = (): boolean => document.visibilityState === 'visible' && !appOnScreen()

/** Calls the listener when the app comes to the screen and when it leaves it, never when the page is only woken. */
export function onScreenChange(listener: (on: boolean) => void): void {
  let last = onScreen()
  const check = () => {
    const now = onScreen()
    if (now === last) return
    last = now
    listener(now)
  }
  document.addEventListener('visibilitychange', check)
  // Back while the page was awake: it was visible already, so only Capacitor's event tells.
  document.addEventListener('resume', check)
}

/**
 * Capacitor's "resume": the app came back. The WebView sends an event with the same name when a suspended
 * page goes on, also to one that was only woken.
 */
export function onAppResume(listener: () => void): void {
  document.addEventListener('resume', () => {
    if (appOnScreen()) listener()
  })
}
