import type { DailyHealth } from '../../db/types'
import { shiftDay, type DayKey } from '../../lib/dates'
import { mean, variance } from '../insights/stats'

/*
 * The night's vital signs against the person's own normal, after Pulsr's Health Monitor
 * (github.com/0xCodez/pulsr, MIT). The HRV in the balanced range Garmin gives (the same one the rest of
 * the app shows), or else in the 30 nights before ± 2 deviations, on a log scale since the HRV is skewed;
 * the resting heart rate, the sleep's heart rate and its breathing in the 30 nights before ± 2 deviations.
 * One sign out is usually just a night; several out on their bad side at once can be an illness coming,
 * fatigue piling up or a rough night.
 */

export type VitalKey = 'hrv' | 'restingHr' | 'sleepHr' | 'respiration'

interface VitalSpec {
  key: VitalKey
  label: string
  /** The label inside a sentence. */
  noun: string
  unit: string
  /** The side that is a warning sign. */
  bad: 'low' | 'high'
  read: (day: DailyHealth) => number | undefined
  /** The smallest deviation the range is built with, so a very steady measure isn't flagged for a beat. */
  minSd: number
  /** Worked out on the logarithm (the HRV), so the range is as wide in proportion on both sides. */
  log?: boolean
}

const SPECS: VitalSpec[] = [
  { key: 'hrv', label: 'HRV', noun: 'HRV', unit: 'ms', bad: 'low', read: (day) => day.hrv?.lastNight, minSd: 0.08, log: true },
  { key: 'restingHr', label: 'FC de repouso', noun: 'FC de repouso', unit: 'bpm', bad: 'high', read: (day) => day.restingHr, minSd: 1.5 },
  { key: 'sleepHr', label: 'FC do sono', noun: 'FC do sono', unit: 'bpm', bad: 'high', read: (day) => day.sleep?.avgHr, minSd: 1.5 },
  { key: 'respiration', label: 'Respiração', noun: 'respiração', unit: 'rpm', bad: 'high', read: (day) => day.sleep?.avgRespiration, minSd: 0.5 },
]

/** The nights before that make the normal, and the fewest it is worked out from. */
export const BASELINE_NIGHTS = 30
export const MIN_NIGHTS = 7
/** How many deviations either side of the mean are still normal. */
const SPREAD = 2

export type VitalPlace = 'below' | 'inside' | 'above'

export interface Vital {
  key: VitalKey
  label: string
  noun: string
  unit: string
  /** The night's value, rounded as shown. */
  value: number
  /** The normal range, in whole numbers: a reading in it is normal. */
  low: number
  high: number
  /** Garmin's balanced range (the HRV), or the 30 nights before. */
  source: 'garmin' | 'own'
  place: VitalPlace
  /** Out on the side that is a warning sign: the HRV below, the heart rates and the breathing above. */
  warning: boolean
}

export interface VitalsCheck {
  date: DayKey
  /** In a fixed order (HRV, resting heart rate, sleep heart rate, breathing): the ones with a value and a normal. */
  vitals: Vital[]
  /** The signs read that night that don't have their normal yet: under 7 nights before. */
  learning: VitalKey[]
}

const positive = (value: number | undefined): value is number => value !== undefined && value > 0

/** The normal of a sign from the nights before, ± 2 deviations; undefined with under 7 of them. */
function ownRange(spec: VitalSpec, before: readonly DailyHealth[]): { low: number; high: number } | undefined {
  const readings = before.map(spec.read).filter(positive)
  if (readings.length < MIN_NIGHTS) return undefined
  const values = spec.log ? readings.map(Math.log) : readings
  const center = mean(values)
  const spread = SPREAD * Math.max(Math.sqrt(variance(values)), spec.minSd)
  const [low, high] = [center - spread, center + spread]
  return spec.log ? { low: Math.exp(low), high: Math.exp(high) } : { low, high }
}

/** The night ending on `date` against the 30 nights before it; undefined when that night has none of the signs. */
export function vitalsCheck(days: readonly DailyHealth[], date: DayKey): VitalsCheck | undefined {
  const row = days.find((day) => day.id === date && !day.deleted)
  if (!row) return undefined
  const from = shiftDay(date, -BASELINE_NIGHTS)
  const before = days.filter((day) => !day.deleted && day.id >= from && day.id < date)
  const vitals: Vital[] = []
  const learning: VitalKey[] = []
  for (const spec of SPECS) {
    const reading = spec.read(row)
    if (!positive(reading)) continue
    const garmin = spec.key === 'hrv' && row.hrv?.balancedLow && row.hrv.balancedHigh && row.hrv.balancedHigh > row.hrv.balancedLow
    const range = garmin ? { low: row.hrv!.balancedLow!, high: row.hrv!.balancedHigh! } : ownRange(spec, before)
    if (!range) {
      learning.push(spec.key)
      continue
    }
    // Whole numbers inward, like the readings: a reading is normal when it shows inside the range shown.
    const low = Math.ceil(range.low - 1e-9)
    const high = Math.max(low, Math.floor(range.high + 1e-9))
    const value = Math.round(reading)
    const place: VitalPlace = value < low ? 'below' : value > high ? 'above' : 'inside'
    vitals.push({
      key: spec.key,
      label: spec.label,
      noun: spec.noun,
      unit: spec.unit,
      value,
      low,
      high,
      source: garmin ? 'garmin' : 'own',
      place,
      warning: spec.bad === 'low' ? place === 'below' : place === 'above',
    })
  }
  if (vitals.length === 0 && learning.length === 0) return undefined
  return { date, vitals, learning }
}

/** The signs out on their bad side. */
export const warnings = (check: VitalsCheck): Vital[] => check.vitals.filter((vital) => vital.warning)

/** The labels joined the Portuguese way: "HRV e FC do sono", "HRV, FC de repouso e respiração". */
const joined = (labels: string[]) => (labels.length < 2 ? labels.join('') : `${labels.slice(0, -1).join(', ')} e ${labels.at(-1)}`)

/** What the night says, in a sentence or two. */
export function vitalsVerdict(check: VitalsCheck): string {
  const out = warnings(check)
  if (out.length >= 2) {
    return (
      `${out.length} sinais fora do normal ao mesmo tempo (${joined(out.map((vital) => vital.noun))}). ` +
      'Pode ser uma doença chegando, cansaço acumulado ou uma noite ruim (álcool, refeição tarde, calor): vale pegar leve hoje e ver como amanhece amanhã.'
    )
  }
  if (out.length === 1) return `${out[0].label} fora do normal. Um sinal sozinho costuma ser coisa de uma noite.`
  if (check.vitals.length === 0) return 'Ainda aprendendo o seu normal: precisa de 7 noites com os sinais.'
  return check.vitals.length === 1 ? 'Dentro do seu normal.' : `Os ${check.vitals.length} sinais dentro do seu normal.`
}

const PLACES: Record<VitalPlace, string> = { below: 'abaixo', inside: 'dentro', above: 'acima' }

/** "HRV 77 ms, abaixo (90–104)". */
export const vitalText = (vital: Vital): string => `${vital.noun} ${vital.value} ${vital.unit}, ${PLACES[vital.place]} (${vital.low}–${vital.high})`

/**
 * The check in one line for the daily analysis: "Sinais da noite de 30/11 contra o normal (a HRV na faixa
 * do Garmin, o resto nas 30 noites antes): HRV 77 ms, abaixo (90–104); … 2 fora do normal do lado ruim."
 */
export function vitalsLine(check: VitalsCheck, night: string): string | undefined {
  if (check.vitals.length === 0) return undefined
  const out = warnings(check).length
  const garmin = check.vitals.some((vital) => vital.source === 'garmin')
  const normal = garmin ? 'a HRV na faixa do Garmin, o resto nas 30 noites antes' : 'as 30 noites antes, ± 2 desvios'
  const verdict = out === 0 ? 'Todos dentro do normal.' : out === 1 ? '1 fora do normal do lado ruim.' : `${out} fora do normal do lado ruim ao mesmo tempo.`
  return `Sinais da ${night} contra o normal (${normal}): ${check.vitals.map(vitalText).join('; ')}. ${verdict}`
}
