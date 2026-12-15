import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const plugin = vi.hoisted(() => ({
  availability: vi.fn(async () => ({ status: 'available' as const })),
  checkAccess: vi.fn(async () => ({
    granted: ['weight', 'sleep'],
    history: false,
    historyAvailable: false,
    background: true,
    backgroundAvailable: true,
  })),
  requestAccess: vi.fn(),
  readBody: vi.fn(async () => ({
    samples: [{ type: 'weight', id: 'balanca-1', time: Date.UTC(2026, 11, 15, 10, 15), value: 65.6, origin: 'com.xiaomi.hm.health' }],
  })),
  readSleep: vi.fn(async () => ({ sessions: [] })),
}))
vi.mock('./plugin', () => ({ HealthConnect: plugin, isAndroidApp: () => true }))

const wake = vi.hoisted(() => ({ jobs: [] as (() => Promise<unknown>)[] }))
vi.mock('../../sync/background', () => ({ onWake: (job: () => Promise<unknown>) => void wake.jobs.push(job) }))

// The app is off the screen the whole time: the page started without coming to it.
vi.mock('../../lib/screen', () => ({ onScreen: () => false, onScreenChange: () => undefined }))

let sync: typeof import('./sync')
let db: typeof import('../../db/schema').db

beforeEach(async () => {
  vi.resetModules()
  wake.jobs = []
  ;({ db } = await import('../../db/schema'))
  await db.weights.clear()
  await db.meta.clear()
  sync = await import('./sync')
})
afterEach(() => {
  vi.clearAllMocks()
})

describe('Health Connect with the app off the screen', () => {
  it('asks what it may read and imports, in a page that never came to the screen', async () => {
    sync.startHealthConnectSync()
    expect(wake.jobs).toHaveLength(1)

    await wake.jobs[0]()

    expect(plugin.checkAccess).toHaveBeenCalled()
    expect(plugin.readBody).toHaveBeenCalledTimes(1)
    expect((await db.weights.toArray()).map((weight) => weight.id)).toHaveLength(1)
    const meta = (await db.meta.get('healthConnect'))?.value as { lastBackgroundAt?: number }
    expect(meta.lastBackgroundAt).toBeTypeOf('number')
  })

  it("doesn't read without the background permission", async () => {
    plugin.checkAccess.mockResolvedValueOnce({
      granted: ['weight', 'sleep'],
      history: false,
      historyAvailable: false,
      background: false,
      backgroundAvailable: true,
    })
    sync.startHealthConnectSync()
    await wake.jobs[0]()
    expect(plugin.readBody).not.toHaveBeenCalled()
  })

  it('waits 30 minutes between imports', async () => {
    sync.startHealthConnectSync()
    await wake.jobs[0]()
    await wake.jobs[0]()
    expect(plugin.readBody).toHaveBeenCalledTimes(1)
  })
})
