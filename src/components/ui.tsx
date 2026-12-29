import { ChevronLeft, ChevronRight } from 'lucide-react'
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react'
import { Link } from 'react-router'
import { formatClock, parseClock } from '../lib/format'
import { arrowTarget } from './keys'
import { useReveal } from './reveal'
import type { PagerDrag } from './SwipePager'
import { toneColor, ToneContext, type Tone } from './tone'

export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ')
}

export function Page({
  title,
  subtitle,
  back,
  actions,
  tone,
  wide,
  children,
}: {
  title: string
  subtitle?: ReactNode
  /** Link to the parent screen, shown above the title. */
  back?: { to: string; label: string }
  actions?: ReactNode
  tone?: Tone
  /**
   * How much of the computer's window the screen takes. Without it, a column to read, in the middle; `true`, a
   * wider one, with room for two columns of cards (see Columns); `'full'`, all of it, for a screen of cards, which
   * then go on to three and four columns (see Split). The phone doesn't change.
   */
  wide?: boolean | 'full'
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  // The screen eases in whole, once its data is there, instead of card by card.
  const shown = useReveal(ref)
  const page = (
    <div
      ref={ref}
      data-tone={tone}
      className={cx(
        'mx-auto w-full max-w-3xl px-4 pt-[max(env(safe-area-inset-top),1rem)] pb-20 lg:px-10 lg:pt-8 lg:pb-12',
        wide === 'full' ? 'xl:max-w-none' : wide && 'xl:max-w-6xl',
        shown ? 'animate-enter' : 'opacity-0',
      )}
    >
      {back && (
        <Link to={back.to} data-back="" className="hit mb-1 inline-flex items-center gap-0.5 text-sm text-ink-2 hover:text-ink">
          <ChevronLeft size={16} />
          {back.label}
        </Link>
      )}
      {/* As the family's screens (Folhas 2): the title in the big numbers' face, in capitals, the date or the
          detail beside it, the screen's buttons at the right. */}
      <header className="mb-4 flex min-h-11 items-center justify-between gap-3 lg:mb-5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3.5">
          <h1 className="num text-[28px] leading-tight uppercase">{title}</h1>
          {subtitle && <p className="text-sm text-ink-2 first-letter:uppercase">{subtitle}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </header>
      <div className="space-y-4">{children}</div>
    </div>
  )
  return tone ? <ToneContext value={tone}>{page}</ToneContext> : page
}

/**
 * The classes of a screen's columns of cards on the computer. Below the `xl` width, a plain run of cards, in the
 * order they are written; two columns from it; and from the `3xl` width, on a Page that takes the whole window
 * (`wide="full"`), a column for each Stack in sight (a Split lets its own out, one beside the other), all as wide:
 * the cards keep their size and the window gets more of them across. None grows wider than the phone layout's
 * page, so where there are few they stay together in the middle instead of stretching. A Stack with nothing to
 * show takes no room. For a container that isn't a Columns itself: a pager's page takes them as its `className`.
 */
export const COLUMNS =
  'space-y-4 *:bare:hidden xl:grid xl:grid-cols-2 xl:items-start xl:gap-4 xl:space-y-0 3xl:grid-flow-col 3xl:auto-cols-[minmax(0,48rem)] 3xl:grid-cols-none 3xl:justify-center'

/**
 * A screen's columns of cards: Stacks, side by side from the `xl` width up. Below it they come one after the
 * other, so the phone shows the cards in the order they are written, as if this weren't here. On a
 * `wide="full"` Page, a Split in the place of a Stack gives a third and a fourth column on a wider window.
 */
export function Columns({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx(COLUMNS, className)}>{children}</div>
}

/** One column of a Columns: its cards, top to bottom. */
export function Stack({ children, className }: { children: ReactNode; className?: string }) {
  // min-w-0: a grid column grows to fit its content otherwise, and a chart inside would never shrink with the window.
  return <div className={cx('min-w-0 space-y-4', className)}>{children}</div>
}

const SPLIT = { '3xl': '3xl:contents', '4xl': '4xl:contents' }

/**
 * One of the two columns of a Columns that becomes two on a wider window (on a `wide="full"` Page): its Stacks come
 * one after the other (on the phone too, in the order they are written) until the `from` width, and side by side
 * from it. The one that splits first (`3xl`, a 1920 px window) gives the screen its third column; the other
 * (`4xl`, a 2560 px one), the fourth. A Stack with nothing to show (all its cards left out) leaves no gap, and
 * with all of them so, neither does this.
 */
export function Split({ children, from = '4xl' }: { children: ReactNode; from?: '3xl' | '4xl' }) {
  // Not a grid inside a grid: from that width its Stacks are columns of the Columns itself, as wide as the others.
  return <div className={cx('flex min-w-0 flex-col gap-4 *:bare:hidden vacant:hidden', SPLIT[from])}>{children}</div>
}

/**
 * For what stays out of the columns of a `wide="full"` screen (a control above them, the buttons below): a column in
 * the middle, as wide as a screen to read, instead of going from one side of the window to the other.
 */
export const MIDDLE = 'xl:mx-auto xl:w-full xl:max-w-3xl'

/**
 * Set by the "Em foco" carousel: a card fills its page's fixed height, and a body longer than that is
 * cut, fading out at the bottom (no scrolling inside the card).
 */
export const CardFill = createContext(false)

export function Card({
  title,
  action,
  tone,
  children,
  className,
}: {
  title?: ReactNode
  action?: ReactNode
  tone?: Tone
  children: ReactNode
  className?: string
}) {
  const fill = useContext(CardFill)
  const card = (
    <section
      data-tone={tone}
      className={cx('rounded-xl bg-surface p-4 lg:p-5', fill && 'flex h-full flex-col', className)}
    >
      {(title || action) && (
        // A link there (the card's way to its screen) is a word or two: it answers the finger on 44 px.
        <div className="mb-3 flex min-h-8 shrink-0 items-center justify-between gap-2 [&_a]:hit">
          {title && <BlockLabel as="h2">{title}</BlockLabel>}
          {action}
        </div>
      )}
      {fill ? <div className="scroll-fade-y -mx-1 min-h-0 flex-1 overflow-hidden px-1">{children}</div> : children}
    </section>
  )
  // A card of another section (the food card on Hoje) colors its controls, and the sheets they open, its way.
  return tone ? <ToneContext value={tone}>{card}</ToneContext> : card
}

/**
 * The label a block opens with, as in every app of the family (Folhas 2): the app's green dot and the name in
 * capitals.
 */
export function BlockLabel({ as: Tag = 'p', children, className }: { as?: 'p' | 'h2' | 'h3'; children: ReactNode; className?: string }) {
  return (
    <Tag className={cx('flex min-w-0 items-center gap-2 text-xs font-semibold tracking-[0.08em] text-ink-2 uppercase', className)}>
      <span aria-hidden className="size-2 shrink-0 rounded-full bg-accent" />
      <span className="min-w-0">{children}</span>
    </Tag>
  )
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

const variants: Record<Variant, string> = {
  primary: 'bg-accent font-semibold text-on-accent hover:brightness-110',
  secondary: 'border border-line bg-surface text-ink hover:bg-surface-2',
  ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink',
  danger: 'bg-critical font-semibold text-on-critical hover:brightness-110',
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' }) {
  return (
    <button
      type="button"
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-[10px] text-sm font-medium transition active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50',
        size === 'sm' ? 'h-9 px-3' : 'h-11 px-4',
        variants[variant],
        className,
      )}
      {...props}
    />
  )
}

export function IconButton({
  label,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex size-10 shrink-0 items-center justify-center rounded-[10px] text-ink-2 transition hover:bg-surface-2 hover:text-ink active:scale-90 disabled:opacity-40',
        className,
      )}
      {...props}
    />
  )
}

/**
 * Label + control. Use `group` for controls made of buttons (Segmented): a <label>
 * would forward clicks on its text to the first button.
 */
export function Field({
  label,
  hint,
  group,
  children,
}: {
  label: string
  hint?: ReactNode
  group?: boolean
  children: ReactNode
}) {
  const Wrapper = group ? 'div' : 'label'
  return (
    <Wrapper className="block">
      <span className="mb-1 block text-sm font-medium text-ink-2">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </Wrapper>
  )
}

/**
 * How a time typed in a field was read ("= 1:30"), for the field's hint: "130" turning out to be 2:10 is
 * no surprise then. A nudge in red when it can't be read, nothing while the field is empty. `parse`
 * reads the text (as seconds, unless the field has its own reading).
 */
export function clockHint(text: string, parse: (text: string) => number | undefined = parseClock): ReactNode {
  if (!text.trim()) return undefined
  const seconds = parse(text)
  if (seconds === undefined) return <span className="text-critical">use min:seg</span>
  return `= ${formatClock(seconds)}`
}

/** The same, only while the text isn't already written as it reads ("130", not "2:10"): for tight rows. */
export function clockHintIfDifferent(text: string): ReactNode {
  const seconds = parseClock(text)
  return seconds !== undefined && formatClock(seconds) === text.trim() ? undefined : clockHint(text)
}

const inputClass =
  'h-11 w-full min-w-0 rounded-[10px] border border-line bg-plane px-3 text-base text-ink outline-none transition placeholder:text-muted focus:border-accent-ink focus:ring-2 focus:ring-accent/30'

export function TextInput({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cx(inputClass, className)} {...props} />
}

/** Decimal input that accepts a comma, as the Brazilian keyboard types it. */
export function DecimalInput({ className, ...props }: ComponentProps<'input'>) {
  return <input type="text" inputMode="decimal" autoComplete="off" className={cx(inputClass, className)} {...props} />
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cx(inputClass, 'pr-8', className)} {...props} />
}

/** A drag between the pages of a tab bar (PageTabs), for its pill to follow. */
export interface PillFeed<T extends string> {
  subscribe: (listener: (drag: PagerDrag<T>) => void) => () => void
}

const PILL_MS = 220
const PILL_EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'

interface OptionBox {
  x: number
  width: number
}

/**
 * Puts the pill under an option, or part of the way to another (`fraction`, during a drag); `ms`
 * animates it there. Moved by transform; its width follows by size, a small box on its own. The
 * boxes come measured, so a drag only writes styles.
 */
function placePill(pill: HTMLElement, from: OptionBox | undefined, to: OptionBox | undefined, fraction: number, ms: number) {
  if (!from) {
    pill.style.opacity = '0'
    return
  }
  const between = (a: number, b: number) => a + (b - a) * fraction
  const x = to ? between(from.x, to.x) : from.x
  const width = to ? between(from.width, to.width) : from.width
  pill.style.transition = ms > 0 ? `transform ${ms}ms ${PILL_EASE}, width ${ms}ms ${PILL_EASE}` : 'none'
  pill.style.transform = `translateX(${x}px)`
  pill.style.width = `${width}px`
  pill.style.opacity = '1'
}

/**
 * Options side by side, the chosen one on a pill that slides to the next choice. With `follow`
 * (PageTabs), the pill also follows a drag between the tab pages.
 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  follow,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
  label: string
  follow?: PillFeed<T>
}) {
  const group = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLSpanElement>(null)
  const latest = useRef(value)
  const placed = useRef(false)
  const boxes = useRef(new Map<string, OptionBox>())

  /** Where each option sits, read once per change of choice or size. */
  const measure = () => {
    boxes.current = new Map(
      [...(group.current?.querySelectorAll<HTMLElement>('[data-option]') ?? [])].map((button) => [
        button.dataset.option!,
        { x: button.offsetLeft, width: button.offsetWidth },
      ]),
    )
  }
  const box = (key: T | undefined) => (key === undefined ? undefined : boxes.current.get(key))

  // A new choice slides the pill over; the first one just puts it there. Only then: other renders
  // (one during a drag, say) leave it where it is.
  const labels = options.map((option) => `${option.value}:${option.label}`).join('|')
  useLayoutEffect(() => {
    latest.current = value
    measure()
    if (!pill.current) return
    placePill(pill.current, box(value), undefined, 0, placed.current ? PILL_MS : 0)
    placed.current = true
  }, [value, labels])

  // Labels that change size (a wider screen, text that wraps) move the options under it.
  useEffect(() => {
    const element = group.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      measure()
      if (pill.current) placePill(pill.current, box(latest.current), undefined, 0, 0)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(
    () =>
      follow?.subscribe((drag) => {
        if (pill.current) placePill(pill.current, box(latest.current), box(drag.to), drag.fraction, drag.settleMs ?? 0)
      }),
    [follow],
  )

  return (
    <div ref={group} role="radiogroup" aria-label={label} className="relative inline-flex max-w-full rounded-[10px] bg-surface-2 p-1">
      <span ref={pill} aria-hidden className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-lg bg-accent/18 opacity-0" />
      {options.map((option, index) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          data-option={option.value}
          aria-checked={option.value === value}
          // As a radio group on the keyboard: Tab comes to the chosen option, the arrows choose another.
          tabIndex={option.value === value || (index === 0 && !options.some((other) => other.value === value)) ? 0 : -1}
          onKeyDown={(event) => {
            const to = arrowTarget(event.key, index, options.length)
            if (to === undefined) return
            event.preventDefault()
            onChange(options[to].value)
            group.current?.querySelectorAll<HTMLElement>('[data-option]')[to]?.focus()
          }}
          onClick={() => onChange(option.value)}
          className={cx(
            'relative h-9 rounded-lg px-3 text-sm font-medium whitespace-nowrap transition-colors',
            option.value === value ? 'text-accent-ink' : 'text-ink-2 hover:text-ink',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** On/off toggle. The label is what screen readers hear; show it next to the switch too. */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      // The track is small; what answers the finger is 40 px tall, reaching past it on every side.
      className={cx(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition before:absolute before:-inset-x-1 before:-inset-y-2 before:content-[''] disabled:opacity-50",
        checked ? 'bg-accent' : 'bg-baseline',
      )}
    >
      <span
        className={cx(
          'inline-block size-5 rounded-full transition-transform',
          checked ? 'translate-x-5.5 bg-on-accent' : 'translate-x-0.5 bg-ink-2',
        )}
      />
    </button>
  )
}

/** Progress toward a goal: a fill on a lighter step of the same color (blue, or the section's). */
export function Meter({ value, max, label, tone }: { value: number; max: number; label: string; tone?: Tone }) {
  const percent = max > 0 ? Math.min(value / max, 1) * 100 : 0
  const color = tone && toneColor(tone)
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className="h-3 overflow-hidden rounded-full bg-series-1-track"
      style={color ? { background: `color-mix(in oklab, ${color} 20%, var(--surface-2))` } : undefined}
    >
      <div
        className="h-full rounded-full bg-series-1 transition-[width] duration-700 ease-out"
        style={{ width: `${percent}%`, ...(color && { background: color }) }}
      />
    </div>
  )
}

/** Stat tile: label, value (a big number, Barlow Condensed), optional note. */
export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-ink-2">{label}</p>
      <p className="num text-2xl leading-tight">{value}</p>
      {note && <p className="truncate text-xs text-muted">{note}</p>}
    </div>
  )
}

/**
 * A gray shape where content is still loading, so the screen neither flashes empty nor jumps. It also
 * holds the screen back until its data is there (`data-loading`, see reveal.ts).
 */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden data-loading className={cx('animate-pulse rounded-lg bg-surface-2', className)} />
}

/** Holds the screen back while a part that shows nothing meanwhile (a banner, a hint) is loading. */
export const Pending = () => <span hidden data-loading />

/** A card-sized placeholder: a title line and a few lines of content. */
export function SkeletonCard({ lines = 3, className }: { lines?: number; className?: string }) {
  const fill = useContext(CardFill)
  return (
    <section
      aria-busy="true"
      aria-label="Carregando"
      className={cx('rounded-xl bg-surface p-4 lg:p-5', fill && 'h-full overflow-hidden', className)}
    >
      <Skeleton className="mb-4 h-4 w-1/3" />
      <div className="space-y-3">
        {Array.from({ length: lines }, (_, i) => (
          <Skeleton key={i} className={cx('h-4', i % 3 === 2 ? 'w-2/3' : 'w-full')} />
        ))}
      </div>
    </section>
  )
}

/** Lines of placeholder inside a card that is already showing (its title loaded). */
export function SkeletonLines({ lines = 3 }: { lines?: number }) {
  return (
    <div aria-busy="true" aria-label="Carregando" className="space-y-3">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cx('h-4', i % 3 === 2 ? 'w-2/3' : 'w-full')} />
      ))}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-muted">{children}</p>
}

/** Collapsible table twin for a chart, so no value is only reachable by hovering. */
export function TableView({ summary = 'Ver tabela', children }: { summary?: string; children: ReactNode }) {
  return (
    <Disclosure summary={summary} className="mt-3">
      <div className="scroll-fade-y mt-2 max-h-72 overflow-y-auto">{children}</div>
    </Disclosure>
  )
}

const FOLD_MS = 200

/** Grows and shrinks to its content's height; folded, the content isn't there at all. */
export function Fold({ open, children }: { open: boolean; children: ReactNode }) {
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
        'grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none',
        open && tall ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
      )}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  )
}

/**
 * A line that opens what's under it and folds it away again, sliding (the arrow turns with it). `open`
 * starts it opened, and opens it whenever it becomes true (as when something under it needs to be seen).
 */
export function Disclosure({
  summary,
  open: openWhen,
  className,
  children,
}: {
  summary: ReactNode
  open?: boolean
  className?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(!!openWhen)
  const [was, setWas] = useState(openWhen)
  if (openWhen !== was) {
    setWas(openWhen)
    if (openWhen) setOpen(true)
  }
  return (
    <div className={cx('text-sm', className)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((now) => !now)}
        className="hit flex w-full items-start gap-1 text-left text-ink-2 select-none hover:text-ink"
      >
        <ChevronRight
          size={16}
          aria-hidden
          className={cx('mt-0.5 shrink-0 transition-transform duration-200 ease-out motion-reduce:transition-none', open && 'rotate-90')}
        />
        <span className="min-w-0">{summary}</span>
      </button>
      <Fold open={open}>{children}</Fold>
    </div>
  )
}
