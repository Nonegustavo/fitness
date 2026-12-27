// The function writes what the panel's marks mean by itself (it can't load the app's code, which comes with the
// database and the screens). Here each write is put beside the app's own, and beside what the app makes of it.
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { alive, remove } from '../../../src/db/repo.ts'
import { db } from '../../../src/db/schema.ts'
import type { Habit, HabitLog, Synced } from '../../../src/db/types.ts'
import { setHabitValue, skipHabitDay } from '../../../src/features/habits/habits.ts'
import { addWater, MAX_WATER_ML as APP_MAX_WATER_ML, sumMl } from '../../../src/features/water/water.ts'
import { dayKey } from '../../../src/lib/dates.ts'
import { pullChanges, pushChanges, type RemoteRecord } from '../../../src/sync/engine.ts'
import { TIME_ZONE } from '../mcp/dates.ts'
import { database } from './database.ts'
import { MAX_WATER_ML, take, type Mark, type Place } from './marks.ts'
import { markStore } from './supabase.ts'

const USER = '00000000-0000-4000-8000-000000000001'
/** Like `Place`, only of NoneFit's table. */
const record = (collection: string, id: string): Place => ({ table: 'records', collection, id })
/** The function files everything under the day in Brasília; the app, under the device's. */
const here = Intl.DateTimeFormat().resolvedOptions().timeZone === TIME_ZONE

beforeEach(async () => {
  await Promise.all(db.tables.map((table) => table.clear()))
})

/** The server between the function and a device with the app. */
function server() {
  const base = database(USER)
  const store = markStore('https://x.test', 'k', USER, base.fetcher)
  let rev = 0
  return {
    ...base,
    mark: (mark: Mark) => take(mark, store),
    /** What the device has and the server doesn't, as its sync sends it. */
    push: () =>
      pushChanges(db, {
        push: async (rows: RemoteRecord[]) => rows.forEach((row) => base.put(record(row.collection, row.id), row.data, row.updated_at, row.deleted)),
        pull: async () => [],
      }),
    pull: (collection: string, id: string) => {
      const row = base.get(record(collection, id))
      return pullChanges(db, { push: async () => {}, pull: async (after) => (row && after < ++rev ? [{ ...row, collection, id, rev }] : []) })
    },
  }
}

/** Without what a sync adds: when, and whether it was sent. */
const what = <T extends Synced>({ updatedAt: _updatedAt, dirty: _dirty, ...row }: T) => row

describe('a mark on the panel', () => {
  const day = '2026-12-26'
  const habits = [
    { id: 'faz', kind: 'check' },
    { id: 'conta', kind: 'count', target: 8 },
    { id: 'conta sem meta', kind: 'count' },
  ].map((habit) => ({ ...habit, name: habit.id, polarity: 'good', startDate: '2026-01-01', archived: 0, order: 0 }) as unknown as Habit)

  it.each(habits.map((habit) => [habit.id, habit] as const))('writes a habit as the app does: %s', async (_, habit) => {
    const id = `${habit.id}:${day}`
    const goal = habit.target ?? 1
    const { put, mark, push, pull } = server()
    const { id: _id, ...data } = habit
    put(record('habits', habit.id), data as unknown as Record<string, unknown>)
    for (const start of [async () => {}, () => skipHabitDay(habit, day, 'Chuva')]) {
      await start()
      await push()
      // The same tap in the app, and what it leaves there.
      await setHabitValue(habit, day, goal)
      const own = what((await db.habitLogs.get(id)) as HabitLog)
      await db.habitLogs.clear()
      await mark({ tipo: 'habito', id: habit.id, dia: day, feito: true, em: Date.now() + 1 })
      await pull('habitLogs', id)
      expect(what((await db.habitLogs.get(id)) as HabitLog)).toEqual(own)

      await setHabitValue(habit, day, 0)
      const undone = what((await db.habitLogs.get(id)) as HabitLog)
      await db.habitLogs.clear()
      await mark({ tipo: 'habito', id: habit.id, dia: day, feito: false, em: Date.now() + 2 })
      await pull('habitLogs', id)
      expect(what((await db.habitLogs.get(id)) as HabitLog)).toEqual(undone)
    }
  })

  it.runIf(here)('writes a glass of water as the app does, and takes it away as the app does', async () => {
    const own = await addWater(250)
    await db.waterLogs.clear()
    const { mark, pull } = server()
    const id = '3f0c1d2e-0000-4000-8000-00000000000a'
    const glass: Mark = { tipo: 'agua', id, ml: 250, hora: own.time, desfeito: false, em: own.time }
    await mark(glass)
    await pull('waterLogs', id)
    const logged = (await db.waterLogs.get(id))!
    // The app's has the place of a container, empty.
    expect({ ...what(logged), containerId: undefined }).toEqual({ ...what(own), id })
    expect(sumMl(alive(await db.waterLogs.where('date').equals(dayKey()).toArray()))).toBe(250)

    await remove(db.waterLogs, id)
    const removed = what((await db.waterLogs.get(id))!)
    await db.waterLogs.put(logged)
    await mark({ ...glass, desfeito: true, em: own.time + 1 })
    await pull('waterLogs', id)
    expect(what((await db.waterLogs.get(id))!)).toEqual(removed)
  })

  it('has the app’s limit for a glass', () => {
    expect(MAX_WATER_ML).toBe(APP_MAX_WATER_ML)
  })
})
