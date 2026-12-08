import { describe, expect, it } from 'vitest'
import { clock, shiftDay, zonedTime } from './dates.ts'
import { contentId, mealAt, parseMeal, parseWater, type MealEntry } from './logging.ts'

// 21:00 in Brasília on 8 December.
const NOW = new Date('2026-12-09T00:00:00Z')

describe('times in Brasília', () => {
  it('turns a day and a time into the instant, as a phone in Brasília would', () => {
    expect(zonedTime('2026-12-08', '12:30')).toBe(Date.parse('2026-12-08T15:30:00Z'))
    expect(zonedTime('2026-12-08', '00:00')).toBe(Date.parse('2026-12-08T03:00:00Z'))
    expect(zonedTime('2026-12-08', '23:59')).toBe(Date.parse('2026-12-09T02:59:00Z'))
    // Brazil had summer time until 2019 (UTC−2), and other zones still do.
    expect(zonedTime('2018-12-01', '12:00')).toBe(Date.parse('2018-12-01T14:00:00Z'))
    expect(zonedTime('2026-07-01', '09:00', 'America/New_York')).toBe(Date.parse('2026-07-01T13:00:00Z'))
    expect(zonedTime('2026-01-15', '09:00', 'America/New_York')).toBe(Date.parse('2026-01-15T14:00:00Z'))
  })

  it('reads the time and moves days across months and years', () => {
    expect(clock(NOW.getTime())).toBe('21:00')
    expect(clock(Date.parse('2026-12-08T10:05:00Z'))).toBe('07:05')
    expect(shiftDay('2026-12-01', -1)).toBe('2026-11-30')
    expect(shiftDay('2026-01-01', -1)).toBe('2025-12-31')
    expect(shiftDay('2028-02-28', 1)).toBe('2028-02-29')
  })
})

describe('the meal of the hour', () => {
  it('follows the app’s limits', () => {
    expect(['00:00', '09:29', '09:30', '11:29', '11:30', '14:59', '15:00', '18:29', '18:30', '21:59', '22:00', '23:59'].map(mealAt)).toEqual([
      'cafe_da_manha',
      'cafe_da_manha',
      'lanche_da_manha',
      'lanche_da_manha',
      'almoco',
      'almoco',
      'lanche_da_tarde',
      'lanche_da_tarde',
      'jantar',
      'jantar',
      'ceia',
      'ceia',
    ])
  })
})

describe('parseMeal', () => {
  it('rounds as the app does: whole grams, macros to one decimal, and a tidy name', () => {
    const entry = parseMeal({ itens: [{ nome: '  Pão   francês ', gramas: 49.6, proteina: 4.04, carboidratos: 29.33, gorduras: 1.55 }] }, NOW) as MealEntry
    expect(entry.items).toEqual([{ name: 'Pão francês', grams: 50, nutrients: { kcal: 147.6, protein: 4, carbs: 29.3, fat: 1.6 } }])
    expect(entry).toMatchObject({ date: '2026-12-08', clock: '21:00', meal: 'jantar' })
  })

  it('keeps the calories given, and a tiny amount as 1 g', () => {
    const entry = parseMeal({ itens: [{ nome: 'Sal', gramas: 0.4, kcal: 0, proteina: 0, carboidratos: 0, gorduras: 0 }] }, NOW) as MealEntry
    expect(entry.items[0]).toEqual({ name: 'Sal', grams: 1, nutrients: { kcal: 0, protein: 0, carbs: 0, fat: 0 } })
  })
})

describe('parseWater', () => {
  it('takes whole ml, at least 1', () => {
    expect(parseWater({ ml: 0.5 }, NOW)).toMatchObject({ ml: 1 })
    expect(typeof parseWater({ ml: 0.4 }, NOW)).toBe('string')
  })
})

describe('contentId', () => {
  it('is a UUID made from what is logged: the same for the same, another for anything else', async () => {
    const id = await contentId(['waterLogs', '2026-12-08', 1, 500])
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(await contentId(['waterLogs', '2026-12-08', 1, 500])).toBe(id)
    expect(await contentId(['waterLogs', '2026-12-08', 1, 501])).not.toBe(id)
  })
})
