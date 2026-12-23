/**
 * What scrolls. On the phone the screen's content scrolls on its own (`data-scroller`), between the bars at the
 * top and at the bottom, so reaching its end bounces the content alone and never the whole page. On the computer
 * the page itself scrolls, as always. Whoever moves or reads the scroll asks here for the right one.
 */

/** The part of the screen that scrolls on its own, on the phone; undefined where the page scrolls. */
export function ownScroller(): HTMLElement | undefined {
  // A screen on its way in or out: the last one on the page is the one coming.
  const all = document.querySelectorAll<HTMLElement>('[data-scroller]')
  const element = all[all.length - 1]
  if (!element) return undefined
  const { overflowY } = getComputedStyle(element)
  return overflowY === 'auto' || overflowY === 'scroll' ? element : undefined
}

/** The element whose scroll is the screen's. */
export const screenScroller = (): HTMLElement => ownScroller() ?? (document.scrollingElement as HTMLElement | null) ?? document.documentElement

/** How far down the screen is. */
export const scrollTop = (): number => screenScroller().scrollTop

/** Puts the screen `top` px down. */
export function scrollScreen(top: number, behavior: ScrollBehavior = 'auto'): void {
  screenScroller().scrollTo({ top, behavior })
}

/** The classes of an element that scrolls the screen on the phone (with `data-scroller` on it). */
export const SCROLLER = 'max-lg:min-h-0 max-lg:flex-1 max-lg:touch-pan-y max-lg:touch-pinch-zoom max-lg:overflow-x-hidden max-lg:overflow-y-auto max-lg:overscroll-contain'
