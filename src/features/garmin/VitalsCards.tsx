import { ArrowDown, ArrowUp, CircleAlert, CircleCheck, Stethoscope } from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router'
import { Card, cx, SkeletonCard } from '../../components/ui'
import { relativeDay, shiftDay, type DayKey } from '../../lib/dates'
import { readinessDay } from '../running/readiness'
import { Note, SmallCard, TileSkeleton, Value } from '../today/tiles'
import { useDailyHealth } from './recovery'
import { BASELINE_NIGHTS, vitalsCheck, vitalsVerdict, warnings, type Vital, type VitalsCheck } from './vitals'

/** The night of `date` against the 30 before it; null without any of the signs, undefined while loading. */
function useNightVitals(date: DayKey): VitalsCheck | null | undefined {
  const health = useDailyHealth(shiftDay(date, -BASELINE_NIGHTS), date)
  return useMemo(() => (health ? (vitalsCheck(health, date) ?? null) : undefined), [health, date])
}

/** The Hoje's night: today's once the watch has brought it, else yesterday's, like the readiness. */
function useTodayVitals(today: DayKey): VitalsCheck | null | undefined {
  const health = useDailyHealth(shiftDay(today, -BASELINE_NIGHTS - 1), today)
  return useMemo(() => (health ? (vitalsCheck(health, readinessDay(health, today)) ?? null) : undefined), [health, today])
}

/** Red for several signs out at once, the plain ink for one, quieter when all is normal. */
const verdictClass = (check: VitalsCheck) => {
  const out = warnings(check).length
  return out >= 2 ? 'text-critical' : out === 1 ? 'text-ink' : 'text-ink-2'
}

/** A sign's mark: a check inside the normal, an alert out on the bad side, an arrow out on the good one. */
function Mark({ vital }: { vital: Vital }) {
  if (vital.warning) {
    return (
      <span className="text-critical">
        <CircleAlert size={18} aria-hidden />
        <span className="sr-only">{vital.place === 'above' ? 'acima do normal' : 'abaixo do normal'}</span>
      </span>
    )
  }
  if (vital.place === 'inside') {
    return (
      <span className="text-good">
        <CircleCheck size={18} aria-hidden />
        <span className="sr-only">dentro do normal</span>
      </span>
    )
  }
  const Arrow = vital.place === 'above' ? ArrowUp : ArrowDown
  return (
    <span className="text-muted">
      <Arrow size={18} aria-hidden />
      <span className="sr-only">{vital.place === 'above' ? 'acima do normal' : 'abaixo do normal'}</span>
    </span>
  )
}

function VitalRows({ check }: { check: VitalsCheck }) {
  return (
    <ul className="divide-y divide-line">
      {check.vitals.map((vital) => (
        <li key={vital.key} className="flex items-center gap-3 py-2">
          <span className="min-w-0 flex-1">
            <span className="block text-sm">{vital.label}</span>
            <span className="block text-xs text-muted">
              normal {vital.low}–{vital.high} {vital.unit}
              {vital.source === 'garmin' && ' (Garmin)'}
            </span>
          </span>
          <span className="text-lg font-semibold tabular-nums">
            {vital.value}
            <span className="ml-1 text-xs font-normal text-ink-2">{vital.unit}</span>
          </span>
          <Mark vital={vital} />
        </li>
      ))}
    </ul>
  )
}

function VitalsBody({ check }: { check: VitalsCheck }) {
  return (
    <>
      <p className={cx('text-sm', verdictClass(check))}>{vitalsVerdict(check)}</p>
      {check.vitals.length > 0 && (
        <div className="mt-2">
          <VitalRows check={check} />
        </div>
      )}
    </>
  )
}

const NOTE = 'O normal é o das 30 noites anteriores (média ± 2 desvios); o da HRV, a faixa equilibrada do Garmin.'

/** The night's vital signs on the Sono page, for the night shown. */
export function NightVitalsCard({ date }: { date: DayKey }) {
  const check = useNightVitals(date)
  if (check === undefined) return <SkeletonCard lines={4} />
  if (!check) return null
  return (
    <Card title="Monitor de saúde">
      <VitalsBody check={check} />
      <p className="mt-2 text-xs text-muted">{NOTE}</p>
    </Card>
  )
}

const title = (check: VitalsCheck, today: DayKey) =>
  check.date === today ? 'Monitor de saúde' : `Monitor de saúde · ${relativeDay(check.date, today)}`

export function VitalsBig({ today }: { today: DayKey }) {
  const check = useTodayVitals(today)
  if (check === undefined) return <SkeletonCard lines={5} />
  if (!check) return null
  return (
    <Card
      icon={Stethoscope}
      tone="recovery"
      title={title(check, today)}
      action={
        <Link to="/sono" className="text-sm font-medium text-accent-ink">
          Sono
        </Link>
      }
    >
      <VitalsBody check={check} />
    </Card>
  )
}

export function VitalsSmall({ today }: { today: DayKey }) {
  const check = useTodayVitals(today)
  if (check === undefined) return <TileSkeleton />
  if (!check) return null
  const out = warnings(check)
  // A short label that shows whole in the grid, and the night's day in the note, as on the other small cards.
  const day = check.date === today ? '' : `${relativeDay(check.date, today)} · `
  return (
    <SmallCard icon={Stethoscope} tone="recovery" label="Saúde" to="/sono">
      {check.vitals.length === 0 ? (
        <>
          <Value value="—" />
          <Note clamp={2}>Aprendendo o seu normal</Note>
        </>
      ) : out.length === 0 ? (
        <>
          <Value value="Normal" unit={`${check.vitals.length} ${check.vitals.length === 1 ? 'sinal' : 'sinais'}`} />
          <Note clamp={2}>
            {day}
            {check.vitals.map((vital) => vital.label).join(', ')}
          </Note>
        </>
      ) : (
        <>
          <Value value={<span className={cx(out.length >= 2 && 'text-critical')}>{out.length} fora</span>} unit="do normal" />
          <Note clamp={2}>
            {day}
            {out.map((vital) => `${vital.place === 'above' ? '↑' : '↓'} ${vital.label}`).join(' · ')}
          </Note>
        </>
      )}
    </SmallCard>
  )
}
