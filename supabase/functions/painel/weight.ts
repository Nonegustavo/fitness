// NoneFit's weight: the last weigh-in, the trend and how far the goal is, by the app's own rules and numbers
// (src/features/body/body.ts and src/lib/stats.ts); rules.test.ts holds the two together.
import { clock, shiftDay } from '../mcp/dates.ts'

export interface WeighIn {
  date: string
  time: number
  weightKg: number
}

export interface WeightData {
  /** From `WEIGHT_DAYS` ago. */
  weights: WeighIn[]
  goal?: { targetKg: number; startKg?: number } | null
}

export interface Weight {
  /** The last weigh-in. */
  kg: number
  dia: string
  hora: string
  /** Where the trend is, and how much it changed in a week and in a month. */
  tendencia: number
  em7?: number
  em30?: number
  /** `inicio`: where it was when the goal was set. */
  meta?: { kg: number; inicio?: number }
  /** The first weigh-in of each day of the last two months, and the trend on it. */
  dias: { dia: string; kg: number; tendencia: number }[]
}

/** Each day the trend moves a tenth of the way to the scale: this far back, a weigh-in no longer counts. */
const DAILY_ALPHA = 0.1
export const TREND_DAYS = 230
/** The days of the app's own small chart, and what it takes for the trend to be settled on the first of them. */
const SHOWN_DAYS = 60
export const WEIGHT_DAYS = SHOWN_DAYS + TREND_DAYS

export interface TrendDay {
  date: string
  /** The first weigh-in of the day, and all of them until then, smoothed. */
  kg: number
  value: number
}

export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000)

export function trendOf(weights: WeighIn[]): TrendDay[] {
  const first = new Map<string, WeighIn>()
  for (const each of weights) if (!first.has(each.date) || each.time < first.get(each.date)!.time) first.set(each.date, each)
  const trend: TrendDay[] = []
  for (const { date, weightKg: kg } of [...first.values()].sort((a, b) => a.date.localeCompare(b.date))) {
    const before = trend.at(-1)
    const alpha = before ? 1 - (1 - DAILY_ALPHA) ** Math.max(daysBetween(before.date, date), 1) : 1
    trend.push({ date, kg, value: before ? before.value + alpha * (kg - before.value) : kg })
  }
  return trend
}

/** From the latest day at least this many before the last one. */
function changeIn(days: number, trend: TrendDay[]): number | undefined {
  const last = trend[trend.length - 1]
  const base = trend.findLast(({ date }) => date <= shiftDay(last.date, -days))
  return base && last.value - base.value
}

/** Null: no weigh-in. */
export function weightOf(today: string, { weights, goal }: WeightData): Weight | null {
  if (!weights.length) return null
  const last = weights.reduce((a, b) => (b.time >= a.time ? b : a))
  const trend = trendOf(weights)
  const [em7, em30] = [7, 30].map((days) => changeIn(days, trend))
  return {
    kg: last.weightKg,
    dia: last.date,
    hora: clock(last.time),
    tendencia: trend[trend.length - 1].value,
    ...(em7 !== undefined && { em7 }),
    ...(em30 !== undefined && { em30 }),
    ...(goal && { meta: { kg: goal.targetKg, ...(goal.startKg !== undefined && { inicio: goal.startKg }) } }),
    dias: trend.filter(({ date }) => date >= shiftDay(today, -SHOWN_DAYS)).map(({ date, kg, value }) => ({ dia: date, kg, tendencia: value })),
  }
}
