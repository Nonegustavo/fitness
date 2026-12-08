import { describe, expect, it } from 'vitest'
import type { DailyHealth } from '../../db/types'
import { dayRange, dayTime, shiftDay } from '../../lib/dates'
import { needParts, needSummary, nightHours, planSentence, sleepEfficiency, sleepFrom, sleepPlan, tonightWakeDate, usualWake, wakeFromText } from './sleepPlan'

const meta = { updatedAt: 1, deleted: 0, dirty: 0 } as const

/** A night ending on `id`, from `bed` (the evening before, or that day when past midnight) to `wake`, `hours` asleep. */
function night(id: string, bed: string, wake: string, hours: number): DailyHealth {
  const bedDay = bed < '12:00' ? id : shiftDay(id, -1)
  return { id, sleep: { totalSec: hours * 3600, start: dayTime(bedDay, bed), end: dayTime(id, wake) }, ...meta }
}

// 2026-12-09 is a Wednesday; the 14 nights before it run from Wednesday 25/11 to Tuesday 8/12.
const WED = '2026-12-09'
const fortnight = (wake: (id: string) => string, hours = 7.2) => dayRange('2026-11-25', '2026-12-08').map((id) => night(id, '23:30', wake(id), hours))

describe('tonightWakeDate', () => {
  it('is tomorrow, or today in the small hours', () => {
    expect(tonightWakeDate('2026-12-08', 21)).toBe(WED)
    expect(tonightWakeDate('2026-12-08', 4)).toBe(WED)
    expect(tonightWakeDate('2026-12-08', 1)).toBe('2026-12-08')
  })
})

describe('usualWake', () => {
  it('prefers the same weekday of the last 4 weeks, by the median', () => {
    const days = fortnight((id) => (id === '2026-11-25' ? '06:00' : id === '2026-12-02' ? '06:20' : '07:30'))
    const wake = usualWake(days, WED)!
    expect(wake.from).toBe('weekday')
    expect(wake.hours).toBeCloseTo(6 + 10 / 60)
  })

  it('falls back on the working days or the weekends, then on every night', () => {
    // One Wednesday isn't enough: the working days of the last 2 weeks wake at 7:00, the weekends at 9:00.
    const days = fortnight((id) => (['2026-11-28', '2026-11-29', '2026-12-05', '2026-12-06'].includes(id) ? '09:00' : '07:00')).filter(
      (day) => day.id !== '2026-11-25',
    )
    expect(usualWake(days, WED)).toEqual({ hours: 7, from: 'dayType' })
    // The weekend nights alone, for a Wednesday: there are no working days to go by.
    const weekends = days.filter((day) => ['2026-11-28', '2026-11-29', '2026-12-05'].includes(day.id))
    expect(usualWake(weekends, WED)).toEqual({ hours: 9, from: 'recent' })
    expect(usualWake(weekends.slice(0, 2), WED)).toBeUndefined()
  })
})

describe('sleepEfficiency', () => {
  it('is the median share of the night asleep, within 80% and 99%', () => {
    // 23:30 to 07:00 is 7h30: 7h12 asleep is 96%.
    expect(sleepEfficiency(fortnight(() => '07:00'), WED)).toBeCloseTo(0.96)
    expect(sleepEfficiency(fortnight(() => '07:00', 4), WED)).toBe(0.8)
    // Under 3 nights it can't tell, and takes 92%.
    expect(sleepEfficiency(fortnight(() => '07:00').slice(-2), WED)).toBe(0.92)
  })
})

describe('sleepPlan', () => {
  // The last 3 nights slept 6h, 5h and 7h12 against a goal of 8h: 2h + 3h + 48 min short.
  const days = fortnight(() => '07:00').map((day) =>
    day.id === '2026-12-06' ? night(day.id, '23:30', '07:00', 6) : day.id === '2026-12-07' ? night(day.id, '23:30', '07:00', 5) : day,
  )

  it('adds a quarter of what the last 3 nights fell short and a little for a hard day', () => {
    const plan = sleepPlan({ days, wakeDate: WED, goalMin: 480, load: 150 })
    expect(plan.shortMin).toBeCloseTo(348)
    expect(plan.debtMin).toBeCloseTo(87)
    expect(plan.loadMin).toBe(10)
    // 480 + 87 + 10 = 577, to 5 minutes.
    expect(plan.needMin).toBe(575)
    // 9h35 asleep at 96% is 25 min awake: 10h before 7:00.
    expect(plan.awakeMin).toBe(25)
    expect(plan).toMatchObject({ wake: 7, wakeFrom: 'weekday', bedtime: 21 })
    // The usual 23:30 would leave 7h30 in bed, 96% of it asleep.
    expect(plan).toMatchObject({ usualBedtime: 23.5, usualSleepMin: 430 })
    expect(needParts(plan)).toEqual([
      { label: 'Meta de sono', minutes: 480 },
      { label: 'Um quarto do que faltou nas 3 últimas noites (5h48)', minutes: 85 },
      { label: 'Treino do dia (carga 150)', minutes: 10 },
    ])
    expect(needSummary(plan)).toBe('meta de 8h00, +1h25 pelo que faltou nas 3 últimas noites, +10 min pelo treino do dia')
    expect(planSentence(plan)).toBe(
      'Hoje à noite: 9h35 de sono (meta de 8h00, +1h25 pelo que faltou nas 3 últimas noites, +10 min pelo treino do dia); ' +
        'para acordar às 07:00, como nas últimas quartas, pegar no sono às 21:00, contando 25 min acordado durante a noite. ' +
        'No horário de costume (23:30), seriam cerca de 7h10.',
    )
  })

  it('pays back at most 1h30 and adds at most 40 min for training; nights over the goal make up nothing', () => {
    const short = days.map((day) => (day.id >= '2026-12-06' ? night(day.id, '23:30', '07:00', 2) : day))
    expect(sleepPlan({ days: short, wakeDate: WED, goalMin: 480, load: 400 })).toMatchObject({ debtMin: 90, loadMin: 40, needMin: 610 })
    const long = days.map((day) => (day.id === '2026-12-08' ? night(day.id, '22:00', '07:00', 8.6) : day))
    expect(sleepPlan({ days: long, wakeDate: WED, goalMin: 480 }).shortMin).toBeCloseTo(300)
    expect(sleepPlan({ days, wakeDate: WED, goalMin: 480, load: 80 }).loadMin).toBe(0)
  })

  it('leaves the usual bedtime out when it is about the one suggested', () => {
    const rested = fortnight(() => '07:00', 7.2)
    const plan = sleepPlan({ days: rested, wakeDate: WED, goalMin: 420 })
    // 7h + 20 min awake before 7:00 is 23:40, later than the usual 23:30.
    expect(plan.bedtime).toBeCloseTo(23 + 40 / 60)
    expect(plan.usualBedtime).toBeUndefined()
    expect(planSentence(plan)).toBe(
      'Hoje à noite: 7h00 de sono (meta de 7h00); para acordar às 07:00, como nas últimas quartas, pegar no sono às 23:40, contando 20 min acordado durante a noite.',
    )
  })

  it('tells only the need without nights to know the wake-up time', () => {
    const plan = sleepPlan({ days: [], wakeDate: WED, goalMin: 480 })
    expect(plan).toMatchObject({ needMin: 480, efficiency: 0.92, awakeMin: 40 })
    expect(plan.bedtime).toBeUndefined()
    expect(planSentence(plan)).toBe('Hoje à noite: 8h00 de sono (meta de 8h00).')
  })
})

describe('nightHours and sleepFrom', () => {
  it('counts the small hours as the night before, and tells the sleep left from a time', () => {
    expect(nightHours(dayTime('2026-12-08', '22:30'))).toBe(22.5)
    expect(nightHours(dayTime('2026-12-09', '01:00'))).toBe(25)
    expect(nightHours(dayTime('2026-12-09', '10:00'))).toBe(10)
    // From 01:00 to 07:00 at 96% asleep: 5h46, to 5 minutes.
    expect(sleepFrom({ wake: 7, efficiency: 0.96 }, 25)).toBe(345)
    expect(sleepFrom({ efficiency: 0.96 }, 25)).toBeUndefined()
  })
})

describe('wakeFromText', () => {
  it('names the weekday with its gender, or the kind of day', () => {
    expect(wakeFromText({ wakeDate: WED, wakeFrom: 'weekday' })).toBe('como nas últimas quartas')
    expect(wakeFromText({ wakeDate: '2026-12-13', wakeFrom: 'weekday' })).toBe('como nos últimos domingos')
    expect(wakeFromText({ wakeDate: '2026-12-12', wakeFrom: 'dayType' })).toBe('como nos fins de semana')
    expect(wakeFromText({ wakeDate: WED, wakeFrom: 'dayType' })).toBe('como nos dias úteis')
    expect(wakeFromText({ wakeDate: WED, wakeFrom: 'recent' })).toBe('como de costume')
  })
})
