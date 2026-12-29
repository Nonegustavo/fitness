import { Ellipsis } from 'lucide-react'
import { Suspense, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Link, Outlet, useLocation, useNavigationType } from 'react-router'
import { SyncStatus } from '../features/settings/SyncStatus'
import { StatusDot } from '../features/status/StatusDot'
import { Celebrations } from '../features/streaks/Celebrations'
import { RestTimerBar } from '../features/training/RestTimerBar'
import { useSettings, useSettingsRead } from '../db/hooks'
import { cameBack } from '../lib/back'
import { scrollToTop } from '../lib/motion'
import { screenScroller, SCROLLER, scrollScreen, scrollTop } from '../lib/scroll'
import { applyTheme, asTheme } from '../lib/theme'
import { QuickLogButton } from './QuickLog'
import { bottomSections, currentEntry, SCREENS, SECTIONS, toneForPath, type Section } from './sections'
import { AppSwitcher } from './AppSwitcher'
import { ToneContext } from './tone'
import { cx } from './ui'

const bottomClass = (active: boolean) =>
  cx('flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium transition', active ? 'text-accent-ink' : 'text-ink-2')

/** An icon of the bottom bar: the open screen's sits on the bar's pill (BottomMark), over it. */
function BottomIcon({ children }: { children: ReactNode }) {
  return <span className="relative flex h-7 w-12 items-center justify-center">{children}</span>
}

/**
 * The pill of the green under the open screen's icon: one for the whole bar (of five places), so it slides from
 * a place to the next. Not there when the screen is in none of them.
 */
function BottomMark({ place }: { place: number }) {
  if (place < 0) return null
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute top-2 left-0 flex w-1/5 justify-center transition-transform duration-[220ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none"
      style={{ transform: `translateX(${place * 100}%)` }}
    >
      <span className="h-7 w-12 rounded-full bg-accent/18" />
    </span>
  )
}

// The app manages the scroll itself: the browser's own restoring would fight the reset below.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual'

/** Scrolls to `y`, again for a moment while the page is still too short (its data loading). */
function scrollBackTo(y: number) {
  let tries = 0
  const attempt = () => {
    scrollScreen(y)
    if (Math.abs(scrollTop() - y) > 2 && tries++ < 20) setTimeout(attempt, 50)
  }
  attempt()
}

/**
 * A new screen opens at its top (all screens share the page's scroll, so otherwise one kept the
 * position of the last); going back returns to where that screen was left. Changes within a
 * screen (?dia=, ?refeicao=) keep the position.
 */
function useScrollPerScreen() {
  const location = useLocation()
  const navigation = useNavigationType()
  const positions = useRef(new Map<string, number>())
  const address = location.pathname + location.search
  const current = useRef({ key: location.key, pathname: location.pathname, address, y: 0 })

  useEffect(() => {
    // Captured: the scroll of the content between the bars (the phone's) doesn't reach the window by itself.
    const onScroll = (event: Event) => {
      if (event.target === document || event.target === screenScroller()) current.current.y = scrollTop()
    }
    window.addEventListener('scroll', onScroll, { passive: true, capture: true })
    return () => window.removeEventListener('scroll', onScroll, { capture: true })
  }, [])

  useLayoutEffect(() => {
    const previous = current.current
    if (previous.key === location.key) return
    positions.current.set(previous.key, previous.y)
    positions.current.set(previous.address, previous.y)
    current.current = { key: location.key, pathname: location.pathname, address, y: 0 }
    // The phone's Back opens the screen anew (src/lib/back.ts): its place is found by its address.
    const saved = cameBack() ? positions.current.get(address) : navigation === 'POP' ? positions.current.get(location.key) : undefined
    if (saved !== undefined) scrollBackTo(saved)
    else if (previous.pathname !== location.pathname) scrollScreen(0)
  }, [location.key, location.pathname, address, navigation])
}

/** The computer's sidebar: the sections, then the screens the phone keeps under "Mais". */
const SIDEBAR = [...SECTIONS, ...SCREENS]

/**
 * One place of the computer's menu. On a wide window, its icon and its name; on a narrower one the icon alone,
 * the name on hover and for screen readers.
 */
function SidebarLink({ entry: { to, label, icon: Icon }, active }: { entry: Section; active: boolean }) {
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      aria-label={label}
      title={label}
      className={cx(
        'flex size-11 shrink-0 items-center justify-center rounded-[10px] transition xl:h-9 xl:w-full xl:justify-start xl:gap-3 xl:px-3',
        active ? 'bg-accent/18 text-accent-ink' : 'text-ink-2 hover:bg-surface hover:text-ink',
      )}
    >
      <Icon size={22} strokeWidth={1.8} className="shrink-0 xl:size-[18px]" />
      <span className="hidden truncate text-sm font-medium xl:inline">{label}</span>
    </Link>
  )
}

export function Layout() {
  const { pathname } = useLocation()
  const settings = useSettings()
  // The four sections the user put on the bottom bar; the rest live under "Mais".
  const bottom = bottomSections(settings.navBar)
  // Screens reached from "Mais" that aren't sections of their own (Passos, the week's summary) count too.
  const underMore = ['/mais', '/passos', '/semana', '/retrospectiva', ...SECTIONS.filter((section) => !bottom.includes(section)).map((section) => section.to)]
  const inMore = underMore.some((path) => pathname === path || pathname.startsWith(`${path}/`))
  // Which place of the bottom bar is lit: a section's, or the last one for all that is under "Mais".
  const onBar = currentEntry(pathname, bottom.map((section) => section.to))
  const place = inMore ? bottom.length : bottom.findIndex((section) => section.to === onBar)
  // A tap on the place of the screen already open goes back to its top.
  const toTopOn = (to: string) => () => {
    if (pathname === to) scrollToTop()
  }
  // The controls of a screen take its section's color, the "+" and the bars around it included.
  const sectionTone = toneForPath(pathname)
  // On the computer every screen is in the sidebar; the one lit is the most specific the screen falls under.
  const sidebarEntry = currentEntry(pathname, SIDEBAR.map((entry) => entry.to))
  useScrollPerScreen()
  // The look chosen in Ajustes, once read: until then, the one index.html put on from this device's last choice.
  const settingsRead = useSettingsRead()
  useEffect(() => {
    if (settingsRead) applyTheme(asTheme(settings.theme))
  }, [settingsRead, settings.theme])

  return (
    <ToneContext value={sectionTone}>
      {/* Nothing may widen the screen sideways: on a phone that also pushed the bottom bar out of view. On the
          computer the app takes the whole window, however wide: the menu at its left edge, the screen in the rest. */}
      <div data-tone={sectionTone} data-screen="" className="flex bg-plane max-lg:h-dvh max-lg:flex-col max-lg:overflow-hidden lg:min-h-dvh lg:overflow-x-clip">
        {/* On the computer, as in the family's apps (Folhas 2): a menu at the left with the app's clipboard (which
            opens the family's other apps), the "+", every screen and the sync's state, by icon and name on a wide
            window and by icon alone on a narrower one; above the page, so the switcher's veil covers it. */}
        <aside className="hidden border-r border-line lg:sticky lg:top-0 lg:z-[46] lg:flex lg:h-dvh lg:w-[72px] lg:shrink-0 lg:flex-col lg:items-center lg:gap-2 lg:py-5 xl:w-56 xl:items-stretch xl:px-3">
          {/* The name gives way to the family's other apps while the switcher is open: they open over it. */}
          <div className="group flex items-start gap-3 xl:px-1.5">
            <AppSwitcher app="fit" />
            <span aria-hidden className="num hidden pt-2 text-[22px] leading-6 uppercase xl:block transition-opacity duration-200 group-has-[[aria-expanded=true]]:opacity-0">
              NoneFit
            </span>
          </div>
          <div className="mt-3 xl:mt-1">
            <QuickLogButton variant="sidebar" />
          </div>
          {/* Scrolls on its own when the window is short: the sync below stays in sight. */}
          <nav aria-label="Menu" className="scroll-fade-y min-h-0 w-full flex-1 overflow-y-auto py-1">
            <div className="flex flex-col items-center gap-1.5 xl:items-stretch xl:gap-0.5">
              {SECTIONS.map((section) => (
                <SidebarLink key={section.to} entry={section} active={section.to === sidebarEntry} />
              ))}
            </div>
            <div className="mx-auto my-2 h-px w-6 bg-line xl:mx-3 xl:w-auto" />
            <div className="flex flex-col items-center gap-1.5 xl:items-stretch xl:gap-0.5">
              {SCREENS.map((screen) => (
                <SidebarLink key={screen.to} entry={screen} active={screen.to === sidebarEntry} />
              ))}
            </div>
          </nav>
          <SyncStatus />
        </aside>

        <main data-scroller="" className={cx('min-w-0 flex-1', SCROLLER)}>
          <Suspense fallback={null}>
            <Outlet />
          </Suspense>
        </main>

        {/* The rest between sets belongs to the workout, wherever the user goes meanwhile. */}
        <ToneContext value="training">
          <div data-tone="training">
            <RestTimerBar />
          </div>
        </ToneContext>
        <QuickLogButton variant="floating" />
        <Celebrations />

        {/* Under the content, not over it: the content scrolls (and bounces) between the bars, which stay put. */}
        <nav aria-label="Menu" data-bottom-bar="" className="shrink-0 border-t border-line bg-plane pb-[env(safe-area-inset-bottom)] lg:hidden">
          <div className="relative mx-auto grid max-w-md grid-cols-5">
            {/* Another choice of sections for the bar puts the pill in its place; it only slides between screens. */}
            <BottomMark key={bottom.map((section) => section.to).join(' ')} place={place} />
            {bottom.map(({ to, label, short, icon: Icon }, index) => (
              <Link key={to} to={to} aria-current={index === place ? 'page' : undefined} onClick={toTopOn(to)} className={bottomClass(index === place)}>
                <BottomIcon>
                  <Icon size={20} strokeWidth={1.8} />
                </BottomIcon>
                {short ?? label}
              </Link>
            ))}
            <Link to="/mais" aria-current={inMore ? 'page' : undefined} onClick={toTopOn('/mais')} className={cx(bottomClass(inMore), 'relative')}>
              <BottomIcon>
                <Ellipsis size={20} strokeWidth={1.8} />
              </BottomIcon>
              Mais
              {/* Ajustes is under "Mais": something to look at there shows from every screen. */}
              <StatusDot className="top-1 left-[calc(50%+0.5rem)]" />
            </Link>
          </div>
        </nav>
      </div>
    </ToneContext>
  )
}
