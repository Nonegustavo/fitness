import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core'
import type { Settings } from '../db/types'

/** The app's look, chosen in Ajustes > Aparência; 'system' follows the device's light or dark mode. */
export type Theme = NonNullable<Settings['theme']>
export type ResolvedTheme = 'light' | 'dark'

/** Where the choice is kept on this device too, for index.html to draw the right one before the app starts. */
export const THEME_KEY = 'nonefit:theme'

/** The browser's bar and the page's own color behind the app, one for each look (Folhas 2's plane). */
export const THEME_COLORS: Record<ResolvedTheme, string> = { dark: '#15161a', light: '#f4f3ef' }

/** A stored value that is one of the choices, or 'system'. */
export const asTheme = (value: unknown): Theme => (value === 'light' || value === 'dark' ? value : 'system')

export const resolveTheme = (theme: Theme, prefersLight: boolean): ResolvedTheme =>
  theme === 'system' ? (prefersLight ? 'light' : 'dark') : theme

const LIGHT_QUERY = '(prefers-color-scheme: light)'
const lightQuery = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(LIGHT_QUERY) : undefined)

/**
 * The look in use on this page: the one the app put on <html>, or the device's where the page has none (the side
 * panel, which follows its own choice through the device's mode).
 */
export function currentTheme(): ResolvedTheme {
  if (typeof document === 'undefined') return 'dark'
  const set = document.documentElement.dataset.theme
  if (set === 'light' || set === 'dark') return set
  return lightQuery()?.matches ? 'light' : 'dark'
}

/** Calls `callback` whenever the look in use changes, by the app's choice or the device's mode. */
export function subscribeTheme(callback: () => void): () => void {
  if (typeof document === 'undefined') return () => {}
  const query = lightQuery()
  query?.addEventListener('change', callback)
  const observer = new MutationObserver(callback)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  return () => {
    query?.removeEventListener('change', callback)
    observer.disconnect()
  }
}

let shown: ResolvedTheme | undefined
let following: (() => void) | undefined

/** Puts the look on the page: <html data-theme>, the color scheme, the browser's bar and, in the Android app, the status bar's icons. */
function show(theme: ResolvedTheme) {
  const root = document.documentElement
  root.dataset.theme = theme
  root.style.colorScheme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme])
  if (shown === theme) return
  shown = theme
  // Light: dark icons on the light bar. The plugin is part of Capacitor's core, already in the installed app.
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('SystemBars')) {
    SystemBars.setStyle({ style: theme === 'light' ? SystemBarsStyle.Light : SystemBarsStyle.Dark }).catch(() => {})
  }
}

/** Applies the chosen look and keeps it on this device; 'system' follows the device's mode as it changes. */
export function applyTheme(theme: Theme): void {
  if (typeof document === 'undefined') return
  try {
    localStorage.setItem(THEME_KEY, theme)
  } catch {
    // Private mode or full: the choice still comes from the settings on the next start.
  }
  following?.()
  following = undefined
  const query = lightQuery()
  show(resolveTheme(theme, query?.matches ?? false))
  if (theme === 'system' && query) {
    const changed = () => show(resolveTheme('system', query.matches))
    query.addEventListener('change', changed)
    following = () => query.removeEventListener('change', changed)
  }
}
