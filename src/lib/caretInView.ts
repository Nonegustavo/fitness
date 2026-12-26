/**
 * Keeps the cursor in sight when the phone's keyboard comes up. The page shrinks above the keyboard,
 * but the line being written can end up under it, or under a bar fixed at the bottom of the screen.
 * When the keyboard shows (the screen gets shorter) or a field takes the focus, this finds where the
 * cursor is and scrolls just enough for it to sit above whatever covers the bottom, with a little room.
 */

export type Span = { top: number; bottom: number }

/** Room kept between the cursor and what covers the screen, in px. */
const ROOM = 16

/**
 * How far to scroll (down when positive) so the cursor's line sits between the top and bottom edges
 * of what can be seen. A line below the bottom goes up just above it, without its top going past the
 * top edge; a line above the top comes down just below it; a line already in sight stays.
 */
export function scrollNeeded(caret: Span, top: number, bottom: number, room = ROOM): number {
  if (caret.bottom + room > bottom) {
    const delta = caret.bottom + room - bottom
    return Math.max(0, Math.min(delta, caret.top - top))
  }
  if (caret.top - room < top) return Math.min(0, caret.top - room - top)
  return 0
}

/** Which line of a field's text (from 0, counting line breaks only) holds this position. */
export function lineAt(text: string, position: number): number {
  let lines = 0
  for (let i = 0; i < Math.min(position, text.length); i++) if (text[i] === '\n') lines++
  return lines
}

/** The keyboard's height as a native plugin reports it, where the app has one (0: unknown or hidden). */
let keyboardInset = 0
/** The screen's height with the keyboard down. */
let fullHeight = 0
/** Extra room added under the page so its end can scroll above the keyboard, the page's own, and what holds it. */
let spacer = 0
let ownRoom = 0
let roomOf: HTMLElement | undefined

/** For an app whose native side says how tall the keyboard is: brings the cursor up when it shows. */
export function setKeyboardInset(height: number): void {
  keyboardInset = Math.max(0, height)
  if (keyboardInset > 0) soon()
  else dropSpacer()
}

const isField = (element: Element | null): element is HTMLInputElement | HTMLTextAreaElement =>
  element instanceof HTMLTextAreaElement ||
  (element instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'file', 'color', 'hidden', 'image'].includes(element.type))

const isWritable = (element: Element | null): element is HTMLElement =>
  isField(element) || (element instanceof HTMLElement && element.isContentEditable)

const viewportHeight = () => window.visualViewport?.height ?? window.innerHeight

/** Where the cursor is on the screen, or undefined when nothing is being written. */
function caretSpan(active: HTMLElement): Span | undefined {
  const box = active.getBoundingClientRect()
  if (isField(active)) {
    if (active instanceof HTMLInputElement) return { top: box.top, bottom: box.bottom }
    const style = getComputedStyle(active)
    const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4 || 20
    const top = box.top + (parseFloat(style.paddingTop) || 0) + lineAt(active.value, active.selectionEnd ?? 0) * line - active.scrollTop
    const clamped = Math.min(Math.max(top, box.top), box.bottom - line)
    return { top: clamped, bottom: clamped + line }
  }
  const selection = document.getSelection()
  if (!selection || selection.rangeCount === 0 || !active.contains(selection.focusNode)) return undefined
  const range = document.createRange()
  try {
    range.setStart(selection.focusNode!, selection.focusOffset)
    range.collapse(true)
  } catch {
    return undefined
  }
  const rects = range.getClientRects()
  const rect = rects.length > 0 ? rects[rects.length - 1] : range.getBoundingClientRect()
  if (rect.height > 0) return { top: rect.top, bottom: rect.bottom }
  // An empty line has no box of its own: its element has.
  const node = selection.focusNode
  const element = node instanceof Element ? node : node?.parentElement
  if (!element) return undefined
  const around = element.getBoundingClientRect()
  const line = parseFloat(getComputedStyle(element).lineHeight) || 24
  return { top: around.top, bottom: Math.min(around.bottom, around.top + line) }
}

/** The bar fixed (or stuck) to the screen at this point, if one is there and isn't where the writing is. */
function barAt(x: number, y: number, active: HTMLElement): HTMLElement | undefined {
  let element = document.elementFromPoint(x, y)
  while (element && element !== document.body && element !== document.documentElement) {
    if (element instanceof HTMLElement && !element.contains(active)) {
      const position = getComputedStyle(element).position
      if (position === 'fixed' || position === 'sticky') return element
    }
    element = element.parentElement
  }
  return undefined
}

/** The element that scrolls the writing: the nearest one with its own scroll, or the page. */
function scrollerOf(active: HTMLElement): HTMLElement {
  for (let element = active.parentElement; element && element !== document.body; element = element.parentElement) {
    const overflow = getComputedStyle(element).overflowY
    // The screen's own counts even while its content fits: room can still be made under it.
    if ((overflow === 'auto' || overflow === 'scroll') && (element.scrollHeight > element.clientHeight || element.hasAttribute('data-scroller'))) return element
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement
}

function dropSpacer() {
  if (spacer === 0) return
  spacer = 0
  if (roomOf) roomOf.style.paddingBottom = ''
  roomOf = undefined
}

/** Scrolls the cursor into sight, above the keyboard and any bar over the bottom of the screen. */
export function revealCaret(): void {
  const active = document.activeElement
  if (!isWritable(active)) return
  const caret = caretSpan(active)
  if (!caret) return
  const viewport = window.visualViewport
  let top = viewport?.offsetTop ?? 0
  let bottom = top + viewportHeight()
  // A keyboard that covers the page instead of shrinking it: the native side says how tall it is.
  if (keyboardInset > 0 && fullHeight - window.innerHeight < keyboardInset / 2) bottom = Math.min(bottom, window.innerHeight - keyboardInset)
  const scroller = scrollerOf(active)
  // Where the screen's content scrolls between the bars, those edges are what can be seen.
  const own = scroller.hasAttribute('data-scroller')
  if (own) {
    const area = scroller.getBoundingClientRect()
    top = Math.max(top, area.top)
    bottom = Math.min(bottom, area.bottom)
  }
  const x = Math.min(Math.max(1, active.getBoundingClientRect().left + 8), window.innerWidth - 2)
  // Bars over the bottom (one above the other) and a header over the top. Something fixed that
  // covers half of what's left (a sheet, a dialog) isn't a bar.
  for (let i = 0; i < 3; i++) {
    const bar = barAt(x, bottom - 2, active)
    const edge = bar?.getBoundingClientRect().top
    if (edge === undefined || edge >= bottom - 1 || edge < top + (bottom - top) / 2) break
    bottom = edge
  }
  const header = barAt(x, top + 2, active)
  const headerEdge = header?.getBoundingClientRect().bottom
  if (headerEdge !== undefined && headerEdge > top && headerEdge < caret.top) top = headerEdge

  const delta = scrollNeeded(caret, top, bottom)
  if (delta === 0) return
  const before = scroller.scrollTop
  scroller.scrollTop = before + delta
  const short = delta - (scroller.scrollTop - before)
  // The page ends too soon to scroll that far: room under it, while the keyboard is up.
  if (short > 1 && (own || scroller === document.scrollingElement)) {
    const holder = own ? scroller : document.body
    if (roomOf !== holder) dropSpacer()
    if (spacer === 0) ownRoom = parseFloat(getComputedStyle(holder).paddingBottom) || 0
    roomOf = holder
    spacer += Math.ceil(short)
    holder.style.paddingBottom = `${ownRoom + spacer}px`
    scroller.scrollTop = before + delta
  }
}

let timers: ReturnType<typeof setTimeout>[] = []
/** Again a few times while the keyboard slides up and the page settles. */
function soon() {
  for (const timer of timers) clearTimeout(timer)
  timers = [0, 150, 400].map((wait) => setTimeout(revealCaret, wait))
}

/** Starts watching for the keyboard. */
export function startCaretInView(): void {
  if (typeof window === 'undefined') return
  fullHeight = window.innerHeight
  let last = viewportHeight()
  const resized = () => {
    const height = viewportHeight()
    if (height < last - 80) soon()
    // The keyboard went down: the room under the page goes too.
    else if (height > last + 80) dropSpacer()
    last = height
    if (window.innerHeight > fullHeight) fullHeight = window.innerHeight
  }
  window.visualViewport?.addEventListener('resize', resized)
  window.addEventListener('resize', resized)
  document.addEventListener('focusin', (event) => {
    if (isWritable(event.target as Element | null)) soon()
  })
  document.addEventListener('focusout', () => {
    setTimeout(() => {
      if (!isWritable(document.activeElement)) dropSpacer()
    }, 300)
  })
}
