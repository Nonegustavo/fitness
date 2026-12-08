import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { scheduleSummaries } from './summarySchedule'

const QUIET = 1000

/**
 * The schedule wired to fake triggers; `build` saves (a local change) unless told otherwise. `ready`
 * starts the run with its first sync done, as the app is a moment after it opens.
 */
function setup({ ready = true } = {}) {
  const local: (() => void)[] = []
  const hidden: (() => void)[] = []
  const sync: (() => void)[] = []
  let isReady = false
  let day = '2026-12-08'
  let next: { saves: boolean; fails: boolean; wait?: Promise<void> } = { saves: true, fails: false }
  const change = () => local.forEach((listener) => listener())
  const build = vi.fn(async () => {
    const { saves, fails, wait } = next
    if (wait) await wait
    if (fails) throw new Error('falhou')
    if (saves) change()
  })
  scheduleSummaries(
    {
      onLocalChange: (listener) => local.push(listener),
      onHidden: (listener) => hidden.push(listener),
      onSyncChange: (listener) => sync.push(listener),
      ready: () => isReady,
      today: () => day,
      build,
    },
    QUIET,
  )
  const synced = () => {
    isReady = true
    sync.forEach((listener) => listener())
  }
  if (ready) synced()
  return {
    build,
    change,
    hide: () => hidden.forEach((listener) => listener()),
    synced,
    signOut: () => {
      isReady = false
    },
    newDay: () => {
      day = '2026-12-09'
    },
    nextBuild: (options: Partial<typeof next>) => {
      next = { saves: true, fails: false, ...options }
    },
    wait: (ms: number) => vi.advanceTimersByTimeAsync(ms),
  }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('scheduleSummaries', () => {
  it('builds once per run, a while after the first sync, even with nothing changed', async () => {
    const s = setup({ ready: false })
    await s.wait(10 * QUIET)
    expect(s.build).not.toHaveBeenCalled()
    s.synced()
    await s.wait(QUIET - 1)
    expect(s.build).not.toHaveBeenCalled()
    await s.wait(1)
    expect(s.build).toHaveBeenCalledTimes(1)
    // The next syncs (every minute) don't build again.
    s.synced()
    await s.wait(10 * QUIET)
    expect(s.build).toHaveBeenCalledTimes(1)
  })

  it('waits for the data to stay still, each change pushing the build back', async () => {
    const s = setup()
    await s.wait(QUIET)
    s.build.mockClear()
    s.change()
    await s.wait(QUIET / 2)
    s.change()
    await s.wait(QUIET - 1)
    expect(s.build).not.toHaveBeenCalled()
    await s.wait(1)
    expect(s.build).toHaveBeenCalledTimes(1)
  })

  it('does not take its own save for a change', async () => {
    const s = setup()
    await s.wait(QUIET)
    expect(s.build).toHaveBeenCalledTimes(1)
    await s.wait(10 * QUIET)
    expect(s.build).toHaveBeenCalledTimes(1)
  })

  it('builds at once when the app goes to the background, only if something changed', async () => {
    const s = setup()
    s.change()
    s.hide()
    await s.wait(0)
    expect(s.build).toHaveBeenCalledTimes(1)
    // The quiet timer was dropped with it.
    await s.wait(10 * QUIET)
    expect(s.build).toHaveBeenCalledTimes(1)
    s.hide()
    await s.wait(0)
    expect(s.build).toHaveBeenCalledTimes(1)
  })

  it('never builds before the first sync, nor signed out', async () => {
    const s = setup({ ready: false })
    s.change()
    s.hide()
    await s.wait(10 * QUIET)
    expect(s.build).not.toHaveBeenCalled()
    s.synced()
    s.signOut()
    s.hide()
    await s.wait(10 * QUIET)
    expect(s.build).not.toHaveBeenCalled()
  })

  it('builds again after a change made while it was building, and never twice at once', async () => {
    const s = setup()
    let finish = () => {}
    s.nextBuild({ wait: new Promise<void>((resolve) => (finish = resolve)) })
    s.hide()
    await s.wait(0)
    s.change()
    s.hide()
    await s.wait(10 * QUIET)
    expect(s.build).toHaveBeenCalledTimes(1)
    s.nextBuild({})
    finish()
    await s.wait(0)
    await s.wait(QUIET)
    expect(s.build).toHaveBeenCalledTimes(2)
  })

  it('counts the save as a change when another write took its place', async () => {
    const s = setup()
    let finish = () => {}
    s.nextBuild({ wait: new Promise<void>((resolve) => (finish = resolve)) })
    s.hide()
    await s.wait(0)
    // A write lands while the summary is being built, before its save: one build more, never one less.
    s.change()
    finish()
    await s.wait(QUIET)
    expect(s.build).toHaveBeenCalledTimes(2)
  })

  it('builds a new day’s summary with nothing changed: after the next sync, or at once in the background', async () => {
    const s = setup()
    await s.wait(QUIET)
    expect(s.build).toHaveBeenCalledTimes(1)
    // Past midnight with the app open: the next sync (one a minute) starts the wait.
    s.newDay()
    await s.wait(10 * QUIET)
    expect(s.build).toHaveBeenCalledTimes(1)
    s.synced()
    await s.wait(QUIET)
    expect(s.build).toHaveBeenCalledTimes(2)
    s.hide()
    await s.wait(0)
    expect(s.build).toHaveBeenCalledTimes(2)

    const t = setup()
    await t.wait(QUIET)
    t.newDay()
    t.hide()
    await t.wait(0)
    expect(t.build).toHaveBeenCalledTimes(2)
  })

  it('does not retry a failed build in a loop, only at the next change', async () => {
    const s = setup()
    s.nextBuild({ fails: true })
    s.hide()
    await s.wait(0)
    expect(s.build).toHaveBeenCalledTimes(1)
    await s.wait(10 * QUIET)
    expect(s.build).toHaveBeenCalledTimes(1)
    s.nextBuild({})
    s.hide()
    await s.wait(0)
    expect(s.build).toHaveBeenCalledTimes(2)
  })
})
