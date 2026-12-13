import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onAppResume, onScreen, onScreenChange, wokenUp } from './screen'

class FakeDocument extends EventTarget {
  visibilityState: DocumentVisibilityState = 'visible'
  turn(state: DocumentVisibilityState) {
    this.visibilityState = state
    this.dispatchEvent(new Event('visibilitychange'))
  }
}

let page: FakeDocument
beforeEach(() => {
  page = new FakeDocument()
  vi.stubGlobal('document', page)
})
afterEach(() => vi.unstubAllGlobals())

describe('in the browser', () => {
  it("is the page's own visibility", () => {
    const changes: boolean[] = []
    onScreenChange((on) => changes.push(on))
    page.turn('hidden')
    expect([onScreen(), wokenUp()]).toEqual([false, false])
    page.turn('visible')
    expect([onScreen(), wokenUp()]).toEqual([true, false])
    expect(changes).toEqual([false, true])
  })
})

describe('in the Android app', () => {
  let app: { on: boolean }
  beforeEach(() => {
    app = { on: true }
    vi.stubGlobal('fitnessScreen', { isOn: () => app.on })
  })
  const leave = () => {
    app.on = false
    page.turn('hidden')
  }

  it('a page woken in the background is not the user coming back', () => {
    const changes: boolean[] = []
    const resumed = vi.fn()
    onScreenChange((on) => changes.push(on))
    onAppResume(resumed)
    leave()
    // The service wakes it: visible, and the WebView's own "resume" as it goes on.
    page.turn('visible')
    page.dispatchEvent(new Event('resume'))
    expect([onScreen(), wokenUp()]).toEqual([false, true])
    page.turn('hidden')
    expect([onScreen(), wokenUp()]).toEqual([false, false])
    expect(changes).toEqual([false])
    expect(resumed).not.toHaveBeenCalled()
  })

  it('tells the user coming back', () => {
    const changes: boolean[] = []
    const resumed = vi.fn()
    onScreenChange((on) => changes.push(on))
    onAppResume(resumed)
    leave()
    app.on = true
    page.dispatchEvent(new Event('resume'))
    page.turn('visible')
    expect(changes).toEqual([false, true])
    expect(resumed).toHaveBeenCalledTimes(1)
  })

  it('tells the user coming back while the page was awake, with no change in its visibility', () => {
    const changes: boolean[] = []
    onScreenChange((on) => changes.push(on))
    leave()
    page.turn('visible')
    app.on = true
    page.dispatchEvent(new Event('resume'))
    expect(changes).toEqual([false, true])
  })
})
