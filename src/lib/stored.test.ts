import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { storedValue } from './stored'

/** A page of the app: its own listeners, over the storage all pages share. */
function page(storage: Map<string, string>) {
  const window = new EventTarget()
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const enter = () => {
    vi.stubGlobal('window', window)
    vi.stubGlobal('document', document)
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => void storage.set(key, value),
      removeItem: (key: string) => void storage.delete(key),
    })
  }
  return {
    enter,
    hears: (key: string | null) => window.dispatchEvent(Object.assign(new Event('storage'), { key })),
    comesBack: () => document.dispatchEvent(new Event('visibilitychange')),
  }
}

describe('storedValue', () => {
  let storage: Map<string, string>
  beforeEach(() => (storage = new Map()))
  afterEach(() => vi.unstubAllGlobals())

  it('follows what the other page sets and forgets, and keeps quiet about its own', () => {
    const app = page(storage)
    const panel = page(storage)
    const appChanged = vi.fn()
    const panelChanged = vi.fn()
    app.enter()
    const inApp = storedValue<number>('descanso', appChanged)
    panel.enter()
    const inPanel = storedValue<number>('descanso', panelChanged)

    inPanel.set(90)
    expect(panelChanged).not.toHaveBeenCalled()
    expect(inApp.get()).toBeNull()
    app.hears('outra-coisa')
    expect(appChanged).not.toHaveBeenCalled()
    app.hears('descanso')
    expect(inApp.get()).toBe(90)
    expect(appChanged).toHaveBeenCalledTimes(1)
    // Told again, with nothing new.
    app.hears('descanso')
    app.comesBack()
    expect(appChanged).toHaveBeenCalledTimes(1)

    app.enter()
    inApp.set(null)
    // Suspended meanwhile, the panel finds out when it's back on screen.
    panel.comesBack()
    expect(inPanel.get()).toBeNull()
    expect(panelChanged).toHaveBeenCalledTimes(1)
  })

  it('drops what no longer counts when it is read, and what it cannot read', () => {
    const app = page(storage)
    app.enter()
    storage.set('velho', '5')
    storage.set('quebrado', '{')
    expect(storedValue<number>('velho', vi.fn(), (value) => (value > 10 ? value : null)).get()).toBeNull()
    expect(storedValue<number>('quebrado', vi.fn()).get()).toBeNull()
  })

  it('still works for this page with the storage blocked', () => {
    const blocked = () => {
      throw new Error('bloqueado')
    }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
    const value = storedValue<number>('descanso', vi.fn())
    value.set(60)
    expect(value.get()).toBe(60)
  })
})
