import { useRef, type PointerEvent, type RefObject } from 'react'
import { reducedMotion } from '../lib/motion'

/**
 * How a sheet (Modal) leaves the screen, and how it follows a finger that pulls it down by its top.
 *
 * React takes a closed sheet off the page at once, whoever closed it and however it was put there (an `open`
 * that turned false, a sheet only rendered while it is needed). What is seen leaving is a copy of it, taken
 * while it was still whole and left on the page for a moment: nothing in the copy answers, is read aloud or
 * counts as an open sheet, and the screen under it is already the one in use.
 */

const LEAVE_MS = 180
const SETTLE_MS = 200
const EASE_OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
/** How far down a sheet goes as it fades: as far as it came up (the `sheet` keyframes). */
const LEAVE_PX = 32

/** How far down the finger goes before the sheet follows it. */
const PULL_SLOP = 6
/** Let go past this share of its height, or going down this fast (px/ms), the sheet closes; short of both it goes back up. */
const PULL_CLOSES = 0.25
const FLING_CLOSES = 0.5
/** How much of the veil is gone with the sheet pulled all the way down. */
const VEIL_GIVES = 0.7
/** How long whoever opened the sheet has to take it off the page, before a pull that closed it is taken back. */
const KEPT_MS = 150

interface Pulled {
  /** How far down the finger left the sheet, in px. */
  y: number
  /** How fast it was going down then, in px/ms. */
  speed: number
}

/** The sheets on the page and the copies still leaving it, by the order they opened in: the later, the further up. */
const layers = new Map<HTMLElement, number>()
let opened = 0
/** The sheets a pull has just closed: their copies go on down from where the finger left them. */
const pulled = new WeakMap<HTMLElement, Pulled>()

/** What a copy of the page doesn't carry: a picture already loaded, what was typed or chosen in a field. */
const KEPT = 'img, input, select, textarea'

interface Copy {
  layer: HTMLElement
  /** What the copy takes from the sheet itself once that is off the page, each with the copy of it that gives way. */
  kept: [from: Element, copy: Element][]
  /** What was scrolled in the sheet: which element (its place among all of them) and where to. */
  scrolled: [index: number, left: number, top: number][]
}

/** A copy of a sheet's layer (the veil and the sheet) as it looks now, for the page: it shows, and that is all. */
function copyOf(layer: HTMLElement): Copy {
  const copy = layer.cloneNode(true) as HTMLElement
  copy.inert = true
  copy.setAttribute('aria-hidden', 'true')
  copy.setAttribute('data-leaving', '')
  // Back, the pagers and the gestures ask the page for a `role="dialog"` to know a sheet is open: this isn't one.
  const sheet = copy.querySelector('[role="dialog"]')
  sheet?.removeAttribute('role')
  sheet?.removeAttribute('aria-modal')
  // A canvas (a chart) is copied blank: what was drawn on it is drawn again.
  const drawn = layer.querySelectorAll('canvas')
  copy.querySelectorAll('canvas').forEach((canvas, index) => {
    try {
      canvas.getContext('2d')?.drawImage(drawn[index], 0, 0)
    } catch {
      // A canvas with no size has nothing drawn on it.
    }
  })
  const from = layer.querySelectorAll(KEPT)
  const kept: Copy['kept'] = [...copy.querySelectorAll(KEPT)].map((element, index) => [from[index], element])
  const scrolled: Copy['scrolled'] = []
  layer.querySelectorAll('*').forEach((element, index) => {
    if (element.scrollTop || element.scrollLeft) scrolled.push([index, element.scrollLeft, element.scrollTop])
  })
  return { layer: copy, kept, scrolled }
}

/** Puts the copy where its sheet was and takes it away: fading as it sinks a little, or on down when it was pulled. */
function leave({ layer, kept, scrolled }: Copy, order: number, pull: Pulled | undefined) {
  const veil = layer.firstElementChild as HTMLElement | null
  const sheet = layer.lastElementChild as HTMLElement | null
  if (!veil || !sheet || veil === sheet) return
  // React is done with the sheet: its pictures and fields can go on in the copy, as they were.
  for (const [from, element] of kept) element.replaceWith(from)
  // Under what opened after its sheet (a sheet that takes its place, say), over the rest.
  let above: HTMLElement | null = null
  let aboveOrder = Infinity
  for (const [other, at] of layers) {
    if (at > order && at < aboveOrder && other.isConnected) {
      above = other
      aboveOrder = at
    }
  }
  ;(above?.parentNode ?? document.body).insertBefore(layer, above)
  layers.set(layer, order)
  const all = layer.querySelectorAll('*')
  for (const [index, left, top] of scrolled) all[index]?.scrollTo(left, top)

  const done = () => {
    layer.remove()
    layers.delete(layer)
  }
  try {
    const from = pull?.y ?? 0
    const far = pull ? Math.max(sheet.getBoundingClientRect().height - from, LEAVE_PX) : LEAVE_PX
    // A sheet let go on its way down keeps about that pace; one closed where it stood eases away.
    const duration = pull ? Math.min(Math.max(far / Math.max(pull.speed, 1), 120), 240) : LEAVE_MS
    const moves = [
      veil.animate({ opacity: [getComputedStyle(veil).opacity, '0'] }, { duration, easing: 'ease-out', fill: 'forwards' }),
      sheet.animate(
        { transform: [`translateY(${from}px)`, `translateY(${from + far}px)`], ...(!pull && { opacity: ['1', '0'] }) },
        { duration, easing: pull ? EASE_OUT : 'ease-in', fill: 'forwards' },
      ),
    ]
    void Promise.allSettled(moves.map((move) => move.finished)).then(done)
  } catch {
    done()
  }
}

/**
 * Called with a sheet's layer once it is on the page. What it returns is to be called as React is about to take
 * the sheet off the page, while all of it is still there as the user left it: by the cleanup of an effect of the
 * first component inside the layer, which React runs before it undoes anything else in the sheet.
 */
export function sheetOnPage(layer: HTMLElement): () => void {
  const order = ++opened
  layers.set(layer, order)
  return () => {
    layers.delete(layer)
    if (reducedMotion()) return
    const copy = copyOf(layer)
    // Only once React is done with the page: a cleanup that leaves the sheet there (in development every effect
    // runs twice) isn't a sheet closing.
    queueMicrotask(() => {
      if (!layer.isConnected) leave(copy, order, pulled.get(layer))
    })
  }
}

/** Below this width a sheet sits at the bottom of the screen; from it up (Tailwind's `sm`) it is a dialog in the middle. */
const atBottom = () => !matchMedia('(min-width: 40rem)').matches

/** Puts the sheet `y` px down from its place, the veil fading with it; `ms` glides it there. */
function place(sheet: HTMLElement, y: number, height: number, ms = 0) {
  const veil = sheet.previousElementSibling as HTMLElement | null
  sheet.style.transition = ms > 0 ? `transform ${ms}ms ${EASE_OUT}` : 'none'
  sheet.style.transform = y > 0 ? `translateY(${y}px)` : ''
  if (!veil) return
  veil.style.transition = ms > 0 ? `opacity ${ms}ms ${EASE_OUT}` : 'none'
  veil.style.opacity = y > 0 ? String(1 - VEIL_GIVES * Math.min(y / Math.max(height, 1), 1)) : ''
}

interface Pull {
  pointer: number
  start: number
  height: number
  moving: boolean
  y: number
  at: number
  speed: number
}

/**
 * For the top of a sheet (its handle and title), on a phone: the sheet follows a finger that pulls it down, and
 * closes when let go far or fast enough; otherwise it goes back up. The buttons there still take their taps.
 */
export function useSheetPull(sheet: RefObject<HTMLElement | null>, onClose: () => void) {
  const pull = useRef<Pull | null>(null)

  const end = (event: PointerEvent<HTMLElement>, released: boolean) => {
    const now = pull.current
    const node = sheet.current
    if (!now || now.pointer !== event.pointerId) return
    pull.current = null
    if (!now.moving || !node) return
    const layer = node.parentElement
    // A finger that stopped before lifting isn't throwing the sheet down.
    const speed = event.timeStamp - now.at > 100 ? 0 : now.speed
    const closes = now.y > now.height * PULL_CLOSES || (speed > FLING_CLOSES && now.y > PULL_SLOP * 4)
    if (!released || !layer || !closes) return place(node, 0, now.height, SETTLE_MS)
    pulled.set(layer, { y: now.y, speed })
    onClose()
    // Whoever opened it may keep it open (to ask something first): then it goes back up.
    setTimeout(() => {
      if (!layer.isConnected) return
      pulled.delete(layer)
      place(node, 0, now.height, SETTLE_MS)
    }, KEPT_MS)
  }

  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      const node = sheet.current
      if (!node || event.button !== 0 || !atBottom()) return
      if ((event.target as Element).closest('button, a, input, select, textarea')) return
      pull.current = { pointer: event.pointerId, start: event.clientY, height: node.offsetHeight, moving: false, y: 0, at: event.timeStamp, speed: 0 }
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const now = pull.current
      const node = sheet.current
      if (!now || !node || now.pointer !== event.pointerId) return
      const y = Math.max(0, event.clientY - now.start)
      if (!now.moving) {
        if (y < PULL_SLOP) return
        now.moving = true
        try {
          // Keeps the moves coming when the finger leaves the top of the sheet.
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // The pointer is already gone; the pull still follows the moves that arrive.
        }
      }
      const elapsed = event.timeStamp - now.at
      if (elapsed > 0) now.speed = 0.6 * ((y - now.y) / elapsed) + 0.4 * now.speed
      now.y = y
      now.at = event.timeStamp
      place(node, y, now.height)
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => end(event, true),
    onPointerCancel: (event: PointerEvent<HTMLElement>) => end(event, false),
  }
}
