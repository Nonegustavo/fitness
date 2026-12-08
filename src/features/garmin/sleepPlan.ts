import type { DailyHealth } from '../../db/types'
import { parseDay, shiftDay, type DayKey } from '../../lib/dates'
import { formatDuration } from '../../lib/format'
import { clock, clockHours } from '../insights/metrics'
import { median } from '../insights/stats'
import { regularity } from './sleepHabits'

/*
 * Tonight's sleep, after Pulsr's sleep need (github.com/0xCodez/pulsr, MIT): the goal, plus a quarter of
 * what the last 3 nights fell short of it (up to 1h30, so a bad week isn't paid back in one night), plus
 * a little after a hard day of training. And when to fall asleep to get it before the usual wake-up time
 * of that morning, making room for the time usually spent awake in the night.
 */

/** The nights whose shortfall adds to tonight's need, the share of it paid back tonight, and the most. */
export const DEBT_NIGHTS = 3
export const DEBT_SHARE = 0.25
export const DEBT_MAX_MIN = 90
/** A day's training load (Edwards TRIMP) up to this adds no sleep; each 5 above it adds a minute, up to 40. */
export const LOAD_FREE = 100
export const LOAD_PER_MIN = 5
export const LOAD_MAX_MIN = 40
/** Before this hour, the night ahead is the one ending this morning: up past midnight, it is still tonight. */
export const NIGHT_ENDS_HOUR = 4
/** The share of the night spent asleep when there aren't enough nights to know it. */
const DEFAULT_EFFICIENCY = 0.92
/** The usual bedtime is told only when it is this much later than the one suggested. */
const LATE_MIN = 15

export type WakeFrom = 'weekday' | 'dayType' | 'recent'

export interface SleepPlan {
  /** The morning the night ends. */
  wakeDate: DayKey
  goalMin: number
  /** What the last 3 nights fell short of the goal, added up (nights over it don't make up for it). */
  shortMin: number
  /** The part of it added tonight. */
  debtMin: number
  /** The day's training load, and the minutes it adds. */
  load?: number
  loadMin: number
  /** The sleep needed, rounded to 5 minutes. */
  needMin: number
  /** The usual wake-up time for that morning, in hours (6.25 is 06:15), and where it comes from. */
  wake?: number
  wakeFrom?: WakeFrom
  /** The share of the night spent asleep, from falling asleep to waking up. */
  efficiency: number
  /** The minutes awake in the night the bedtime makes room for. */
  awakeMin: number
  /** When to fall asleep, in hours past midnight as 24+ (22.5 is 22:30, 24.25 is 00:15), to 5 minutes. */
  bedtime?: number
  /** The usual bedtime of the last 14 nights, when it is later than that, and the sleep it would leave. */
  usualBedtime?: number
  usualSleepMin?: number
}

const round5 = (minutes: number) => Math.round(minutes / 5) * 5

/** The morning tonight's sleep ends: tomorrow, or today in the small hours. */
export const tonightWakeDate = (today: DayKey, hour: number): DayKey => (hour < NIGHT_ENDS_HOUR ? today : shiftDay(today, 1))

const weekday = (date: DayKey) => parseDay(date).getDay()
const isWeekend = (date: DayKey) => weekday(date) === 0 || weekday(date) === 6

/**
 * The usual wake-up time for the morning of `date`, from the nights before it: the same weekday in the
 * last 4 weeks (2 at least), else the weekdays or the weekends of the last 2 weeks (3 at least), else all
 * of them. The median, so one late morning doesn't move it.
 */
export function usualWake(days: readonly DailyHealth[], date: DayKey): { hours: number; from: WakeFrom } | undefined {
  const timed = (from: DayKey) => days.filter((day) => day.sleep?.end !== undefined && day.id >= from && day.id < date)
  const hours = (nights: DailyHealth[]) => median(nights.map((night) => clockHours(night.sleep!.end!)))
  const sameWeekday = timed(shiftDay(date, -28)).filter((day) => weekday(day.id) === weekday(date))
  if (sameWeekday.length >= 2) return { hours: hours(sameWeekday), from: 'weekday' }
  const recent = timed(shiftDay(date, -14))
  const sameType = recent.filter((day) => isWeekend(day.id) === isWeekend(date))
  if (sameType.length >= 3) return { hours: hours(sameType), from: 'dayType' }
  if (recent.length >= 3) return { hours: hours(recent), from: 'recent' }
  return undefined
}

/** The share of the night spent asleep in the 14 nights before `date` (the median, between 80% and 99%). */
export function sleepEfficiency(days: readonly DailyHealth[], date: DayKey): number {
  const from = shiftDay(date, -14)
  const shares = days.flatMap(({ id, sleep }) => {
    if (!sleep?.start || !sleep.end || id < from || id >= date) return []
    const seconds = (sleep.end - sleep.start) / 1000
    return seconds > 0 && sleep.totalSec > 0 ? [sleep.totalSec / seconds] : []
  })
  if (shares.length < 3) return DEFAULT_EFFICIENCY
  return Math.min(0.99, Math.max(0.8, median(shares)))
}

export interface SleepPlanInput {
  /** The nights, in any order: the 4 weeks before the morning the night ends are the ones read. */
  days: readonly DailyHealth[]
  /** The morning the night ends (`tonightWakeDate`). */
  wakeDate: DayKey
  goalMin: number
  /** The training load of the day before that morning. */
  load?: number
}

/** The sleep needed on the night ending on `wakeDate`, and when to fall asleep to get it. */
export function sleepPlan({ days, wakeDate, goalMin, load }: SleepPlanInput): SleepPlan {
  const debtFrom = shiftDay(wakeDate, -DEBT_NIGHTS)
  const shortMin = days
    .filter((day) => day.sleep && day.id >= debtFrom && day.id < wakeDate)
    .reduce((total, day) => total + Math.max(0, goalMin - day.sleep!.totalSec / 60), 0)
  const debtMin = Math.min(DEBT_MAX_MIN, shortMin * DEBT_SHARE)
  const loadMin = load === undefined ? 0 : Math.min(LOAD_MAX_MIN, Math.max(0, (load - LOAD_FREE) / LOAD_PER_MIN))
  const needMin = round5(goalMin + debtMin + loadMin)
  const efficiency = sleepEfficiency(days, wakeDate)
  const awakeMin = round5(needMin / efficiency - needMin)
  const plan: SleepPlan = { wakeDate, goalMin, shortMin, debtMin, load, loadMin, needMin, efficiency, awakeMin }
  const wake = usualWake(days, wakeDate)
  if (!wake) return plan
  plan.wake = wake.hours
  plan.wakeFrom = wake.from
  // Hours past midnight as 24+, like the usual bedtime: waking at 6:10 after 9h is falling asleep at 21:10.
  const bedtime = Math.round((wake.hours + 24 - (needMin + awakeMin) / 60) * 12) / 12
  plan.bedtime = bedtime
  const usual = regularity(days, shiftDay(wakeDate, -1))
  if (usual && usual.bedtime - bedtime >= LATE_MIN / 60) {
    plan.usualBedtime = usual.bedtime
    plan.usualSleepMin = round5(Math.max(0, (wake.hours + 24 - usual.bedtime) * 60 * efficiency))
  }
  return plan
}

/** A time on the plan's scale, hours past midnight as 24+: the small hours belong to the night before. */
export function nightHours(time: number): number {
  const hours = clockHours(time)
  return hours < NIGHT_ENDS_HOUR ? hours + 24 : hours
}

/** The sleep left falling asleep at `hours` (`nightHours`) and waking up at the usual time, to 5 minutes. */
export const sleepFrom = (plan: Pick<SleepPlan, 'wake' | 'efficiency'>, hours: number): number | undefined =>
  plan.wake === undefined ? undefined : round5(Math.max(0, (plan.wake + 24 - hours) * 60 * plan.efficiency))

const hm = (minutes: number) => formatDuration(minutes * 60_000)

const WEEKDAYS = ['domingos', 'segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados']

/** "como nas últimas quartas", "como nos dias úteis", "como de costume". */
export function wakeFromText(plan: Pick<SleepPlan, 'wakeDate' | 'wakeFrom'>): string {
  const day = weekday(plan.wakeDate)
  switch (plan.wakeFrom) {
    case 'weekday':
      return day === 0 || day === 6 ? `como nos últimos ${WEEKDAYS[day]}` : `como nas últimas ${WEEKDAYS[day]}`
    case 'dayType':
      return isWeekend(plan.wakeDate) ? 'como nos fins de semana' : 'como nos dias úteis'
    default:
      return 'como de costume'
  }
}

export interface NeedPart {
  label: string
  minutes: number
}

/** What the need is made of, the goal first; the parts under 5 minutes are left out. */
export function needParts(plan: SleepPlan): NeedPart[] {
  const parts: NeedPart[] = [{ label: 'Meta de sono', minutes: plan.goalMin }]
  const debt = round5(plan.debtMin)
  if (debt > 0) parts.push({ label: `Um quarto do que faltou nas ${DEBT_NIGHTS} últimas noites (${hm(plan.shortMin)})`, minutes: debt })
  const training = round5(plan.loadMin)
  if (training > 0) parts.push({ label: `Treino do dia (carga ${Math.round(plan.load ?? 0)})`, minutes: training })
  return parts
}

/** The same parts in one phrase: "meta de 8h00, +55 min pelo que faltou nas 3 últimas noites, +10 min pelo treino do dia". */
export function needSummary(plan: SleepPlan): string {
  const debt = round5(plan.debtMin)
  const training = round5(plan.loadMin)
  return [
    `meta de ${hm(plan.goalMin)}`,
    debt > 0 && `+${hm(debt)} pelo que faltou nas ${DEBT_NIGHTS} últimas noites`,
    training > 0 && `+${hm(training)} pelo treino do dia`,
  ]
    .filter(Boolean)
    .join(', ')
}

/**
 * The plan in one line, for the daily analysis: "Hoje à noite: 8h40 de sono (meta de 8h00, +35 min pelo
 * que faltou nas 3 últimas noites, +5 min pelo treino do dia); para acordar às 06:10, como nas últimas
 * quartas, pegar no sono às 21:15, contando 25 min acordado durante a noite. No horário de costume
 * (00:05), seriam cerca de 5h50."
 */
export function planSentence(plan: SleepPlan): string {
  let text = `Hoje à noite: ${hm(plan.needMin)} de sono (${needSummary(plan)})`
  if (plan.wake === undefined || plan.bedtime === undefined) return `${text}.`
  const awake = plan.awakeMin > 0 ? `, contando ${hm(plan.awakeMin)} acordado durante a noite` : ''
  text += `; para acordar às ${clock(plan.wake)}, ${wakeFromText(plan)}, pegar no sono às ${clock(plan.bedtime)}${awake}.`
  if (plan.usualBedtime !== undefined && plan.usualSleepMin !== undefined) {
    text += ` No horário de costume (${clock(plan.usualBedtime)}), seriam cerca de ${hm(plan.usualSleepMin)}.`
  }
  return text
}
