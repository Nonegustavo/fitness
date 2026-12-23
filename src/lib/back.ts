import type { createHashRouter } from 'react-router'
import { isAndroidApp } from '../features/healthconnect/plugin'

/**
 * The phone's Back button. It never goes to "the screen before": it closes what is open over the screen; else it
 * goes where the screen's own way back points (the link above its title); else to the first screen; and from the
 * first screen it leaves the app.
 *
 * The Android side asks the page first ("handled": the page did it). Told "none", it goes back in the WebView's
 * history when there is one and only then puts the app away: so, in the Android app, moving between screens
 * replaces the address instead of piling up history, and "none" always leaves.
 */

type Router = Pick<ReturnType<typeof createHashRouter>, 'navigate'> & { state: { location: { pathname: string; search: string } } }

/** What a press of Back does: close what is open, follow the screen's way back, go to the first screen, or leave. */
export type BackStep = 'close' | 'parent' | 'home' | 'leave'

export function backStep(screen: { open: boolean; parent: boolean; pathname: string }): BackStep {
  if (screen.open) return 'close'
  if (screen.pathname === '/') return 'leave'
  return screen.parent ? 'parent' : 'home'
}

/** Set while a press of Back is taking the app to another screen (see `cameBack`). */
let goingBack = false

/** Whether the screen now opening was reached with the phone's Back; asked once per screen. */
export function cameBack(): boolean {
  const was = goingBack
  goingBack = false
  return was
}

/** What closes on Back: a sheet, or something that says so. They all close on Escape, the innermost first. */
const OPEN = '[role="dialog"], [data-closes-on-back]'

const visible = (element: HTMLElement | null): element is HTMLElement => !!element && element.getClientRects().length > 0

/** What the Android app asks before it does anything on Back. */
export function pressBack(router: Router): 'handled' | 'none' {
  const way = document.querySelector<HTMLElement>('a[data-back]')
  const { pathname, search } = router.state.location
  // A second press, quick: the screen left is still drawn while the next one loads, and its way back leads to where
  // the app already is.
  const behind = way?.getAttribute('href')?.replace(/^#/, '') === pathname + search
  const step = backStep({ open: !!document.querySelector(OPEN), parent: visible(way) && !behind, pathname })
  if (step === 'leave') return 'none'
  if (step === 'close') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  else {
    goingBack = true
    setTimeout(() => (goingBack = false), 1000)
    if (step === 'parent') way!.click()
    else void router.navigate('/', { replace: true })
  }
  return 'handled'
}

/** In the Android app, keeps the WebView's history at one entry, whatever opens a screen. */
export function keepOneEntry(router: Router): void {
  const navigate = router.navigate.bind(router) as (to: unknown, options?: object) => Promise<void>
  router.navigate = ((to: unknown, options?: object) =>
    typeof to === 'number' || to === null ? navigate(to) : navigate(to, { ...options, replace: true })) as Router['navigate']
  // A shortcut, the widget or a notification opens a screen by the address (#/...), which adds an entry. Before the
  // router sees it, that entry is undone, and the screen opens in place of the one that was there. (An entry the
  // router made carries its state; one made by the address has none.)
  let asked: string | undefined
  const open = () => {
    if (asked === undefined) return
    const to = asked
    asked = undefined
    void router.navigate(to, { replace: true })
  }
  window.addEventListener(
    'popstate',
    (event) => {
      if (asked !== undefined) {
        event.stopImmediatePropagation()
        open()
      } else if (event.state == null) {
        event.stopImmediatePropagation()
        asked = location.hash.replace(/^#/, '') || '/'
        history.back()
        // Whatever happens to that step back, the screen asked for opens.
        setTimeout(open, 500)
      }
    },
    { capture: true },
  )
}

/** Starts answering the phone's Back; `name` is what the Android side calls. */
export function startBack(router: Router, name: 'nonetaskBack' | 'nonecashBack' | 'fitnessBack'): void {
  ;(window as unknown as Record<string, () => 'handled' | 'none'>)[name] = () => pressBack(router)
  if (isAndroidApp()) keepOneEntry(router)
}
