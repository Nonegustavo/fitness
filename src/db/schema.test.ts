import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'
import { FitnessDB, PULL_CURSOR } from './schema'

describe('FitnessDB', () => {
  it('seeds the defaults on a new database', async () => {
    const db = new FitnessDB('fresh')
    expect(await db.exercises.count()).toBeGreaterThan(40)
    expect(await db.waterContainers.count()).toBe(3)
  })

  it('upgrades a version 1 database (the first release) without losing data', async () => {
    const old = new Dexie('from-v1')
    old.version(1).stores({
      weights: 'id, date, dirty',
      measurements: 'id, date, dirty',
      waterContainers: 'id, dirty',
      waterLogs: 'id, date, dirty',
      habits: 'id, dirty',
      habitLogs: 'id, date, habitId, dirty',
      settings: 'id, dirty',
      meta: 'key',
    })
    await old.table('weights').add({ id: 'w1', date: '2026-11-02', time: 0, weightKg: 80, source: 'manual', updatedAt: 1, deleted: 0, dirty: 0 })
    await old.table('meta').put({ key: PULL_CURSOR, value: 42 })
    old.close()

    const db = new FitnessDB('from-v1')
    expect(await db.weights.get('w1')).toMatchObject({ weightKg: 80 })
    expect(await db.exercises.count()).toBeGreaterThan(40)
    expect(await db.foodLogs.count()).toBe(0)
    // Records pushed by newer clients before this device upgraded must be pulled again.
    expect(await db.meta.get(PULL_CURSOR)).toBeUndefined()
  })

  it('adds the samples’ [id+updatedAt] index without losing data', async () => {
    // The two tables that matter here, at version 12. (Version 13 was an index only and kept the pull
    // cursor; version 14's new table drops it, see the next test.)
    const v12 = new Dexie('only-v12')
    v12.version(12).stores({ activityStreams: 'id, dirty', meta: 'key' })
    await v12.table('activityStreams').put({ id: 'a1', step: 1, distance: [0, 5], updatedAt: 7, deleted: 0, dirty: 0 })
    v12.close()

    const db = new FitnessDB('only-v12')
    expect(await db.activityStreams.get('a1')).toMatchObject({ distance: [0, 5] })
    expect(await db.activityStreams.orderBy('[id+updatedAt]').keys()).toEqual([['a1', 7]])
  })

  it('adds the day summaries table and pulls everything again, so summaries pushed by newer clients arrive', async () => {
    const v13 = new Dexie('only-v13')
    v13.version(13).stores({ weights: 'id, date, dirty', meta: 'key' })
    await v13.table('weights').add({ id: 'w1', date: '2026-11-02', time: 0, weightKg: 80, source: 'manual', updatedAt: 1, deleted: 0, dirty: 0 })
    await v13.table('meta').put({ key: PULL_CURSOR, value: 42 })
    v13.close()

    const db = new FitnessDB('only-v13')
    expect(await db.weights.get('w1')).toMatchObject({ weightKg: 80 })
    expect(await db.daySummaries.count()).toBe(0)
    expect(await db.meta.get(PULL_CURSOR)).toBeUndefined()
  })

  it('opens a database left by a newer version of the app, with what that version added', async () => {
    // The Android app can go back to an older version of the web part (the one before, or the APK's own)
    // after a newer one upgraded the database: the older code must still open it and keep the data.
    const current = new FitnessDB('from-the-future')
    await current.weights.add({ id: 'w1', date: '2026-11-02', time: 0, weightKg: 80, source: 'manual', updatedAt: 1, deleted: 0, dirty: 0 })
    const version = current.verno
    current.close()

    const newer = new Dexie('from-the-future')
    newer.version(version + 1).stores({ weights: 'id, date, dirty, source', somethingNew: 'id' })
    await newer.table('somethingNew').put({ id: 'n1' })
    newer.close()

    const db = new FitnessDB('from-the-future')
    expect(await db.weights.get('w1')).toMatchObject({ weightKg: 80 })
    await db.weights.put({ id: 'w2', date: '2026-11-03', time: 0, weightKg: 79, source: 'manual', updatedAt: 2, deleted: 0, dirty: 1 })
    expect(await db.weights.where('dirty').equals(1).count()).toBe(1)
    db.close()
  })
})
