import { afterEach, describe, expect, it, vi } from 'vitest'
import { backStep, keepOneEntry } from './back'

describe('backStep', () => {
  it('closes what is open before anything else, on the first screen too', () => {
    expect(backStep({ open: true, parent: true, pathname: '/x/1' })).toBe('close')
    expect(backStep({ open: true, parent: false, pathname: '/' })).toBe('close')
  })

  it("follows the screen's own way back, and without one goes to the first screen", () => {
    expect(backStep({ open: false, parent: true, pathname: '/x/1' })).toBe('parent')
    expect(backStep({ open: false, parent: false, pathname: '/x' })).toBe('home')
  })

  it('leaves the app from the first screen', () => {
    expect(backStep({ open: false, parent: false, pathname: '/' })).toBe('leave')
  })
})

describe('keepOneEntry', () => {
  afterEach(() => vi.unstubAllGlobals())

  const setUp = () => {
    let popstate: (event: { state: unknown; stopImmediatePropagation: () => void }) => void = () => {}
    const back = vi.fn()
    const location = { hash: '#/' }
    vi.stubGlobal('window', { addEventListener: (_: string, listener: typeof popstate) => (popstate = listener) })
    vi.stubGlobal('history', { back })
    vi.stubGlobal('location', location)
    const navigate = vi.fn(async () => {})
    const router = { navigate, state: { location: { pathname: '/', search: '' } } } as unknown as Parameters<typeof keepOneEntry>[0]
    keepOneEntry(router)
    return { router, navigate, back, location, pop: (state: unknown) => { const stop = vi.fn(); popstate({ state, stopImmediatePropagation: stop }); return stop } }
  }

  it('replaces the address instead of adding to the history', () => {
    const { router, navigate } = setUp()
    void router.navigate('/x', { state: 1 })
    expect(navigate).toHaveBeenLastCalledWith('/x', { state: 1, replace: true })
    void router.navigate(-1)
    expect(navigate).toHaveBeenLastCalledWith(-1)
  })

  it('opens a screen asked for by the address in place of the one there, once', () => {
    const { navigate, back, location, pop } = setUp()
    location.hash = '#/x?novo=1'
    expect(pop(null)).toHaveBeenCalled()
    expect(back).toHaveBeenCalledTimes(1)
    expect(navigate).not.toHaveBeenCalled()
    location.hash = '#/'
    expect(pop({ idx: 0 })).toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenLastCalledWith('/x?novo=1', { replace: true })
    // The router's own steps go through.
    expect(pop({ idx: 0 })).not.toHaveBeenCalled()
  })
})
