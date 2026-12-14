import { BookOpen, Plus, Settings2, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router'
import { IconTile } from '../components/tone'
import { ToastProvider, useToast } from '../components/Toast'
import { cx, IconButton } from '../components/ui'
import { useNow, useSettings } from '../db/hooks'
import { dayKey, formatDay, type DayKey } from '../lib/dates'
import { NowCard } from '../features/today/NowCard'
import { closePanel, openLink, panelSide } from './native'
import { addBullet, cachedDay, PanelError, readDay, rememberDay, toggleBullet } from './remote'
import { APP_NAMES, chosenShortcuts, shortcutLink, type PanelShortcut } from './shortcuts'
import { bulletSign, canToggle, dayLines, parseQuick, type BulletRow } from './tasks'

/** The sheet's way in and out; none for those who asked for less motion. */
const SLIDE_MS = 200
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The side handle's panel: over any app, with the screen dimmed behind it. Today's page of NoneTask (read
 * and written here), NoneFit's "Agora", and shortcuts into the three apps, chosen in Ajustes.
 */
export function PanelApp() {
  return (
    <ToastProvider>
      <MemoryRouter>
        <Panel />
      </MemoryRouter>
    </ToastProvider>
  )
}

function Panel() {
  const side = panelSide()
  const [shown, setShown] = useState(false)
  const [opening, setOpening] = useState(0)
  const now = useNow()
  const today = dayKey(now)
  const settings = useSettings()

  const leave = useCallback((then: () => void = closePanel) => {
    setShown(false)
    setTimeout(then, reducedMotion() ? 0 : SLIDE_MS)
  }, [])

  useEffect(() => {
    const enter = () => requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)))
    enter()
    // The WebView is kept for a while after closing: each opening starts over, fresh.
    globalThis.panelOpened = () => {
      setShown(false)
      setOpening((count) => count + 1)
      enter()
    }
    globalThis.panelBack = () => {
      leave()
      return 'handled'
    }
    return () => {
      globalThis.panelOpened = undefined
      globalThis.panelBack = undefined
    }
  }, [leave])

  const open = (url: string) => {
    // The app comes over the panel at once; the panel closes behind it.
    if (!openLink(url)) leave()
  }

  return (
    <div className="fixed inset-0 overflow-hidden">
      <div
        aria-hidden
        onClick={() => leave()}
        className={cx('absolute inset-0 bg-black/45 transition-opacity duration-200 motion-reduce:transition-none', shown ? 'opacity-100' : 'opacity-0')}
      />
      <aside
        aria-label="Painel"
        className={cx(
          'panel-sheet absolute inset-y-0 flex w-[min(92vw,26rem)] flex-col bg-plane shadow-2xl transition-transform duration-200 ease-out motion-reduce:transition-none',
          side === 'right' ? 'right-0 rounded-l-3xl' : 'left-0 rounded-r-3xl',
          shown ? 'translate-x-0' : side === 'right' ? 'translate-x-full' : '-translate-x-full',
        )}
      >
        <header className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
          <h1 className="text-base font-semibold first-letter:uppercase">{formatDay(today)}</h1>
          <IconButton label="Fechar" onClick={() => leave()}>
            <X size={20} />
          </IconButton>
        </header>
        <div key={opening} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-6">
          <TasksCard key={today} today={today} onOpenApp={() => open(shortcutLink('task', ''))} />
          <LeaveToApp onOpen={open} />
          <NowCard today={today} onStart={(templateId) => open(shortcutLink('fit', `treinos?iniciar=${templateId ?? ''}`))} />
          <Shortcuts shortcuts={chosenShortcuts(settings.panelShortcuts)} onOpen={open} />
          <button
            type="button"
            className="mx-auto flex items-center gap-1.5 text-xs text-muted"
            onClick={() => open(shortcutLink('fit', 'ajustes?secao=alca'))}
          >
            <Settings2 size={14} /> Personalizar atalhos e alça
          </button>
        </div>
      </aside>
    </div>
  )
}

/** "Agora" links to screens of the app: here they open the app on that screen. */
function LeaveToApp({ onOpen }: { onOpen: (url: string) => void }) {
  const location = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    if (location.pathname === '/') return
    const route = `${location.pathname.slice(1)}${location.search}`
    navigate('/', { replace: true })
    onOpen(shortcutLink('fit', route))
  }, [location, navigate, onOpen])
  return null
}

function TasksCard({ today, onOpenApp }: { today: DayKey; onOpenApp: () => void }) {
  const toast = useToast()
  // What was read last time shows at once; the server's answer replaces it.
  const [rows, setRows] = useState<BulletRow[] | undefined>(() => cachedDay(today))
  const [error, setError] = useState<string>()
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const fresh = await readDay(today)
      setRows(fresh)
      rememberDay(today, fresh)
      setError(undefined)
    } catch (failure) {
      const message = failure instanceof PanelError ? failure.message : 'Não foi possível ler as tarefas agora.'
      // With the last list on screen, the failure doesn't hide it.
      if (cachedDay(today)) toast({ message })
      else setError(message)
    }
  }, [today, toast])

  // Every change here goes to the kept list too.
  useEffect(() => {
    if (rows) rememberDay(today, rows)
  }, [today, rows])

  useEffect(() => {
    void load()
    const again = () => {
      if (document.visibilityState === 'visible') void load()
    }
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [load])

  const add = async (event: FormEvent) => {
    event.preventDefault()
    const quick = parseQuick(text)
    if (!quick || !rows || saving) return
    setSaving(true)
    try {
      const row = await addBullet(today, quick, rows)
      setRows((current) => [...(current ?? []), row])
      setText('')
    } catch (failure) {
      toast({ message: failure instanceof PanelError ? failure.message : 'Não foi possível anotar agora.' })
    } finally {
      setSaving(false)
      input.current?.focus()
    }
  }

  const toggle = async (row: BulletRow) => {
    try {
      const next = await toggleBullet(row)
      setRows((current) => current?.map((other) => (other.id === next.id ? next : other)))
    } catch (failure) {
      toast({ message: failure instanceof PanelError ? failure.message : 'Não foi possível marcar agora.' })
    }
  }

  const lines = rows && dayLines(rows)
  return (
    <section data-tone="analysis" className="rounded-2xl border border-line bg-surface p-4">
      <div className="mb-2 flex min-h-8 items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-2">
          <IconTile icon={BookOpen} tone="analysis" /> Tarefas de hoje
        </h2>
        <button type="button" className="text-xs font-medium text-accent-ink" onClick={onOpenApp}>
          Abrir o {APP_NAMES.task}
        </button>
      </div>
      {error && <p className="text-sm text-ink-2">{error}</p>}
      {!error && !lines && <p className="text-sm text-muted">Carregando…</p>}
      {lines && lines.length === 0 && <p className="text-sm text-muted">Nada anotado para hoje ainda.</p>}
      {lines && lines.length > 0 && (
        <ul className="space-y-0.5">
          {lines.map(({ row, depth }) => {
            const { data } = row
            const closed = data.status !== 'open' && data.type === 'task'
            const toggleable = canToggle(data)
            return (
              <li key={row.id} style={{ paddingLeft: `${depth * 1.25}rem` }}>
                <button
                  type="button"
                  disabled={!toggleable}
                  onClick={() => void toggle(row)}
                  aria-label={toggleable ? (data.status === 'done' ? `Reabrir: ${data.text}` : `Concluir: ${data.text}`) : undefined}
                  className="flex w-full items-start gap-2 rounded-lg px-1 py-1.5 text-left text-sm active:bg-surface-2 disabled:active:bg-transparent"
                >
                  <span aria-hidden className="w-4 shrink-0 text-center font-semibold text-accent-ink">
                    {bulletSign(data)}
                  </span>
                  <span className={cx('min-w-0 flex-1', closed && 'text-muted line-through', data.type === 'note' && 'text-ink-2')}>
                    {data.priority && <span className="mr-1 font-semibold text-accent-ink">*</span>}
                    {data.time && <span className="mr-1 text-ink-2 tabular-nums">{data.time}</span>}
                    {data.text}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {!error && (
        <form onSubmit={(event) => void add(event)} className="mt-2 flex items-center gap-2">
          <input
            ref={input}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Anotar (o evento, - nota, 9h …)"
            aria-label="Anotar no dia de hoje"
            enterKeyHint="done"
            disabled={!rows}
            className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-plane px-3 text-sm outline-none focus:border-accent"
          />
          <button
            type="submit"
            aria-label="Anotar"
            title="Anotar"
            disabled={!rows || saving || !text.trim()}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-white transition active:scale-90 disabled:opacity-40"
          >
            <Plus size={20} />
          </button>
        </form>
      )}
    </section>
  )
}

function Shortcuts({ shortcuts, onOpen }: { shortcuts: PanelShortcut[]; onOpen: (url: string) => void }) {
  if (shortcuts.length === 0) return null
  return (
    <section aria-label="Atalhos" className="grid grid-cols-4 gap-2">
      {shortcuts.map((shortcut) => (
        <button
          key={shortcut.id}
          type="button"
          onClick={() => onOpen(shortcutLink(shortcut.app, shortcut.route))}
          className="flex flex-col items-center gap-1 rounded-2xl border border-line bg-surface px-1 py-2.5 text-center active:scale-[0.97]"
        >
          <IconTile icon={shortcut.icon} tone={shortcut.tone} size="md" />
          <span className="line-clamp-2 text-[11px] leading-tight">{shortcut.label}</span>
        </button>
      ))}
    </section>
  )
}
