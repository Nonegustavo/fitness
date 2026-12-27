// The new calories a day that NoneFit's weekly check-in proposes, by the app's own rules and numbers
// (src/features/food/checkIn.ts and energy.ts, src/features/body/body.ts, src/lib/stats.ts): only what
// "Agora" says of it. rules.test.ts holds the two together.
import { shiftDay } from '../mcp/dates.ts'

interface Macros {
  kcal: number
  protein: number
  carbs: number
  fat: number
}

export interface GoalSettings {
  nutrition?: { normal: Macros; training?: Macros | null } | null
  weightGoal?: { targetKg: number; kgPerWeek: number } | null
  /** The answer to the last check-in, and which week it was for. */
  goalCheckIn?: { week: string } | null
}

export interface GoalData {
  /** What was eaten in the four weeks before, a row for each thing. */
  eaten: { date: string; kcal: number }[]
  /** The weigh-ins until then, from long enough before for the trend to have settled. */
  weights: { date: string; time: number; weightKg: number }[]
  /** The days with a gym workout in those weeks. */
  trained: string[]
}

export interface NewGoals {
  kcal: number
  /** How much more a day than now. */
  delta: number
}

/** The four weeks a check-in looks back over, and what it asks of them. */
export const WINDOW = 28
const LOGGED_DAYS = 18
const WEIGH_INS = 12
/** A day with less than this looks like a forgotten log. */
const MIN_LOGGED_KCAL = 1000
const KCAL_PER_KG = 7700
const KCAL_FLOOR = 1500
const MAX_STEP_KCAL = 250
const MIN_CHANGE_KCAL = 50
const PROTEIN_PER_KG = 1.6
const FAT_PER_KG = 0.6
/** Each day the trend moves a tenth of the way to the scale: this far back, a weigh-in no longer counts. */
const DAILY_ALPHA = 0.1
export const TREND_DAYS = 230

const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000)

/** The first weigh-in of each day, smoothed. */
function trendOf(weights: GoalData['weights']): { date: string; value: number }[] {
  const first = new Map<string, GoalData['weights'][number]>()
  for (const each of weights) if (!first.has(each.date) || each.time < first.get(each.date)!.time) first.set(each.date, each)
  const trend: { date: string; value: number }[] = []
  for (const { date, weightKg } of [...first.values()].sort((a, b) => a.date.localeCompare(b.date))) {
    const before = trend.at(-1)
    const alpha = before ? 1 - (1 - DAILY_ALPHA) ** Math.max(daysBetween(before.date, date), 1) : 1
    trend.push({ date, value: before ? before.value + alpha * (weightKg - before.value) : weightKg })
  }
  return trend
}

/** How much the weight goes up a day: the line that is closest to the points. */
function slopeOf(points: { date: string; value: number }[]): number {
  const xs = points.map(({ date }) => daysBetween(points[0].date, date))
  const meanX = xs.reduce((a, b) => a + b, 0) / xs.length
  const meanY = points.reduce((a, { value }) => a + value, 0) / points.length
  let [num, den] = [0, 0]
  points.forEach(({ value }, i) => {
    num += (xs[i] - meanX) * (value - meanY)
    den += (xs[i] - meanX) ** 2
  })
  return num / den
}

/** Protein stays, fat keeps its share and carbs take the rest; protein and fat no lower than what the weight asks. */
function macrosFor(current: Macros, kcal: number, proteinMin: number, fatMin: number): Macros {
  const protein = Math.max(Math.round(current.protein), proteinMin)
  const share = current.kcal > 0 ? (current.fat * 9) / current.kcal : 0
  const kept = Math.round((share * kcal) / 9)
  if (Math.round(kcal) === Math.round(current.kcal) && protein === Math.round(current.protein) && kept >= fatMin) return current
  let fat = Math.max(kept, fatMin)
  if (protein * 4 + fat * 9 > kcal) fat = Math.max(fatMin, Math.floor((kcal - protein * 4) / 9))
  return { kcal, protein, carbs: Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4)), fat }
}

const same = (a: Macros, b: Macros): boolean => (['kcal', 'protein', 'carbs', 'fat'] as const).every((key) => Math.round(a[key]) === Math.round(b[key]))

/** Whether this week can have something to propose: only then is it worth reading the four weeks before. */
export const asksGoals = (week: string, { nutrition, weightGoal, goalCheckIn }: GoalSettings): boolean => !!nutrition?.normal && !!weightGoal && goalCheckIn?.week !== week

/** The proposal of the week that starts on this Sunday, still without an answer. Undefined: nothing new, or not enough to go by. */
export function weekGoals(week: string, settings: GoalSettings, { eaten, weights, trained }: GoalData): NewGoals | undefined {
  const { nutrition, weightGoal: goal } = settings
  if (!asksGoals(week, settings) || !nutrition || !goal) return undefined
  const [from, to] = [shiftDay(week, -WINDOW), shiftDay(week, -1)]
  const inWindow = (date: string) => date >= from && date <= to

  const byDay = new Map<string, number>()
  for (const { date, kcal } of eaten) if (inWindow(date)) byDay.set(date, (byDay.get(date) ?? 0) + kcal)
  const intakes = [...byDay.values()].filter((kcal) => kcal >= MIN_LOGGED_KCAL)
  const trend = trendOf(weights.filter(({ date }) => date <= to))
  const window = trend.filter(({ date }) => inWindow(date))
  if (intakes.length < LOGGED_DAYS || window.length < WEIGH_INS) return undefined
  const spent = intakes.reduce((a, b) => a + b, 0) / intakes.length - slopeOf(window) * KCAL_PER_KG

  const weightKg = trend.at(-1)!.value
  const gap = goal.targetKg - weightKg
  // Past the target the weight is kept, and near it there is only what is left to go.
  const pace = goal.kgPerWeek !== 0 && gap * goal.kgPerWeek <= 0 ? 0 : Math.abs(gap) < Math.abs(goal.kgPerWeek) ? gap : goal.kgPerWeek
  const aim = spent + (pace * KCAL_PER_KG) / 7

  // The days with a workout have targets of their own: the others take what makes the average.
  const { normal, training } = nutrition
  const share = new Set(trained.filter(inWindow)).size / WINDOW
  const wanted = Math.round((training ? aim - (training.kcal - normal.kcal) * share : aim) / 10) * 10
  const step = Math.max(-MAX_STEP_KCAL, Math.min(MAX_STEP_KCAL, wanted - normal.kcal))
  let kcal = Math.max(KCAL_FLOOR, Math.abs(wanted - normal.kcal) > MAX_STEP_KCAL ? normal.kcal + step : wanted)
  if (Math.abs(kcal - normal.kcal) < MIN_CHANGE_KCAL && normal.kcal >= KCAL_FLOOR) kcal = normal.kcal
  const delta = Math.round(kcal - normal.kcal)

  const [proteinMin, fatMin] = [Math.ceil(PROTEIN_PER_KG * weightKg), Math.ceil(FAT_PER_KG * weightKg)]
  const next = macrosFor(normal, kcal, proteinMin, fatMin)
  const nextTraining = training && macrosFor(training, Math.max(KCAL_FLOOR, training.kcal + delta), proteinMin, fatMin)
  if (same(next, normal) && (!training || !nextTraining || same(nextTraining, training))) return undefined
  return { kcal: next.kcal, delta }
}
