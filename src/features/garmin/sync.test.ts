import 'fake-indexeddb/auto'
import { Encoder, Profile, type Mesg } from '@garmin/fitsdk'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../db/schema'
import type { Activity } from '../../db/types'

const files = vi.hoisted(() => new Map<number, Uint8Array | Error>())
const asked = vi.hoisted((): number[] => [])

vi.mock('../../sync/supabase', () => ({ supabase: {}, supabaseRemote: () => ({}) }))
vi.mock('../../sync/controller', () => ({
  getSyncState: () => ({ configured: true, email: 'a@b.c', expired: false, phase: 'idle', lastSyncAt: 1 }),
  onSyncStateChange: () => () => undefined,
  syncNow: async () => undefined,
}))
vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  garminFile: async (id: number) => {
    asked.push(id)
    const file = files.get(id)
    if (file instanceof Uint8Array) return file
    throw file ?? new Error('?')
  },
}))

const { GarminError } = await import('./api')
const { fillPastEfforts, getGarminState } = await import('./sync')

const START = Date.UTC(2026, 11, 1, 9)

/** A run's file as the watch writes it, with the effort answered at the end (times 10). */
function fit(workoutRpe?: number): Uint8Array {
  const encoder = new Encoder()
  const write = (mesgNum: number, fields: object) => encoder.onMesg(mesgNum, fields as Mesg)
  write(Profile.MesgNum.FILE_ID, { type: 'activity', manufacturer: 'garmin', serialNumber: 1, timeCreated: new Date(START) })
  write(Profile.MesgNum.SESSION, {
    timestamp: new Date(START + 60_000),
    startTime: new Date(START),
    totalElapsedTime: 60,
    totalTimerTime: 60,
    sport: 'running',
    ...(workoutRpe !== undefined && { workoutRpe }),
  })
  return encoder.close()
}

const run = (garminId: number, changes: Partial<Activity> = {}): Activity => ({
  id: `r${garminId}`,
  garminId,
  date: '2026-12-01',
  sport: 'running',
  startTime: START - garminId * 86_400_000,
  elapsedSec: 60,
  timerSec: 60,
  distanceM: 200,
  notes: 'Boa',
  laps: [],
  hasTrack: false,
  updatedAt: 1,
  deleted: 0,
  dirty: 0,
  ...changes,
})

describe('fillPastEfforts', () => {
  beforeEach(async () => {
    await Promise.all([db.activities.clear(), db.meta.clear()])
    files.clear()
    asked.length = 0
  })

  it("fills the empty efforts from the files, once each, and touches nothing else", async () => {
    await db.activities.bulkPut([run(1), run(2), run(3, { effort: 7 }), run(4), run(5)])
    files.set(1, fit(40)).set(2, fit()).set(4, new GarminError('sem arquivo', 404)).set(5, new Uint8Array(20))
    await fillPastEfforts()

    expect(asked).toEqual([1, 2, 4, 5])
    expect(await db.activities.get('r1')).toEqual({ ...run(1), effort: 4, dirty: 1, updatedAt: expect.any(Number) })
    // No answer, told by the user, no file, unreadable: as they were.
    for (const row of [run(2), run(3, { effort: 7 }), run(4), run(5)]) expect(await db.activities.get(row.id)).toEqual(row)
    expect(getGarminState()).toMatchObject({ phase: 'idle', message: 'Esforço preenchido em 1 de 4 corridas.' })

    asked.length = 0
    await fillPastEfforts()
    expect(asked).toEqual([])
  })

  it('stops when Garmin stops answering, and goes on from there the next time', async () => {
    await db.activities.bulkPut([run(1), run(2)])
    files.set(1, fit(50)).set(2, new GarminError('O Garmin pediu uma pausa.', 429))
    await fillPastEfforts()
    expect(getGarminState()).toMatchObject({
      phase: 'error',
      message: 'Esforço preenchido em 1 de 1 corrida. Parou antes do fim: O Garmin pediu uma pausa.',
    })

    asked.length = 0
    files.set(2, fit(30))
    await fillPastEfforts()
    expect(asked).toEqual([2])
    expect((await db.activities.get('r2'))?.effort).toBe(3)
  })
})
