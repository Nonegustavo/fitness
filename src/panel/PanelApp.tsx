import { Settings2, SlidersHorizontal, X } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { MemoryRouter, useLocation, useNavigate } from 'react-router'
import { AppIcon } from '../components/AppIcon'
import { closeTopSheet } from '../components/closeSheet'
import { ToastProvider, useToast } from '../components/Toast'
import { Button, cx, IconButton, SkeletonLines } from '../components/ui'
import { useNow, useSettings } from '../db/hooks'
import { dayKey, formatDay } from '../lib/dates'
import { FoodWidget, HabitsWidget, NowWidget, ShortcutsWidget, WaterWidget } from './dayWidgets'
import { isFolded, setFolded } from './folded'
import { AgendaWidget, ReadinessWidget, SleepWidget, WeatherWidget, WeightWidget } from './glanceWidgets'
import { canOpenLink, closePanel, launchApp, openLink, panelSide } from './native'
import { AppsWidget } from './linkWidgets'
import { APP_NAMES, SCHEMES, shortcutLink } from './shortcuts'
import { useSwipeAway } from './swipeAway'
import { TasksWidget } from './TasksWidget'
import { WidgetIcon } from './Widget'
import { chosenWidgets, type PanelWidget, type WidgetId } from './widgets'
import { WorkoutWidget } from './WorkoutWidget'

// Only for editing: the panel opens without it (and without the drag and drop it brings).
const PanelEditor = lazy(() => import('./PanelEditor'))

/** The sheet's way in and out; none for those who asked for less motion. */
const SLIDE_MS = 200
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** From this many widgets on the panel is a few screens long: their icons go in a row at its foot, one tap from each. */
const DOCK_FROM = 6

/** A field that brings the keyboard up. */
const isTextField = (target: EventTarget) =>
  target instanceof HTMLTextAreaElement ||
  (target instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button', 'submit', 'file', 'color'].includes(target.type))

/**
 * The side handle's panel: over any app, with the screen dimmed behind it. It shows the widgets chosen here or
 * in Ajustes (widgets.ts): the workout, the day's habits and tasks, "Agora", sleep, weather, shortcuts into the four apps and to other apps of the phone…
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
  const [editing, setEditing] = useState(false)
  // Counts the openings, for what is read again at each one.
  const [opening, setOpening] = useState(0)
  // Goes up to start the widgets over: one was left with a sheet open.
  const [run, setRun] = useState(0)
  // The keyboard is up: what is being typed gets the room.
  const [typing, setTyping] = useState(false)
  const sheet = useRef<HTMLElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const now = useNow()
  const today = dayKey(now)
  const widgets = chosenWidgets(useSettings().panelWidgets)

  const leave = useCallback((then: () => void = closePanel) => {
    setShown(false)
    setTimeout(then, reducedMotion() ? 0 : SLIDE_MS)
  }, [])

  useEffect(() => {
    const enter = () => requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)))
    enter()
    // The WebView is kept for a while after closing: it reopens as it was, at the top and out of any sheet.
    globalThis.panelOpened = () => {
      setShown(false)
      setEditing(false)
      setOpening((count) => count + 1)
      if (document.querySelector('[role="dialog"]')) setRun((count) => count + 1)
      body.current?.scrollTo(0, 0)
      enter()
    }
    return () => {
      globalThis.panelOpened = undefined
    }
  }, [])

  // The keyboard takes the sheet's bottom (panel.css): the field being typed in stays in sight.
  useEffect(() => {
    const node = body.current
    if (!node) return
    const watch = new ResizeObserver(() => {
      const field = document.activeElement
      if (field instanceof HTMLInputElement && node.contains(field)) field.scrollIntoView({ block: 'nearest' })
    })
    watch.observe(node)
    return () => watch.disconnect()
  }, [])

  useEffect(() => {
    globalThis.panelBack = () => {
      if (closeTopSheet()) return 'handled'
      if (editing) setEditing(false)
      else leave()
      return 'handled'
    }
    return () => {
      globalThis.panelBack = undefined
    }
  }, [leave, editing])

  const toast = useToast()
  const open = useCallback(
    (url: string) => {
      // An APK that doesn't take this app's links: it would only close the panel.
      if (!canOpenLink(url)) {
        const app = Object.entries(SCHEMES).find(([, scheme]) => url.startsWith(`${scheme}:`))?.[0] as keyof typeof APP_NAMES | undefined
        toast({ message: `Para abrir o ${app ? APP_NAMES[app] : 'app'} daqui, o NoneFit precisa da versão nova instalada pelo cabo.` })
        return
      }
      // The app comes over the panel at once; the panel closes behind it.
      if (!openLink(url)) leave()
    },
    [leave, toast],
  )

  const launch = useCallback(
    (id: string) => {
      // Opened, the app comes over and the panel closes behind it.
      if (!launchApp(id)) toast({ message: 'Não foi possível abrir esse aplicativo. Ele ainda está no celular?' })
    },
    [toast],
  )

  const view = (id: WidgetId) => {
    switch (id) {
      case 'workout':
        return <WorkoutWidget today={today} />
      case 'now':
        return <NowWidget today={today} has={(other) => widgets.some((widget) => widget.id === other)} reveal={reveal} />
      case 'tasks':
        return <TasksWidget key={today} today={today} opening={opening} onOpenApp={() => open(shortcutLink('task', ''))} />
      case 'habits':
        return <HabitsWidget today={today} />
      case 'water':
        return <WaterWidget today={today} />
      case 'food':
        return <FoodWidget today={today} />
      case 'sleep':
        return <SleepWidget today={today} />
      case 'weather':
        return <WeatherWidget />
      case 'agenda':
        return <AgendaWidget today={today} />
      case 'readiness':
        return <ReadinessWidget today={today} />
      case 'weight':
        return <WeightWidget today={today} />
      case 'shortcuts':
        return <ShortcutsWidget onOpen={open} />
      case 'apps':
        return <AppsWidget onLaunch={launch} />
    }
  }

  const edit = (on: boolean) => {
    setEditing(on)
    body.current?.scrollTo(0, 0)
  }

  // Pushed back toward its edge, the sheet leaves from where the finger let go of it: the classes change at once.
  useSwipeAway(sheet, backdrop, side, !editing, () => flushSync(() => leave()))

  return (
    <div className="fixed inset-0 overflow-hidden">
      <div
        ref={backdrop}
        aria-hidden
        onClick={() => leave()}
        className={cx('absolute inset-0 bg-black/45 transition-opacity duration-200 motion-reduce:transition-none', shown ? 'opacity-100' : 'opacity-0')}
      />
      <aside
        ref={sheet}
        aria-label="Painel"
        onFocus={(event) => setTyping(isTextField(event.target))}
        onBlur={() => setTyping(false)}
        // touch-pan-y: up and down scroll, sideways is the sheet's own way out (useSwipeAway).
        className={cx(
          'panel-sheet absolute inset-y-0 flex w-[min(92vw,26rem)] touch-pan-y flex-col bg-plane shadow-2xl transition-transform duration-200 ease-out motion-reduce:transition-none',
          side === 'right' ? 'right-0 rounded-l-2xl' : 'left-0 rounded-r-2xl',
          shown ? 'translate-x-0' : side === 'right' ? 'translate-x-full' : '-translate-x-full',
        )}
      >
        {/* As the family's screens (Folhas 2): the app's clipboard, then the day, its date in the big numbers' face. */}
        <header className="flex items-center gap-2.5 px-4 pt-4 pb-2">
          <AppIcon app="fit" size={26} />
          {editing ? (
            <h1 className="num min-w-0 flex-1 truncate text-xl leading-tight uppercase">Editar painel</h1>
          ) : (
            // The weekday over the date: whole on the narrowest phone, where one line of both was cut short.
            <h1 className="min-w-0 flex-1">
              <span className="block truncate text-[11px] leading-tight font-semibold tracking-[0.08em] text-ink-2 uppercase">
                {formatDay(today, 'EEEE')}
              </span>{' '}
              <span className="num block truncate text-xl leading-tight uppercase">{formatDay(today, "d 'de' MMMM")}</span>
            </h1>
          )}
          {editing ? (
            <Button size="sm" variant="primary" onClick={() => edit(false)}>
              Pronto
            </Button>
          ) : (
            <IconButton label="Editar painel" onClick={() => edit(true)}>
              <SlidersHorizontal size={18} />
            </IconButton>
          )}
          <IconButton label="Fechar" className="-mr-2" onClick={() => leave()}>
            <X size={20} />
          </IconButton>
        </header>
        <LeaveToApp onOpen={open} />
        <div ref={body} data-panel-list className="min-h-0 flex-1 scroll-py-4 space-y-3 overflow-y-auto overscroll-contain px-4 pb-6">
          {editing ? (
            <Suspense fallback={<SkeletonLines lines={5} />}>
              <PanelEditor
                footer={
                  <Button size="sm" variant="ghost" className="w-full" onClick={() => open(shortcutLink('fit', 'ajustes?secao=alca'))}>
                    <Settings2 size={16} /> Alça, lado e cores
                  </Button>
                }
              />
            </Suspense>
          ) : (
            <div key={run} className="space-y-3">
              {widgets.map((widget) => (
                <div key={widget.id}>{view(widget.id)}</div>
              ))}
              {widgets.length === 0 && <p className="py-10 text-center text-sm text-muted">Nenhum widget no painel.</p>}
              <Button size="sm" variant="ghost" className="w-full text-muted" onClick={() => edit(true)}>
                <SlidersHorizontal size={14} /> Adicionar ou tirar widgets
              </Button>
            </div>
          )}
        </div>
        {!editing && !typing && widgets.length >= DOCK_FROM && <Dock widgets={widgets} />}
      </aside>
    </div>
  )
}

/** A widget takes this long to unfold (Fold, ui.tsx), and a little more to be sure it has. */
const UNFOLDED_MS = 260

/** Unfolds a widget and brings it into sight; `toTop` takes it to the top of the list instead of just into it. */
function reveal(id: WidgetId, toTop = false) {
  const widget = document.querySelector<HTMLElement>(`[data-widget="${id}"]`)
  const list = widget?.closest<HTMLElement>('[data-panel-list]')
  const unfolds = isFolded(id)
  setFolded(id, false)
  if (!widget || !list) return
  const behavior = reducedMotion() ? 'auto' : 'smooth'
  if (!toTop) {
    widget.scrollIntoView({ block: 'nearest', behavior })
    return
  }
  // The list alone scrolls: scrollIntoView would also move the sheet under its own title.
  const go = () => list.scrollTo({ top: list.scrollTop + widget.getBoundingClientRect().top - list.getBoundingClientRect().top, behavior })
  go()
  // One near the end only has the room to come up once it has unfolded.
  if (unfolds) setTimeout(go, UNFOLDED_MS)
}

/**
 * The widgets' icons in a row at the sheet's foot, under the thumb: a tap unfolds that widget and takes it to
 * the top, instead of scrolling down to it. The row scrolls sideways when they don't all fit.
 */
function Dock({ widgets }: { widgets: PanelWidget[] }) {
  return (
    <nav aria-label="Ir para um widget" className="scroll-fade-x flex shrink-0 gap-0.5 overflow-x-auto border-t border-line px-2.5 py-1.5">
      {widgets.map((widget) => (
        <button
          key={widget.id}
          type="button"
          aria-label={`Ir para ${widget.label}`}
          title={widget.label}
          onClick={() => reveal(widget.id, true)}
          className="flex size-11 shrink-0 items-center justify-center rounded-xl transition active:scale-90 active:bg-surface"
        >
          <WidgetIcon id={widget.id} />
        </button>
      ))}
    </nav>
  )
}

/** The widgets link to screens of the app: here they open the app on that screen. */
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
