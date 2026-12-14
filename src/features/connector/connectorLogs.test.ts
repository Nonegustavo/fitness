import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { zonedTime } from '../../../supabase/functions/mcp/dates.ts'
import * as connector from '../../../supabase/functions/mcp/logging.ts'
import { alive } from '../../db/repo'
import { FitnessDB } from '../../db/schema'
import { dayTime } from '../../lib/dates'
import { pullChanges, type PulledRecord, type Remote } from '../../sync/engine'
import * as connectorFoods from '../../../supabase/functions/mcp/foods.ts'
import { recentForMeal, TACO_FOODS } from '../food/foods'
import { amountLabel, groupMeals, MEALS, mealAt, nutrientsFor, sumNutrients } from '../food/nutrition'
import { QUICK_FOOD_ID } from '../food/quick'
import { MAX_WATER_ML, sumMl } from '../water/water'

// The meals and water Claude logs through the connector (supabase/functions/mcp/logging.ts), checked
// against the app's own rules: the function runs in Deno, apart from the app, and keeps a copy of them.

describe('the connector’s logs', () => {
  it('use the app’s meals, in its order and with its names, and its limits', () => {
    expect(Object.values(connector.MEALS).map(({ key, label }) => ({ key, label }))).toEqual(MEALS)
    expect(connector.QUICK_FOOD_ID).toBe(QUICK_FOOD_ID)
    expect(connector.MAX_WATER_ML).toBe(MAX_WATER_ML)
  })

  it('go in the meal the app picks, minute by minute', () => {
    for (let minute = 0; minute < 24 * 60; minute++) {
      const [hours, minutes] = [Math.floor(minute / 60), minute % 60]
      const time = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
      expect(connector.MEALS[connector.mealAt(time)].key, time).toBe(mealAt(new Date(2026, 11, 8, hours, minutes)))
    }
  })

  it('are at the instant a device in that time zone gives the day and time', () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    // Brazil's last summer time among them (UTC−2 until 17 Feb 2019).
    for (const day of ['2026-01-15', '2026-07-01', '2026-12-08', '2018-12-01', '2019-02-20']) {
      for (const time of ['00:30', '07:05', '12:30', '23:59']) {
        expect(zonedTime(day, time, zone), `${day} ${time}`).toBe(dayTime(day, time))
      }
    }
  })

  it('come out of a sync as the app’s own entries', async () => {
    const now = new Date('2026-12-09T00:00:00Z') // 21:00 in Brasília
    const request = connector.parseMeal(
      {
        refeicao: 'almoco',
        data: '2026-12-08',
        hora: '12:40',
        itens: [
          { nome: 'Feijão carioca', gramas: 100, kcal: 76, proteina: 4.8, carboidratos: 13.6, gorduras: 0.5, fibras: 8.5 },
          { nome: 'Arroz branco cozido', gramas: 150, proteina: 3.8, carboidratos: 42.3, gorduras: 0.3 },
        ],
      },
      now,
    )
    const water = connector.parseWater({ ml: 500, hora: '15:00' }, now)
    if (typeof request === 'string' || typeof water === 'string') throw new Error(`${request} ${water}`)
    const meal = connector.estimatedMeal(request)
    if (!meal) throw new Error('expected an estimated meal')
    const records = [...(await connector.mealRecords(meal)), await connector.waterRecord(water)]
    // As the server hands them out: stamped by the function, numbered by the database.
    const rows: PulledRecord[] = records.map((record, index) => ({ ...record, updated_at: now.getTime(), deleted: false, rev: index + 1 }))
    const remote: Remote = { push: async () => {}, pull: async (afterRev) => rows.filter((row) => row.rev > afterRev) }
    const device = new FitnessDB('connector-logs')
    expect(await pullChanges(device, remote)).toBe(3)

    const logs = alive(await device.foodLogs.toArray())
    const lunch = groupMeals(logs).find((group) => group.meals.includes('lunch'))
    expect(lunch?.meals).toEqual(['lunch'])
    const entries = [...(lunch?.entries ?? [])].sort((a, b) => a.name.localeCompare(b.name))
    expect(entries.map((entry) => `${entry.name}: ${amountLabel(entry.grams, entry.unit, entry.portion)}`)).toEqual([
      'Arroz branco cozido: 150 g',
      'Feijão carioca: 100 g',
    ])
    for (const entry of entries) {
      expect(entry).toMatchObject({ date: '2026-12-08', time: zonedTime('2026-12-08', '12:40'), foodId: QUICK_FOOD_ID, deleted: 0, dirty: 0 })
    }
    expect(sumNutrients(entries.map((entry) => entry.nutrients))).toEqual({
      kcal: expect.closeTo(263.1),
      protein: expect.closeTo(8.6),
      carbs: expect.closeTo(55.9),
      fat: expect.closeTo(0.8),
      fiber: 8.5,
    })
    // No food behind them, as the app's quick entries: nothing to offer again from the list.
    expect(recentForMeal(logs, 'lunch', [])).toEqual([])

    const drinks = alive(await device.waterLogs.toArray())
    expect(drinks).toEqual([
      { id: records[2].id, date: '2026-12-08', time: zonedTime('2026-12-08', '15:00'), ml: 500, updatedAt: now.getTime(), deleted: 0, dirty: 0 },
    ])
    expect(sumMl(drinks)).toBe(500)
  })

  it('know TACO and count a food’s values as the app does', () => {
    expect(connectorFoods.TACO_FOODS.map(({ id, name, per100 }) => ({ id, name, per100 }))).toEqual(
      TACO_FOODS.map(({ id, name, per100 }) => ({ id, name, per100: Object.fromEntries(Object.entries(per100).filter(([, v]) => v !== undefined)) })),
    )
    const bread = connectorFoods.TACO_FOODS.find((food) => food.id === 'taco:53')
    if (!bread) throw new Error('no taco:53')
    expect(connectorFoods.nutrientsFor(bread, 75)).toEqual(nutrientsFor(bread.per100, 75))
    expect(connectorFoods.nutrientsFor({ per100: bread.per100, unit: 'portion' }, 2)).toEqual(nutrientsFor(bread.per100, 2, 'portion'))
  })

  it('taken from the user’s foods come out of a sync as the app’s own entries of that food', async () => {
    const now = new Date('2026-12-09T00:00:00Z')
    const request = connector.parseMeal({ refeicao: 'lanche_da_tarde', data: '2026-12-08', hora: '16:00', itens: [{ nome: 'x', gramas: 1, proteina: 0, carboidratos: 0, gorduras: 0 }] }, now)
    if (typeof request === 'string') throw new Error(request)
    const scoop = { label: '1 scoop', grams: 30 }
    const entry = {
      ...request,
      items: [
        { name: 'Whey Growth', grams: 60, foodId: 'f-whey', portion: scoop, nutrients: { kcal: 240, protein: 48, carbs: 4.8, fat: 3.6 } },
        { name: 'Barra de proteína', grams: 1, foodId: 'f-bar', unit: 'portion' as const, nutrients: { kcal: 190, protein: 15, carbs: 20, fat: 6 } },
      ],
    }
    const rows: PulledRecord[] = (await connector.mealRecords(entry)).map((record, index) => ({ ...record, updated_at: now.getTime(), deleted: false, rev: index + 1 }))
    const remote: Remote = { push: async () => {}, pull: async (afterRev) => rows.filter((row) => row.rev > afterRev) }
    const device = new FitnessDB('connector-food-logs')
    expect(await pullChanges(device, remote)).toBe(2)
    const logs = alive(await device.foodLogs.toArray()).sort((a, b) => a.name.localeCompare(b.name))
    expect(logs.map((log) => `${log.name}: ${amountLabel(log.grams, log.unit, log.portion)}`)).toEqual(['Barra de proteína: 1 porção', 'Whey Growth: 2× 1 scoop · 60 g'])
    // Foods behind them, so the app offers them again in that meal.
    expect(recentForMeal(logs, 'snack', [])).toEqual(expect.arrayContaining(['f-whey', 'f-bar']))
  })
})
