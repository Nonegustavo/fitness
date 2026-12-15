import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { storedValue } from '../lib/stored'

/**
 * NoneTask's page in the tasks widget keeps every line of text one square of its grid apart, as NoneTask
 * does (src/components/gridLines.ts and gridSnap.ts there). Android's WebView can scale a line height given
 * in px with the phone's text size (25px came out for 28px asked), so this measures what a line of a known
 * height really comes to and asks for the inverse in --bj-line-fix.
 */
export function startLineFix(root: HTMLElement = document.documentElement) {
  if (typeof document === 'undefined' || !document.body) return
  const measure = () => {
    const probe = document.createElement('div')
    probe.setAttribute('aria-hidden', 'true')
    probe.style.cssText = 'position:absolute;visibility:hidden;left:-9999px;top:0;line-height:280px;font-size:16px;margin:0;padding:0;border:0'
    probe.textContent = 'x'
    document.body.appendChild(probe)
    const height = probe.getBoundingClientRect().height
    probe.remove()
    root.style.setProperty('--bj-line-fix', String(lineFix(height, 280)))
  }
  measure()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') measure()
  })
}

/** What to multiply a line height by so that it comes out as asked; 1 when it already does. */
export function lineFix(measured: number, asked: number): number {
  if (!(measured > 0) || !(asked > 0)) return 1
  const factor = measured / asked
  if (Math.abs(measured - asked) <= 1 || factor < 0.5 || factor > 2) return 1
  return Number((1 / factor).toFixed(4))
}

/** Keeps a line of the page a whole number of squares tall, so a long one doesn't pull the lines under it off the dots. */
export function useRowSnap<T extends HTMLElement, C extends HTMLElement>() {
  const row = useRef<T>(null)
  const content = useRef<C>(null)
  useLayoutEffect(() => {
    const rowEl = row.current
    const contentEl = content.current
    if (!rowEl || !contentEl || typeof ResizeObserver === 'undefined') return
    const snap = () => {
      const g = parseFloat(getComputedStyle(rowEl).getPropertyValue('--bj-g')) || 28
      const rows = Math.max(1, Math.ceil(contentEl.getBoundingClientRect().height / g - 0.04))
      const next = `${rows * g}px`
      if (rowEl.style.minHeight !== next) rowEl.style.minHeight = next
    }
    snap()
    const observer = new ResizeObserver(snap)
    observer.observe(contentEl)
    return () => observer.disconnect()
  }, [])
  return { row, content }
}

const listeners = new Set<() => void>()
const changed = () => {
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Done tasks and events left off the tasks widget. On this phone only, like the folded widgets. */
const hidden = storedValue<boolean>('fitness.painelOcultarConcluidas', changed)

export const useHideDone = (): boolean => useSyncExternalStore(subscribe, () => hidden.get() === true)

export function setHideDone(hide: boolean): void {
  hidden.set(hide)
  changed()
}
