import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const plugin = vi.hoisted(() => ({
  status: vi.fn(async () => ({ enabled: true, running: true, batteryUnrestricted: true, xiaomi: true })),
  rest: vi.fn(async () => undefined),
}))
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => 'android', isPluginAvailable: () => true },
  registerPlugin: () => plugin,
}))

class FakeDocument extends EventTarget {
  visibilityState: DocumentVisibilityState = 'visible'
  turn(state: DocumentVisibilityState) {
    this.visibilityState = state
    this.dispatchEvent(new Event('visibilitychange'))
  }
}

let page: FakeDocument
let app: { on: boolean }
let background: typeof import('./background')

beforeEach(async () => {
  vi.useFakeTimers()
  page = new FakeDocument()
  app = { on: true }
  vi.stubGlobal('document', page)
  vi.stubGlobal('fitnessScreen', { isOn: () => app.on })
  vi.resetModules()
  background = await import('./background')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('a page woken by the service', () => {
  it('does the jobs in order, one failing or not, and says when it is done', async () => {
    const done: string[] = []
    background.onWake(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2_000))
      done.push('sync')
    })
    background.onWake(async () => {
      throw new Error('Garmin fora do ar')
    })
    background.onWake(async () => void done.push('health'))
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    background.startBackground()

    app.on = false
    page.turn('hidden')
    expect(done).toEqual([])
    page.turn('visible')
    await vi.advanceTimersByTimeAsync(2_000)
    expect(done).toEqual(['sync', 'health'])
    // Not at once: what the jobs brought is still being sent.
    expect(plugin.rest).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(plugin.rest).toHaveBeenCalledTimes(1)
  })

  it('leaves the jobs alone when it is the user coming back', async () => {
    const job = vi.fn(async () => undefined)
    background.onWake(job)
    background.startBackground()
    app.on = false
    page.turn('hidden')
    app.on = true
    page.turn('visible')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(job).not.toHaveBeenCalled()
    expect(plugin.rest).not.toHaveBeenCalled()
  })
})
