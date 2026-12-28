// NoneFit's nights, and when to fall asleep for the next one, by the app's own rules and in its own words
// (src/features/garmin: recovery.ts, sleepHabits.ts and sleepPlan.ts, which explains the plan), without the
// app's database and screens; rules.test.ts holds the two together.
import { clock, shiftDay } from '../mcp/dates.ts'

/** What the watch brought of a day; the night is the one that ended on it. */
export interface HealthDay {
  id: string
  sleep?: { score?: number; start?: number; end?: number; totalSec: number; deepSec?: number; lightSec?: number; remSec?: number; awakeSec?: number } | null
  hrv?: { lastNight?: number; status?: string; balancedLow?: number; balancedHigh?: number } | null
  restingHr?: number | null
  battery?: { low?: number; high?: number } | null
}

export interface SleepData {
  /** From four weeks before the morning tonight ends. */
  days: HealthDay[]
  /** In minutes, if one was set. */
  goalMin?: number | null
  /** Seconds in each heart rate zone (below the first one, and the five), for each activity of the day before that morning. */
  zones: (number[] | null)[]
}

export interface Night {
  /** The morning it ended. */
  dia: string
  /** Garmin's score, and what it means. */
  nota?: number
  palavra?: string
  de?: string
  ate?: string
  /** How long asleep, in minutes, and how that is beside the goal: "40 min abaixo da meta". */
  dormiu?: number
  meta?: string
  /** In minutes. */
  fases?: { profundo: number; leve: number; rem: number; acordado: number }
  /** In ms, what it means, and the range it is usually in. */
  hrv?: { ms?: number; estado?: string; de?: number; ate?: number }
  /** The resting heart rate. */
  fc?: number
  /** Body Battery, the lowest and the highest of the day. */
  bateria?: { min?: number; max?: number }
}

export interface Tonight {
  /** The morning it ends. */
  dia: string
  /** How long to sleep, and what that is made of, in minutes: the goal, a part of what the last nights fell short of it, and the day's workouts. */
  precisa: number
  partes: { meta: number; faltou?: number; treino?: number }
  /** When to fall asleep, and the usual wake-up time of that morning: in hours, and past midnight as 24 and more (24.25 is 00:15). */
  dormir?: number
  acordar?: number
  /** Where that one comes from: "como nas últimas quartas". */
  costuma?: string
  /** The usual bedtime, when it is later than that, and the sleep it would leave, in minutes. */
  tarde?: { dormir: number; dorme: number }
  /** The share of the night spent asleep. */
  rende: number
}

export interface Sleep {
  /** The goal, in minutes. */
  meta: number
  /** The last two weeks, the oldest first, without the days the watch brought nothing of. */
  noites: Night[]
  hoje: Tonight
}

const GOAL_MIN = 480
const SHOWN_NIGHTS = 14
/** What the plan goes by: sleepPlan.ts says what each one is. */
export const PLAN_DAYS = 28
const DEBT = { nights: 3, share: 0.25, mostMin: 90 }
const LOAD = { free: 100, perMin: 5, mostMin: 40 }
const NIGHT_ENDS_HOUR = 4
const DEFAULT_EFFICIENCY = 0.92
const LATE_MIN = 15
const [USUAL_NIGHTS, MIN_USUAL_NIGHTS] = [14, 5]

/** The morning tonight's sleep ends: tomorrow, or today in the small hours. */
export const tonightEnds = (today: string, now: number): string => (Number(clock(now).slice(0, 2)) < NIGHT_ENDS_HOUR ? today : shiftDay(today, 1))

const round5 = (minutes: number): number => Math.round(minutes / 5) * 5
/** "40 min", "1h10". */
function hm(minutes: number): string {
  const whole = Math.round(minutes)
  return whole < 60 ? `${whole} min` : `${Math.floor(whole / 60)}h${String(whole % 60).padStart(2, '0')}`
}
/** A time of day in hours: 06:45 is 6.75. */
function hoursOf(time: number): number {
  const [hour, minute] = clock(time).split(':').map(Number)
  return hour + minute / 60
}
const mean = (values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}
const weekday = (day: string): number => new Date(`${day}T12:00:00Z`).getUTCDay()
const isWeekend = (day: string): boolean => weekday(day) % 6 === 0

const HRV: Record<string, string> = { BALANCED: 'Equilibrada', UNBALANCED: 'Desequilibrada', LOW: 'Baixa', POOR: 'Ruim' }
const quality = (score: number): string => (score >= 90 ? 'Excelente' : score >= 80 ? 'Bom' : score >= 60 ? 'Razoável' : 'Ruim')

function besideGoal(slept: number, goal: number): string {
  const over = Math.round(slept - goal)
  return Math.abs(over) <= 15 ? 'na meta' : `${hm(Math.abs(over))} ${over < 0 ? 'abaixo' : 'acima'} da meta`
}

/** Only what there is of these. */
const some = <T extends object>(values: T): T | undefined => {
  const kept = Object.entries(values).filter(([, value]) => value !== undefined && value !== null)
  return kept.length ? (Object.fromEntries(kept) as T) : undefined
}

function nightOf({ id, sleep, hrv, restingHr, battery }: HealthDay, goal: number): Night {
  const { score, start, end, totalSec, deepSec, lightSec, remSec, awakeSec } = sleep ?? {}
  const slept = totalSec === undefined ? undefined : totalSec / 60
  const stages = [deepSec, lightSec, remSec, awakeSec].map((seconds) => Math.round((seconds ?? 0) / 60))
  const [profundo, leve, rem, acordado] = stages
  return {
    dia: id,
    ...some({
      nota: score,
      palavra: score === undefined || score === null ? undefined : quality(score),
      de: start ? clock(start) : undefined,
      ate: end ? clock(end) : undefined,
      dormiu: slept === undefined ? undefined : Math.round(slept),
      meta: slept === undefined ? undefined : besideGoal(slept, goal),
      fases: stages.some(Boolean) ? { profundo, leve, rem, acordado } : undefined,
      hrv: some({ ms: hrv?.lastNight, estado: hrv?.status ? HRV[hrv.status] : undefined, de: hrv?.balancedLow, ate: hrv?.balancedHigh }),
      fc: restingHr ?? undefined,
      bateria: some({ min: battery?.low, max: battery?.high }),
    }),
  }
}

/** The usual wake-up time for a morning: the same weekday, else the same kind of day, else all of them. */
function usualWake(days: HealthDay[], morning: string): { hours: number; from: string } | undefined {
  const timed = (back: number) => days.filter(({ id, sleep }) => sleep?.end && id >= shiftDay(morning, -back) && id < morning)
  const hours = (nights: HealthDay[]) => median(nights.map(({ sleep }) => hoursOf(sleep!.end!)))
  const [day, weekend] = [weekday(morning), isWeekend(morning)]
  const same = timed(28).filter(({ id }) => weekday(id) === day)
  const name = ['domingos', 'segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados'][day]
  if (same.length >= 2) return { hours: hours(same), from: `como ${weekend ? 'nos últimos' : 'nas últimas'} ${name}` }
  const recent = timed(14)
  const alike = recent.filter(({ id }) => isWeekend(id) === weekend)
  if (alike.length >= 3) return { hours: hours(alike), from: weekend ? 'como nos fins de semana' : 'como nos dias úteis' }
  return recent.length >= 3 ? { hours: hours(recent), from: 'como de costume' } : undefined
}

function efficiency(days: HealthDay[], morning: string): number {
  const shares = days.flatMap(({ id, sleep }) => {
    if (!sleep?.start || !sleep.end || id < shiftDay(morning, -14) || id >= morning) return []
    const seconds = (sleep.end - sleep.start) / 1000
    return seconds > 0 && sleep.totalSec > 0 ? [sleep.totalSec / seconds] : []
  })
  return shares.length < 3 ? DEFAULT_EFFICIENCY : Math.min(0.99, Math.max(0.8, median(shares)))
}

/** When the user falls asleep, on average, in the two weeks up to a morning. */
function usualBedtime(days: HealthDay[], last: string): number | undefined {
  const beds = days.flatMap(({ id, sleep }) => {
    if (!sleep?.start || !sleep.end || id <= shiftDay(last, -USUAL_NIGHTS) || id > last) return []
    const hours = hoursOf(sleep.start)
    return [hours < 12 ? hours + 24 : hours]
  })
  return beds.length < MIN_USUAL_NIGHTS ? undefined : mean(beds)
}

/** Edwards TRIMP: the minutes in each zone, weighed by it. The app also counts an activity without zones, from its samples. */
const loadOf = (zones: SleepData['zones']): number => zones.reduce((all, seconds) => (seconds ?? []).slice(1, 6).reduce((sum, each, i) => sum + ((each ?? 0) / 60) * (i + 1), all), 0)

function planFor(morning: string, goal: number, { days, zones }: SleepData): Tonight {
  const short = days
    .filter(({ id, sleep }) => sleep && id >= shiftDay(morning, -DEBT.nights) && id < morning)
    .reduce((sum, { sleep }) => sum + Math.max(0, goal - sleep!.totalSec / 60), 0)
  const debt = Math.min(DEBT.mostMin, short * DEBT.share)
  const load = Math.min(LOAD.mostMin, Math.max(0, (loadOf(zones) - LOAD.free) / LOAD.perMin))
  const precisa = round5(goal + debt + load)
  const rende = efficiency(days, morning)
  const awake = round5(precisa / rende - precisa)
  const plan: Tonight = {
    dia: morning,
    precisa,
    partes: { meta: goal, ...(round5(debt) > 0 && { faltou: round5(debt) }), ...(round5(load) > 0 && { treino: round5(load) }) },
    rende,
  }
  const wake = usualWake(days, morning)
  if (!wake) return plan
  const dormir = Math.round((wake.hours + 24 - (precisa + awake) / 60) * 12) / 12
  const usual = usualBedtime(days, shiftDay(morning, -1))
  return {
    ...plan,
    dormir,
    acordar: wake.hours,
    costuma: wake.from,
    ...(usual !== undefined && usual - dormir >= LATE_MIN / 60 && { tarde: { dormir: usual, dorme: round5(Math.max(0, (wake.hours + 24 - usual) * 60 * rende)) } }),
  }
}

/** `morning`: the one tonight's sleep ends (`tonightEnds`). */
export function sleepOf(today: string, morning: string, data: SleepData): Sleep {
  const meta = data.goalMin ?? GOAL_MIN
  return {
    meta,
    noites: data.days
      .filter(({ id }) => id > shiftDay(today, -SHOWN_NIGHTS) && id <= today)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((day) => nightOf(day, meta))
      .filter((night) => Object.keys(night).length > 1),
    hoje: planFor(morning, meta, data),
  }
}
