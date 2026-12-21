import { useSyncExternalStore, type ReactNode } from 'react'
import { reducedMotion } from '../lib/motion'

export interface ToastOptions {
  message: string
  action?: { label: string; onClick: () => void }
}

interface ToastData extends ToastOptions {
  key: number
  /** On its way out: still drawn, lifting away, and no longer one of the toasts on screen. */
  leaving?: boolean
}

export type ShowToast = (toast: ToastOptions) => void

/** How many stay on screen: one more pushes the oldest out. */
export const MAX_TOASTS = 3
const PLAIN_MS = 4000
/** One with a button ("Desfazer") has to be read and reached: it stays longer. */
const ACTION_MS = 6000
/** How long one takes to go: the time of its lift (the `lift` keyframes) and of its row closing up. */
const LEAVE_MS = 200

// Kept outside React, so a toast can also come from code that isn't a component (a failed save caught
// in main.tsx) and so one deletion's "Desfazer" isn't replaced by the next toast.
let toasts: ToastData[] = []
let nextKey = 1
const timers = new Map<number, ReturnType<typeof setTimeout>>()
const listeners = new Set<() => void>()

function set(next: ToastData[]) {
  for (const { key } of toasts) {
    if (next.some((toast) => toast.key === key)) continue
    clearTimeout(timers.get(key))
    timers.delete(key)
  }
  toasts = next
  for (const listener of listeners) listener()
}

const drop = (key: number) => set(toasts.filter((toast) => toast.key !== key))

/** Sends a toast away: it lifts and fades, the ones under it gliding into its place, and then it is gone. */
function dismiss(key: number) {
  const toast = toasts.find((shown) => shown.key === key)
  if (!toast || toast.leaving) return
  if (reducedMotion()) return drop(key)
  clearTimeout(timers.get(key))
  timers.set(
    key,
    setTimeout(() => drop(key), LEAVE_MS),
  )
  set(toasts.map((shown) => (shown.key === key ? { ...shown, leaving: true } : shown)))
}

/** The toasts after one more comes in: the same plain message again takes the place of the first. */
export function withToast<T extends ToastOptions>(shown: T[], next: T, max = MAX_TOASTS): T[] {
  const others = next.action ? shown : shown.filter((toast) => toast.action || toast.message !== next.message)
  return [...others, next].slice(-max)
}

/** Shows a toast, from anywhere; it goes away by itself. */
export const showToast: ShowToast = (toast) => {
  const key = nextKey++
  // The ones on their way out aren't on screen any more: they neither count nor are pushed out, and keep their place.
  const staying = withToast(
    toasts.filter((shown) => !shown.leaving),
    { ...toast, key },
  )
  set([...toasts.filter((shown) => shown.leaving || staying.includes(shown)), staying[staying.length - 1]])
  timers.set(
    key,
    setTimeout(() => dismiss(key), toast.action ? ACTION_MS : PLAIN_MS),
  )
}

/** For components: the same `showToast`, kept as a hook so the screens read as before. */
export const useToast = (): ShowToast => showToast

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const shown = useSyncExternalStore(subscribe, () => toasts)
  return (
    <>
      {children}
      {/* At the top, so they never cover the rest timer or the bottom navigation; taps pass between them. */}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-4 top-[max(env(safe-area-inset-top),var(--panel-top,0px),0.75rem)] z-[60] mx-auto flex max-w-sm flex-col gap-2"
      >
        {shown.map((toast) => (
          // The row closes up as its toast goes, so the ones under it glide into its place instead of jumping there.
          <div
            key={toast.key}
            inert={toast.leaving}
            className={`grid transition-[grid-template-rows,margin] duration-200 ease-out ${toast.leaving ? '-mt-2 grid-rows-[0fr]' : 'grid-rows-[1fr]'}`}
          >
            <div className="min-h-0">
              <div
                className={`pointer-events-auto flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink shadow-lg shadow-black/40 light:shadow-black/10 ${toast.leaving ? 'animate-lift' : 'animate-drop'}`}
              >
                <span>{toast.message}</span>
                {toast.action && (
                  <button
                    type="button"
                    className="shrink-0 font-semibold text-accent-ink"
                    onClick={() => {
                      toast.action?.onClick()
                      dismiss(toast.key)
                    }}
                  >
                    {toast.action.label}
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}
