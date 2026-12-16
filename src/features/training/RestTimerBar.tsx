import { useEffect, useRef } from 'react'
import { Button } from '../../components/ui'
import { formatClock } from '../../lib/format'
import { addRest, alertRestOver, stopRest, useRestCountdown } from './restTimer'

/** Floating countdown between sets, visible on every screen while it runs. */
export function RestTimerBar() {
  const rest = useRestCountdown()
  const timer = rest?.timer
  const over = rest?.leftSec === 0
  const alertedFor = useRef<number | null>(null)

  useEffect(() => {
    if (!timer || !over || alertedFor.current === timer.endsAt) return
    alertedFor.current = timer.endsAt
    alertRestOver()
    const hide = setTimeout(stopRest, 4000)
    return () => clearTimeout(hide)
  }, [timer, over])

  if (!rest) return null
  return (
    <div
      role="timer"
      aria-label="Descanso"
      className="fixed inset-x-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md overflow-hidden rounded-xl border border-line bg-surface shadow-lg shadow-black/40 light:shadow-black/10 lg:right-6 lg:bottom-6 lg:left-auto lg:mx-0 lg:w-96"
    >
      <div className="h-1 bg-accent/20">
        <div className="h-full bg-accent" style={{ width: `${rest.progress * 100}%` }} />
      </div>
      <div className="flex items-center gap-1 px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs text-ink-2">{over ? 'Descanso terminado' : `Descanso · ${rest.timer.label}`}</p>
          <p className="num text-2xl">{over ? 'Próxima série' : formatClock(rest.leftSec)}</p>
        </div>
        {!over && (
          <>
            <Button size="sm" variant="ghost" onClick={() => addRest(-15)}>
              −15s
            </Button>
            <Button size="sm" variant="ghost" onClick={() => addRest(15)}>
              +15s
            </Button>
          </>
        )}
        <Button size="sm" onClick={stopRest}>
          {over ? 'Ok' : 'Pular'}
        </Button>
      </div>
    </div>
  )
}
