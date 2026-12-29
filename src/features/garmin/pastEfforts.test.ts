import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../../db/schema'
import type { Activity } from '../../db/types'
import { fillEffort, runsWithoutEffort } from './pastEfforts'

const run = (id: string, changes: Partial<Activity> = {}): Activity => ({
  id,
  garminId: Number(id.slice(1)),
  date: '2026-12-01',
  sport: 'running',
  startTime: Number(id.slice(1)),
  elapsedSec: 1800,
  timerSec: 1800,
  laps: [],
  hasTrack: false,
  updatedAt: 1,
  deleted: 0,
  dirty: 0,
  ...changes,
})

describe('runsWithoutEffort', () => {
  it('has the runs from Garmin with no effort, newest first', () => {
    const activities = [
      run('r1'),
      run('r2', { effort: 5 }),
      run('r3', { deleted: 1 }),
      run('r4', { sport: 'training', subSport: 'strengthTraining' }),
      run('r5', { garminId: undefined }),
      run('r6', { subSport: 'treadmill' }),
    ]
    expect(runsWithoutEffort(activities).map(({ id }) => id)).toEqual(['r6', 'r1'])
    expect(runsWithoutEffort(activities, [6]).map(({ id }) => id)).toEqual(['r1'])
  })
})

describe('fillEffort', () => {
  beforeEach(() => db.activities.clear())

  it('writes only the effort, marked for sync', async () => {
    const before = run('r1', { notes: 'Boa', gearId: 'p1' })
    await db.activities.put(before)
    expect(await fillEffort('r1', 4)).toBe(true)
    const { updatedAt, ...after } = (await db.activities.get('r1'))!
    expect(after).toEqual({ ...before, effort: 4, dirty: 1, updatedAt: undefined })
    expect(updatedAt).toBeGreaterThan(1)
  })

  it('leaves the effort the user told, and a deleted run', async () => {
    await db.activities.bulkPut([run('r1', { effort: 7 }), run('r2', { deleted: 1 })])
    expect(await fillEffort('r1', 4)).toBe(false)
    expect(await fillEffort('r2', 4)).toBe(false)
    expect(await fillEffort('r3', 4)).toBe(false)
    expect((await db.activities.get('r1'))?.effort).toBe(7)
    expect((await db.activities.get('r1'))?.updatedAt).toBe(1)
    expect((await db.activities.get('r2'))?.effort).toBeUndefined()
  })
})
