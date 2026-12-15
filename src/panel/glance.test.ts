import { describe, expect, it } from 'vitest'
import type { AgendaItem } from '../features/calendar/agenda'
import type { Forecast } from '../features/weather/forecast'
import type { DailyHealth } from '../db/types'
import { dayTime, shiftDay } from '../lib/dates'
import { goalText, nextWorkoutFolded, sleepFolded, sleepGlance, sleepTimes, upcomingWorkouts, weatherFolded, weightFolded } from './glance'

const meta = { updatedAt: 1, deleted: 0, dirty: 0 } as const
const TODAY = '2026-11-10'

/** A night ending on `id`, from 23:00 the evening before to `wake`. */
function night(id: string, minutes: number, extra: Partial<NonNullable<DailyHealth['sleep']>> = {}): DailyHealth {
  return { id, sleep: { totalSec: minutes * 60, start: dayTime(shiftDay(id, -1), '23:00'), end: dayTime(id, '07:00'), ...extra }, ...meta }
}

describe('the sleep widget', () => {
  it('takes the latest night, its score and times, against the goal and the week’s mean', () => {
    const days = [night('2026-11-08', 420), night('2026-11-09', 400), night(TODAY, 452, { score: 84 }), { id: '2026-11-11', restingHr: 50, ...meta }]
    const glance = sleepGlance(days, 480)!
    expect(glance).toMatchObject({ date: TODAY, totalSec: 452 * 60, score: 84, quality: 'Bom', goalDiffMin: -28, averageMin: 424 })
    expect(sleepTimes(glance)).toBe('23:00 – 07:00')
    expect(sleepFolded(glance, TODAY)).toBe('7h32 · nota 84')
  })

  it('says which night when it isn’t today’s, and has no mean with a single night', () => {
    const glance = sleepGlance([night('2026-11-09', 495, { start: undefined })], 480)!
    expect(glance.averageMin).toBeUndefined()
    expect(glance.score).toBeUndefined()
    expect(sleepTimes(glance)).toBeUndefined()
    expect(sleepFolded(glance, TODAY)).toBe('8h15 · ontem')
  })

  it('has nothing without a night', () => {
    expect(sleepGlance([], 480)).toBeUndefined()
    expect(sleepGlance([{ id: TODAY, restingHr: 52, ...meta }], 480)).toBeUndefined()
  })

  it('puts the night against the goal in words, within 15 minutes being on it', () => {
    expect(goalText(-10)).toBe('na meta')
    expect(goalText(15)).toBe('na meta')
    expect(goalText(-40)).toBe('40 min abaixo da meta')
    expect(goalText(70)).toBe('1h10 acima da meta')
  })
})

const HOUR = 3_600_000
/** Midnight of 10 Nov 2026 at UTC−3. */
const MIDNIGHT = Date.UTC(2026, 10, 10, 3)

function forecast(fetchedAt: number): Forecast {
  return {
    lat: -10.5,
    lon: -40.25,
    fetchedAt,
    utcOffsetSec: -3 * 3600,
    current: { time: MIDNIGHT + 10 * HOUR, tempC: 22.4, code: 3, isDay: true },
    hours: Array.from({ length: 24 }, (_, i) => ({ time: MIDNIGHT + i * HOUR, tempC: 15 + i / 2, code: 1 })),
    days: [{ date: TODAY, code: 61, maxC: 27.4, minC: 14.6, rainChance: 60 }],
  }
}

describe('the weather widget folded', () => {
  it('gives the temperature now, the sky, the high and a likely rain', () => {
    expect(weatherFolded(forecast(MIDNIGHT + 10 * HOUR), MIDNIGHT + 10.5 * HOUR)).toBe('22° · nublado · máx 27° · chuva 60%')
  })

  it('takes this hour of an older forecast once the reading is old, and leaves out a small chance of rain', () => {
    const old = forecast(MIDNIGHT)
    old.days[0].rainChance = 20
    // At 20h the 10h reading is too old: the forecast for 20h (25°, few clouds).
    expect(weatherFolded(old, MIDNIGHT + 20 * HOUR)).toBe('25° · poucas nuvens · máx 27°')
  })

  it('has nothing when the forecast no longer covers now', () => {
    expect(weatherFolded(forecast(MIDNIGHT), MIDNIGHT + 3 * 24 * HOUR)).toBeUndefined()
  })
})

const item = (fields: Partial<AgendaItem> & Pick<AgendaItem, 'date'>): AgendaItem => ({
  key: `${fields.date}-${fields.title ?? 'x'}`,
  kind: 'run',
  title: 'Corrida - Rodagem 8 km',
  status: 'planned',
  ...fields,
})

describe('the next workouts', () => {
  const agenda = [
    item({ date: TODAY, kind: 'gym', title: 'Pernas', status: 'done' }),
    item({ date: TODAY, kind: 'rest', title: 'Descanso' }),
    item({ date: '2026-11-11', time: dayTime('2026-11-11', '07:00') }),
    item({ date: '2026-11-12', kind: 'gym', title: 'Peito', status: 'missed' }),
    item({ date: '2026-11-13', kind: 'gym', title: 'Costas' }),
    item({ date: '2026-11-14', title: 'Longão 16 km' }),
    item({ date: '2026-11-15', title: 'Regenerativo' }),
  ]

  it('lists today’s, then the planned ones ahead, without rest days', () => {
    expect(upcomingWorkouts(agenda, TODAY).map((entry) => entry.title)).toEqual(['Pernas', 'Corrida - Rodagem 8 km', 'Costas', 'Longão 16 km'])
    expect(upcomingWorkouts(agenda, TODAY, 2)).toHaveLength(2)
  })

  it('folds into the next one still to do, with its day and time', () => {
    const list = upcomingWorkouts(agenda, TODAY)
    expect(nextWorkoutFolded(list, TODAY)).toBe('Rodagem 8 km · amanhã 07:00')
    expect(nextWorkoutFolded(list.slice(2), TODAY)).toBe('Costas · sex')
    expect(nextWorkoutFolded([item({ date: TODAY, title: 'Intervalado', time: dayTime(TODAY, '18:30') })], TODAY)).toBe('Intervalado · hoje 18:30')
    expect(nextWorkoutFolded([item({ date: TODAY, kind: 'gym', title: 'Pernas', status: 'active' })], TODAY)).toBe('Pernas · em andamento')
    expect(nextWorkoutFolded(list.slice(0, 1), TODAY)).toBe('feito hoje')
    expect(nextWorkoutFolded([], TODAY)).toBeUndefined()
  })
})

describe('the weight widget folded', () => {
  it('gives the last weight and the week’s change', () => {
    expect(weightFolded(82.4, -0.34)).toBe('82,4 kg · −0,3 em 7 dias')
    expect(weightFolded(70, undefined)).toBe('70,0 kg')
  })
})
