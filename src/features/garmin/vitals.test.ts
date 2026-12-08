import { describe, expect, it } from 'vitest'
import type { DailyHealth } from '../../db/types'
import { dayRange, shiftDay } from '../../lib/dates'
import { vitalsCheck, vitalsLine, vitalsVerdict, warnings } from './vitals'

const meta = { updatedAt: 1, deleted: 0, dirty: 0 } as const

interface Signs {
  hrv?: number
  range?: [number, number]
  rhr?: number
  sleepHr?: number
  breathing?: number
}

function day(id: string, { hrv, range, rhr, sleepHr, breathing }: Signs): DailyHealth {
  return {
    id,
    ...(hrv !== undefined && { hrv: { lastNight: hrv, ...(range && { balancedLow: range[0], balancedHigh: range[1] }) } }),
    ...(rhr !== undefined && { restingHr: rhr }),
    ...((sleepHr !== undefined || breathing !== undefined) && { sleep: { totalSec: 7 * 3600, avgHr: sleepHr, avgRespiration: breathing } }),
    ...meta,
  }
}

const DATE = '2026-11-30'
/** The 30 nights before: resting heart rate 42 and 44 by turns, sleep heart rate 48 and 50, breathing 12, HRV 100. */
const month = dayRange(shiftDay(DATE, -30), shiftDay(DATE, -1)).map((id, i) =>
  day(id, { hrv: 100, rhr: i % 2 ? 44 : 42, sleepHr: i % 2 ? 50 : 48, breathing: 12 }),
)

describe('vitalsCheck', () => {
  it('compares the night with the 30 before, ± 2 deviations, never narrower than the floor of each sign', () => {
    const check = vitalsCheck([...month, day(DATE, { hrv: 77, range: [90, 104], rhr: 47, sleepHr: 50, breathing: 12 })], DATE)!
    expect(check.vitals.map(({ key, value, low, high, place, warning, source }) => ({ key, value, low, high, place, warning, source }))).toEqual([
      // The HRV in Garmin's own range.
      { key: 'hrv', value: 77, low: 90, high: 104, place: 'below', warning: true, source: 'garmin' },
      // 43 ± 2 × 1.5: the deviation (about 1 beat) is under the floor.
      { key: 'restingHr', value: 47, low: 40, high: 46, place: 'above', warning: true, source: 'own' },
      { key: 'sleepHr', value: 50, low: 46, high: 52, place: 'inside', warning: false, source: 'own' },
      // Always 12: ± 2 × 0.5.
      { key: 'respiration', value: 12, low: 11, high: 13, place: 'inside', warning: false, source: 'own' },
    ])
    expect(warnings(check).map((vital) => vital.key)).toEqual(['hrv', 'restingHr'])
    expect(vitalsVerdict(check)).toBe(
      '2 sinais fora do normal ao mesmo tempo (HRV e FC de repouso). Pode ser uma doença chegando, cansaço acumulado ou uma noite ruim (álcool, refeição tarde, calor): vale pegar leve hoje e ver como amanhece amanhã.',
    )
    expect(vitalsLine(check, 'noite de 30/11')).toBe(
      'Sinais da noite de 30/11 contra o normal (a HRV na faixa do Garmin, o resto nas 30 noites antes): ' +
        'HRV 77 ms, abaixo (90–104); FC de repouso 47 bpm, acima (40–46); FC do sono 50 bpm, dentro (46–52); respiração 12 rpm, dentro (11–13). ' +
        '2 fora do normal do lado ruim ao mesmo tempo.',
    )
  })

  it('only warns on the bad side: a high HRV or a low heart rate are no warning', () => {
    const check = vitalsCheck([...month, day(DATE, { hrv: 130, rhr: 38, sleepHr: 45, breathing: 14 })], DATE)!
    expect(check.vitals.map((vital) => [vital.key, vital.place, vital.warning])).toEqual([
      ['hrv', 'above', false],
      ['restingHr', 'below', false],
      ['sleepHr', 'below', false],
      ['respiration', 'above', true],
    ])
    expect(vitalsVerdict(check)).toBe('Respiração fora do normal. Um sinal sozinho costuma ser coisa de uma noite.')
  })

  it("works the HRV's own range out on a log scale when Garmin gives none", () => {
    const check = vitalsCheck([...month, day(DATE, { hrv: 86 })], DATE)!
    // e^(ln 100 ± 2 × 0.08): 85.2 to 117.4, whole numbers inward.
    expect(check.vitals[0]).toMatchObject({ key: 'hrv', low: 86, high: 117, place: 'inside', source: 'own' })
    expect(vitalsVerdict(check)).toBe('Dentro do seu normal.')
  })

  it('learns the normal over 7 nights, and has nothing to say without the night', () => {
    const week = month.slice(-6)
    const check = vitalsCheck([...week, day(DATE, { rhr: 44, sleepHr: 49, hrv: 95, range: [90, 104] })], DATE)!
    expect(check.vitals.map((vital) => vital.key)).toEqual(['hrv'])
    expect(check.learning).toEqual(['restingHr', 'sleepHr'])
    expect(vitalsCheck([...week, day(DATE, { rhr: 44 })], DATE)).toMatchObject({ vitals: [], learning: ['restingHr'] })
    expect(vitalsVerdict(vitalsCheck([...week, day(DATE, { rhr: 44 })], DATE)!)).toBe('Ainda aprendendo o seu normal: precisa de 7 noites com os sinais.')
    expect(vitalsCheck(month, DATE)).toBeUndefined()
    const calm = vitalsCheck([...month, day(DATE, { rhr: 43, sleepHr: 49, breathing: 12 })], DATE)!
    expect(vitalsVerdict(calm)).toBe('Os 3 sinais dentro do seu normal.')
    expect(vitalsLine(calm, 'noite de 30/11')).toMatch(/: FC de repouso 43 bpm, dentro \(40–46\); .*\. Todos dentro do normal\.$/)
  })
})
