import { ChevronDown } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { IconTile, ToneContext } from '../components/tone'
import { cx } from '../components/ui'
import { setFolded, useFolded } from './folded'
import { widgetInfo, type WidgetId } from './widgets'

/** A widget of the side panel: a title that folds and unfolds it, with a word on how it stands, and its body. */
export function Widget({
  id,
  summary,
  folded: whenFolded,
  children,
}: {
  id: WidgetId
  summary?: ReactNode
  /** In the summary's place while it's folded: what the body would show. */
  folded?: ReactNode
  children: ReactNode
}) {
  const { label, icon, tone } = widgetInfo(id)
  const folded = useFolded(id)
  return (
    <ToneContext value={tone}>
      <section data-tone={tone} data-widget={id} aria-label={label} className="rounded-2xl border border-line bg-surface">
        <h2>
          <button
            type="button"
            aria-expanded={!folded}
            onClick={() => setFolded(id, !folded)}
            className="flex min-h-13 w-full items-center gap-2 rounded-2xl px-4 py-2 text-left active:bg-surface-2"
          >
            <IconTile icon={icon} tone={tone} />
            <span className="shrink-0 text-sm font-semibold text-ink-2">{label}</span>
            <span className="min-w-0 flex-1 truncate text-right text-xs text-muted tabular-nums">
              {(folded && whenFolded) || summary}
            </span>
            <ChevronDown
              aria-hidden
              size={18}
              className={cx('shrink-0 text-muted transition-transform duration-200 motion-reduce:transition-none', !folded && 'rotate-180')}
            />
          </button>
        </h2>
        <Fold open={!folded}>
          <div className="px-4 pt-1 pb-4">{children}</div>
        </Fold>
      </section>
    </ToneContext>
  )
}

const FOLD_MS = 200

/** Grows and shrinks to its content's height; folded, the content isn't there at all. */
function Fold({ open, children }: { open: boolean; children: ReactNode }) {
  const [kept, setKept] = useState(open)
  const [tall, setTall] = useState(open)
  useEffect(() => {
    if (open) {
      setKept(true)
      // Two frames: the content has to be there, at no height, before it grows.
      let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => setTall(true))))
      return () => cancelAnimationFrame(frame)
    }
    setTall(false)
    const timer = setTimeout(() => setKept(false), FOLD_MS)
    return () => clearTimeout(timer)
  }, [open])
  if (!open && !kept) return null
  return (
    <div
      inert={!open}
      className={cx(
        'grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
        open && tall ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
      )}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  )
}
