import 'fake-indexeddb/auto'
import { liveQuery } from 'dexie'
import { describe, expect, it, vi } from 'vitest'
import { FitnessDB } from './schema'
import { releaseWhenSuspended } from './suspend'

// The page's window and document, there before Dexie loads (it listens to the window from the start).
vi.hoisted(() => {
  const page = new EventTarget()
  Object.assign(globalThis, {
    addEventListener: page.addEventListener.bind(page),
    removeEventListener: page.removeEventListener.bind(page),
    dispatchEvent: page.dispatchEvent.bind(page),
    document: Object.assign(new EventTarget(), { visibilityState: 'visible' }),
  })
})

const meta = { updatedAt: 1, deleted: 0, dirty: 0 } as const
const glass = (id: string) => ({ id, date: '2026-11-01', time: 1, ml: 250, ...meta })
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const suspend = () => document.dispatchEvent(new Event('freeze'))
const goOn = () => document.dispatchEvent(new Event('resume'))

/** The other page: its own connection to the same database, writing one row. */
async function writeFromAnotherPage(name: string, id: string): Promise<void> {
  const connection = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error as Error)
  })
  await new Promise<void>((resolve) => {
    const transaction = connection.transaction('waterLogs', 'readwrite')
    transaction.objectStore('waterLogs').put(glass(id))
    transaction.oncomplete = () => resolve()
  })
  connection.close()
}

describe('releaseWhenSuspended', () => {
  it('a suspended page doesn’t hold back what another page writes', async () => {
    const db = new FitnessDB('suspend-held')
    releaseWhenSuspended(db)
    await db.open()
    // A read that never ends, as the suspended page's: its answers stop coming.
    const reading = db
      .transaction('r', db.waterLogs, async () => {
        for (;;) await db.waterLogs.count()
      })
      .then(
        () => 'ended',
        (error: Error) => error.name,
      )
    await pause(20)

    let written = false
    const writing = writeFromAnotherPage('suspend-held', 'w1').then(() => (written = true))
    await pause(50)
    expect(written).toBe(false)

    suspend()
    await writing
    expect(written).toBe(true)
    // Whoever was reading is told, and isn't left waiting.
    expect(await reading).toBe('AbortError')
  })

  it('back on, the page has what changed meanwhile and goes on working', async () => {
    const db = new FitnessDB('suspend-back')
    releaseWhenSuspended(db)
    const counts: number[] = []
    const watching = liveQuery(() => db.waterLogs.count()).subscribe((count) => counts.push(count))
    await vi.waitFor(() => expect(counts).toEqual([0]))

    suspend()
    expect(db.isOpen()).toBe(false)
    await writeFromAnotherPage('suspend-back', 'w1')
    await pause(20)
    expect(counts).toEqual([0])

    goOn()
    await vi.waitFor(() => expect(counts.at(-1)).toBe(1))
    await db.waterLogs.put(glass('w2'))
    await vi.waitFor(() => expect(counts.at(-1)).toBe(2))

    // Only once: the visibility change that follows doesn't read it all again.
    const before = counts.length
    document.dispatchEvent(new Event('visibilitychange'))
    await pause(20)
    expect(counts).toHaveLength(before)
    watching.unsubscribe()
  })
})
