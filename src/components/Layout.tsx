import { Ellipsis } from 'lucide-react'
import { Suspense, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigationType } from 'react-router'
import { SyncStatus } from '../features/settings/SyncStatus'
import { StatusDot } from '../features/status/StatusDot'
import { Celebrations } from '../features/streaks/Celebrations'
import { RestTimerBar } from '../features/training/RestTimerBar'
import { useSettings, useSettingsRead } from '../db/hooks'
import { applyTheme, asTheme } from '../lib/theme'
import { closeTopSheet } from './closeSheet'
import { QuickLogButton } from './QuickLog'
import { bottomSections, currentEntry, SCREENS, SECTIONS, toneForPath, type Section } from './sections'
import { AppIcon, appName, type FamilyApp } from './AppIcon'
import { ToneContext } from './tone'
import { cx } from './ui'

const bottomClass = (active: boolean) =>
  cx('flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium transition', active ? 'text-accent-ink' : 'text-ink-2')

/** An icon of the bottom bar, on a pill of the green when its screen is open. */
function BottomIcon({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <span className={cx('relative flex h-7 w-12 items-center justify-center rounded-full transition', active && 'bg-accent/18')}>
      {children}
    </span>
  )
}

/** The other apps of the family, at the bottom of the computer's menu: each opens its site. */
const FAMILY: { app: FamilyApp; url: string }[] = [
  { app: 'note', url: 'https://nonegustavo.github.io/nonenote/' },
  { app: 'task', url: 'https://nonegustavo.github.io/nonetask/' },
  { app: 'cash', url: 'https://nonegustavo.github.io/nonecash/' },
]

// The app manages the scroll itself: the browser's own restoring would fight the reset below.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual'

declare global {
  interface Window {
    /** Asked by the Android app before going back: "handled" when it closed an open sheet instead. */
    fitnessBack?: () => 'handled' | 'none'
  }
}

window.fitnessBack = () => (closeTopSheet() ? 'handled' : 'none')

/** Scrolls to `y`, again for a moment while the page is still too short (its data loading). */
function scrollBackTo(y: number) {
  let tries = 0
  const attempt = () => {
    window.scrollTo(0, y)
    if (Math.abs(window.scrollY - y) > 2 && tries++ < 20) setTimeout(attempt, 50)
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
  const current = useRef({ key: location.key, pathname: location.pathname, y: 0 })

  useEffect(() => {
    const onScroll = () => {
      current.current.y = window.scrollY
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useLayoutEffect(() => {
    const previous = current.current
    if (previous.key === location.key) return
    positions.current.set(previous.key, previous.y)
    current.current = { key: location.key, pathname: location.pathname, y: 0 }
    const saved = navigation === 'POP' ? positions.current.get(location.key) : undefined
    if (saved !== undefined) scrollBackTo(saved)
    else if (previous.pathname !== location.pathname) window.scrollTo(0, 0)
  }, [location.key, location.pathname, navigation])
}

/** The computer's sidebar: the sections, then the screens the phone keeps under "Mais". */
const SIDEBAR = [...SECTIONS, ...SCREENS]

/** One place of the computer's narrow menu: its icon alone, the name on hover and for screen readers. */
function SidebarLink({ entry: { to, label, icon: Icon }, active }: { entry: Section; active: boolean }) {
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      aria-label={label}
      title={label}
      className={cx(
        'flex size-11 shrink-0 items-center justify-center rounded-[10px] transition',
        active ? 'bg-accent/18 text-accent-ink' : 'text-ink-2 hover:bg-surface hover:text-ink',
      )}
    >
      <Icon size={22} strokeWidth={1.8} />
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
      {/* Nothing may widen the screen sideways: on a phone that also pushed the bottom bar out of view. */}
      <div data-tone={sectionTone} data-screen="" className="min-h-dvh overflow-x-clip bg-plane lg:mx-auto lg:flex lg:max-w-[1680px]">
        {/* On the computer, as in the family's apps (Folhas 2): a narrow menu at the left with the app's clipboard,
            the "+", every screen by its icon, the sync's state and the family's other apps. */}
        <aside className="hidden border-r border-line lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-[72px] lg:shrink-0 lg:flex-col lg:items-center lg:gap-2 lg:py-5">
          <AppIcon app="fit" size={40} label="NoneFit" />
          <div className="mt-3">
            <QuickLogButton variant="sidebar" />
          </div>
          {/* Scrolls on its own when the window is short: the sync and the other apps below stay in sight. */}
          <nav aria-label="Menu" className="scroll-fade-y min-h-0 w-full flex-1 overflow-y-auto py-1">
            <div className="flex flex-col items-center gap-1.5">
              {SECTIONS.map((section) => (
                <SidebarLink key={section.to} entry={section} active={section.to === sidebarEntry} />
              ))}
            </div>
            <div className="mx-auto my-2 h-px w-6 bg-line" />
            <div className="flex flex-col items-center gap-1.5">
              {SCREENS.map((screen) => (
                <SidebarLink key={screen.to} entry={screen} active={screen.to === sidebarEntry} />
              ))}
            </div>
          </nav>
          <SyncStatus />
          <ul aria-label="Outros apps" className="mt-1 flex flex-col items-center gap-2.5">
            {FAMILY.map(({ app, url }) => (
              <li key={app}>
                <a
                  href={url}
                  target="_blank"
                  rel="noopener"
                  title={`Abrir o ${appName(app)}`}
                  className="flex rounded-md transition hover:scale-110 focus-visible:scale-110"
                >
                  <AppIcon app={app} size={28} label={`Abrir o ${appName(app)}`} />
                </a>
              </li>
            ))}
          </ul>
        </aside>

        <main className="min-w-0 flex-1">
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

        <nav aria-label="Menu" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-plane/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
          <div className="mx-auto grid max-w-md grid-cols-5">
            {bottom.map(({ to, label, short, icon: Icon }) => (
              <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => bottomClass(isActive)}>
                {({ isActive }) => (
                  <>
                    <BottomIcon active={isActive}>
                      <Icon size={20} strokeWidth={1.8} />
                    </BottomIcon>
                    {short ?? label}
                  </>
                )}
              </NavLink>
            ))}
            <NavLink to="/mais" className={cx(bottomClass(inMore), 'relative')} aria-current={inMore ? 'page' : undefined}>
              <BottomIcon active={inMore}>
                <Ellipsis size={20} strokeWidth={1.8} />
              </BottomIcon>
              Mais
              {/* Ajustes is under "Mais": something to look at there shows from every screen. */}
              <StatusDot className="top-1 left-[calc(50%+0.5rem)]" />
            </NavLink>
          </div>
        </nav>
      </div>
    </ToneContext>
  )
}
