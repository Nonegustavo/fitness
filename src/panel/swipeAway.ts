import { useEffect, useEffectEvent, type RefObject } from 'react'
import { COMMIT_SHARE, FLICK, lockOf, velocityOf, type Sample } from '../components/swipe'
import type { PanelSide } from './native'

/** A flick shorter than this is a tap that slipped, not a swipe. */
const MIN_FLICK_PX = 16

/**
 * Whether a released drag sends the sheet away. `offset` is how far it was pushed toward its edge and
 * `velocity` how fast it was let go that way (px/ms): a flick goes by its direction, a slow release by
 * how far it got.
 */
export function swipesAway(offset: number, velocity: number, width: number): boolean {
  if (offset <= 0) return false
  if (Math.abs(velocity) >= FLICK && offset >= MIN_FLICK_PX) return velocity > 0
  return offset >= width * COMMIT_SHARE
}

/** What takes a sideways drag itself: fields, rows that delete, charts, and whatever scrolls sideways. */
const OWNS_SWIPE = 'input, textarea, select, [contenteditable], [data-swipe-row], [data-no-swipe], [_echarts_instance_]'

function ownsSwipe(target: EventTarget | null, sheet: HTMLElement): boolean {
  if (!(target instanceof Element)) return true
  if (document.querySelector('[role="dialog"]')) return true
  if (target.closest(OWNS_SWIPE)) return true
  for (let element: Element | null = target; element && element !== sheet; element = element.parentElement) {
    const { overflowX } = getComputedStyle(element)
    if ((overflowX === 'auto' || overflowX === 'scroll') && element.scrollWidth > element.clientWidth) return true
  }
  return false
}

interface Drag {
  pointer: number
  x0: number
  y0: number
  locked: boolean
  width: number
  offset: number
  samples: Sample[]
}

/**
 * The sheet goes back the way it came: pushed toward its edge it follows the finger (the screen behind
 * showing through more and more), and let go past a third of its width, or flicked, it leaves. Up and
 * down still scroll. While `enabled` is false (the panel being edited, with rows to drag) nothing here
 * takes the finger.
 */
export function useSwipeAway(
  sheet: RefObject<HTMLElement | null>,
  backdrop: RefObject<HTMLElement | null>,
  side: PanelSide,
  enabled: boolean,
  /** Sends the sheet away; called with the sheet still where the finger left it. */
  onAway: () => void,
) {
  const away = useEffectEvent(onAway)
  useEffect(() => {
    const element = sheet.current
    if (!element || !enabled) return
    /** 1 when the sheet's edge is to the right: a drag to the right pushes it away. */
    const toward = side === 'right' ? 1 : -1
    let drag: Drag | undefined
    let swallowUntil = 0

    const place = (offset: number, width: number) => {
      element.style.transition = 'none'
      element.style.translate = `${toward * offset}px 0`
      if (backdrop.current) {
        backdrop.current.style.transition = 'none'
        backdrop.current.style.opacity = String(1 - offset / width)
      }
    }
    /** Back to what the classes say: from where the finger left it, the sheet slides there. */
    const release = () => {
      element.style.transition = ''
      element.style.translate = ''
      if (backdrop.current) {
        backdrop.current.style.transition = ''
        backdrop.current.style.opacity = ''
      }
    }

    const down = (event: PointerEvent) => {
      if (!event.isPrimary || event.pointerType === 'mouse' || ownsSwipe(event.target, element)) return
      drag = { pointer: event.pointerId, x0: event.clientX, y0: event.clientY, locked: false, width: 0, offset: 0, samples: [] }
    }
    const move = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointer) return
      if (!drag.locked) {
        const dx = event.clientX - drag.x0
        const lock = lockOf(dx, event.clientY - drag.y0)
        if (!lock) return
        // A scroll, or a drag toward the middle of the screen: not ours.
        if (lock === 'y' || dx * toward < 0) {
          drag = undefined
          return
        }
        drag.locked = true
        // From here on the sheet moves with the finger, without jumping by the slop.
        drag.x0 = event.clientX
        drag.width = element.getBoundingClientRect().width
        try {
          element.setPointerCapture(drag.pointer)
        } catch {
          // The pointer is gone already; its release still arrives.
        }
      }
      drag.offset = Math.max(0, Math.min(drag.width, (event.clientX - drag.x0) * toward))
      place(drag.offset, drag.width)
      drag.samples.push({ t: event.timeStamp, x: drag.offset })
      if (drag.samples.length > 12) drag.samples.shift()
    }
    const end = (event: PointerEvent, cancelled: boolean) => {
      if (!drag || event.pointerId !== drag.pointer) return
      const ended = drag
      drag = undefined
      if (!ended.locked) return
      swallowUntil = event.timeStamp + 300
      if (!cancelled && swipesAway(ended.offset, velocityOf(ended.samples, event.timeStamp), ended.width)) away()
      release()
    }
    const up = (event: PointerEvent) => end(event, false)
    const cancel = (event: PointerEvent) => end(event, true)
    const lost = (event: PointerEvent) => event.target === element && end(event, true)
    // A drag ends with a click on whatever was under the finger; that click is swallowed.
    const click = (event: Event) => {
      if (event.timeStamp > swallowUntil) return
      swallowUntil = 0
      event.preventDefault()
      event.stopPropagation()
    }
    // A sideways drag is ours to the end: left to the browser, it could turn into a scroll halfway.
    const touchMove = (event: Event) => {
      if (drag?.locked && event.cancelable) event.preventDefault()
    }

    element.addEventListener('pointerdown', down)
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerup', up)
    element.addEventListener('pointercancel', cancel)
    element.addEventListener('lostpointercapture', lost)
    element.addEventListener('click', click, true)
    element.addEventListener('touchmove', touchMove, { passive: false })
    return () => {
      element.removeEventListener('pointerdown', down)
      element.removeEventListener('pointermove', move)
      element.removeEventListener('pointerup', up)
      element.removeEventListener('pointercancel', cancel)
      element.removeEventListener('lostpointercapture', lost)
      element.removeEventListener('click', click, true)
      element.removeEventListener('touchmove', touchMove)
      if (drag?.locked) release()
    }
  }, [sheet, backdrop, side, enabled])
}
