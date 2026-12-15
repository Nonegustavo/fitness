import { afterEach, describe, expect, it } from 'vitest'
import { canLaunchApps, canOpenLink, phoneApps } from './native'
import { toggleApp, MAX_APPS } from './PanelEditor'
import { booksOf } from './remote'

afterEach(() => {
  globalThis.nonePanel = undefined
})

const panel = (extra: Partial<NonNullable<typeof globalThis.nonePanel>> = {}) => {
  globalThis.nonePanel = { close() {}, open: () => true, side: () => 'right', ...extra }
}

describe('what the installed APK opens', () => {
  it('takes every link outside Android', () => {
    expect(canOpenLink('nonenote://app/nova')).toBe(true)
    expect(canLaunchApps()).toBe(false)
  })

  it('knows the older APKs open only the first three apps', () => {
    panel()
    expect(canOpenLink('nonetask://app/')).toBe(true)
    expect(canOpenLink('nonenote://app/nova')).toBe(false)
  })

  it('asks the newer APKs', () => {
    panel({ schemes: () => 'fitness,nonecash,nonetask,nonenote', launch: () => true })
    expect(canOpenLink('nonenote://app/nova')).toBe(true)
    expect(canLaunchApps()).toBe(true)
  })

  it('lists the phone’s apps by name, skipping what it can’t read', () => {
    panel({ apps: () => JSON.stringify([{ id: 'b.app', label: 'Zeta' }, { id: 'a.app', label: 'Alfa' }, { id: 3 }]) })
    expect(phoneApps().map((app) => app.label)).toEqual(['Alfa', 'Zeta'])
    panel({ apps: () => 'not json' })
    expect(phoneApps()).toEqual([])
  })
})

describe('the chosen apps', () => {
  it('adds at the end, takes out, and stops at the limit', () => {
    expect(toggleApp(undefined, { id: 'a', label: 'A' })).toEqual([{ id: 'a', label: 'A' }])
    expect(toggleApp([{ id: 'a', label: 'A' }], { id: 'a', label: 'A' })).toEqual([])
    const full = Array.from({ length: MAX_APPS }, (_, i) => ({ id: `${i}`, label: `${i}` }))
    expect(toggleApp(full, { id: 'x', label: 'X' })).toHaveLength(MAX_APPS)
  })
})

describe('NoneNote’s books', () => {
  it('keeps the named ones, in the app’s order', () => {
    const books = booksOf([
      { id: '2', data: { name: 'Trabalho', order: 1, color: 'blue' } },
      { id: '1', data: { name: ' Casa ', order: 0 } },
      { id: '3', data: { name: '' } },
      { id: '4', data: null },
    ])
    expect(books.map((book) => book.name)).toEqual(['Casa', 'Trabalho'])
  })
})
