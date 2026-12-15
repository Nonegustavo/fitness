import { Capacitor, registerPlugin } from '@capacitor/core'
import { useSyncExternalStore } from 'react'

/**
 * The side handle of the Android app (EdgeHandle.kt, EdgePanel.kt): a tab on the edge of the screen, over
 * any app, pulled to open the panel (painel.html) over a dimmed screen. Two sides talk to it:
 *
 * - The panel page, in a WebView of its own over the other apps, through `window.nonePanel`. It shares
 *   this app's storage (same origin), so it reads the app's database and its sign-in directly.
 * - Ajustes, in the app, through the `EdgePanel` plugin: the switch, the permission and the side.
 */

declare global {
  /** Only in the panel's own WebView. */
  var nonePanel:
    | {
        /** Closes the panel (the page has already played its way out). */
        close(): void
        /** Opens an app's link (fitness://, nonecash://, nonetask://) and closes the panel; false when it didn't open. */
        open(url: string): boolean
        /** "left" or "right": the edge the handle is on, where the panel comes from. */
        side(): string
        /** A light tap under the finger. Missing in the APKs before the workout could be done here. */
        tap?(): void
        /**
         * The link schemes `open` takes, comma separated ("fitness,nonecash,nonetask,nonenote"). Missing in the
         * APKs before NoneNote and the other apps could be opened from here.
         */
        schemes?(): string
        /** The phone's apps that open from the launcher, as JSON `[{ id, label }]` (id: the package). Same APKs. */
        apps?(): string
        /** An app's icon as a PNG data URL, or "" when there's none. Same APKs. */
        appIcon?(id: string): string
        /** Opens that app as from its icon and closes the panel; false when it didn't open. Same APKs. */
        launch?(id: string): boolean
      }
    | undefined
  /** Native → panel page: the panel was shown again (its WebView is kept for a while after closing). */
  var panelOpened: (() => void) | undefined
  /** Native → panel page: Back. "handled" when the page closes something itself. */
  var panelBack: (() => string) | undefined
}

export type PanelSide = 'left' | 'right'

/** The panel's colors; "system" follows the phone. */
export type PanelTheme = 'dark' | 'light' | 'system'

/** The handle's bar, in dp (about a CSS pixel): height, thickness and distance from the screen's edge. */
export interface HandleSize {
  height: number
  width: number
  gap: number
}

export const HANDLE_LIMITS: Record<keyof HandleSize, { min: number; max: number }> = {
  height: { min: 16, max: 160 },
  width: { min: 2, max: 24 },
  gap: { min: 0, max: 24 },
}

export interface EdgePanelStatus {
  /** The handle is wanted (Ajustes). */
  enabled: boolean
  /** Android's "Exibir sobre outros apps" is granted. */
  permission: boolean
  side: PanelSide
  /** Missing in the first APK with the handle. */
  theme?: PanelTheme
  /** Missing in the APKs before the size could be chosen. */
  handle?: HandleSize
  /**
   * The handle opens by pulling only, and stays over the app too. Missing in the APKs before, where a tap
   * opened it and it hid while the app was on screen.
   */
  pullOnly?: boolean
  /** A Xiaomi (HyperOS): opening apps from the panel may need one more permission there. */
  xiaomi: boolean
}

interface EdgePanelPlugin {
  status(): Promise<EdgePanelStatus>
  setEnabled(options: { enabled: boolean }): Promise<EdgePanelStatus>
  setSide(options: { side: PanelSide }): Promise<EdgePanelStatus>
  setTheme(options: { theme: PanelTheme }): Promise<EdgePanelStatus>
  setHandle(options: HandleSize): Promise<EdgePanelStatus>
  /** Android's screen for "Exibir sobre outros apps". */
  askPermission(): Promise<void>
  /** The app's page in the phone's settings (on a Xiaomi, its other permissions are there). */
  openAppSettings(): Promise<void>
  /** Opens the panel now, over the app, to try it. */
  open(): Promise<void>
}

export const EdgePanel = registerPlugin<EdgePanelPlugin>('EdgePanel')

/** Only in an APK that has the handle. */
export const edgePanelSupported = (): boolean =>
  Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('EdgePanel')

let status: EdgePanelStatus | undefined
const listeners = new Set<() => void>()

function setStatus(next: EdgePanelStatus | undefined) {
  status = next
  for (const listener of listeners) listener()
}

export async function refreshEdgePanel(): Promise<void> {
  if (!edgePanelSupported()) return
  try {
    setStatus(await EdgePanel.status())
  } catch {
    setStatus(undefined)
  }
}

export async function setEdgePanelEnabled(enabled: boolean): Promise<void> {
  if (edgePanelSupported()) setStatus(await EdgePanel.setEnabled({ enabled }))
}

export async function setEdgePanelSide(side: PanelSide): Promise<void> {
  if (edgePanelSupported()) setStatus(await EdgePanel.setSide({ side }))
}

export async function setEdgePanelTheme(theme: PanelTheme): Promise<void> {
  if (edgePanelSupported()) setStatus(await EdgePanel.setTheme({ theme }))
}

export async function setEdgePanelHandle(size: HandleSize): Promise<void> {
  if (edgePanelSupported()) setStatus(await EdgePanel.setHandle(size))
}

export function useEdgePanelStatus(): EdgePanelStatus | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => status,
  )
}

/** Inside the panel: the edge it comes from (the right one outside Android, as in the tests). */
export const panelSide = (): PanelSide => (globalThis.nonePanel?.side() === 'left' ? 'left' : 'right')

/** Inside the panel: closes it. Outside Android (a browser, the tests) there is nothing to close. */
export const closePanel = (): void => globalThis.nonePanel?.close()

/** Inside the panel: opens a link of one of the apps. */
export const openLink = (url: string): boolean => globalThis.nonePanel?.open(url) ?? false

/** The schemes the APKs before NoneNote's took. */
const FIRST_SCHEMES = ['fitness', 'nonecash', 'nonetask']

/**
 * Whether the installed APK opens this link. Outside Android (a browser, the tests) every link counts, as
 * nothing opens there anyway.
 */
export function canOpenLink(url: string): boolean {
  const page = globalThis.nonePanel
  if (!page) return true
  const scheme = url.split(':', 1)[0]
  const schemes = page.schemes ? page.schemes().split(',') : FIRST_SCHEMES
  return schemes.includes(scheme)
}

/** An app of the phone, as the launcher shows it. */
export interface PhoneApp {
  /** Its package (com.whatsapp). */
  id: string
  label: string
}

/** Whether the installed APK opens other apps (the "Aplicativos" widget); outside Android, no. */
export const canLaunchApps = (): boolean => typeof globalThis.nonePanel?.launch === 'function'

/** The phone's apps, by name; empty when the APK can't list them. */
export function phoneApps(): PhoneApp[] {
  try {
    const list = JSON.parse(globalThis.nonePanel?.apps?.() ?? '[]') as unknown
    if (!Array.isArray(list)) return []
    return list
      .filter((app): app is PhoneApp => typeof app?.id === 'string' && typeof app?.label === 'string')
      .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))
  } catch {
    return []
  }
}

const icons = new Map<string, string>()

/** An app's icon (a data URL), read once per opening of the panel's page; "" when there's none. */
export function appIcon(id: string): string {
  if (!icons.has(id)) icons.set(id, globalThis.nonePanel?.appIcon?.(id) ?? '')
  return icons.get(id)!
}

/** Opens a phone's app; false when it didn't (gone, or an APK that can't). */
export const launchApp = (id: string): boolean => globalThis.nonePanel?.launch?.(id) ?? false
