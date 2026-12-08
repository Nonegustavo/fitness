import { BedDouble } from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router'
import { Card, SkeletonCard } from '../../components/ui'
import { useNow, useSettings } from '../../db/hooks'
import { shiftDay, type DayKey } from '../../lib/dates'
import { formatDuration } from '../../lib/format'
import { useDailyLoads } from '../running/LoadCards'
import { Note, SmallCard, TileSkeleton, Value } from '../today/tiles'
import { useDailyHealth } from './recovery'
import { clock, sleepGoalMin } from './sleepHabits'
import { needParts, needSummary, nightHours, sleepFrom, sleepPlan, tonightWakeDate, wakeFromText, type SleepPlan } from './sleepPlan'

const hm = (minutes: number) => formatDuration(minutes * 60_000)

export interface Tonight {
  plan: SleepPlan
  /** The sleep left falling asleep now, once the time to fall asleep has passed. */
  late?: number
}

/** Tonight's sleep (past midnight, the night under way): the need and when to fall asleep; undefined while loading. */
export function useTonight(today: DayKey): Tonight | undefined {
  const settings = useSettings()
  const goalMin = sleepGoalMin(settings)
  const now = useNow(5 * 60_000)
  const wakeDate = tonightWakeDate(today, now.getHours())
  const days = useDailyHealth(shiftDay(wakeDate, -28), wakeDate)
  const loads = useDailyLoads()
  const plan = useMemo(
    () => (days && loads ? sleepPlan({ days, wakeDate, goalMin, load: loads.get(shiftDay(wakeDate, -1)) }) : undefined),
    [days, loads, wakeDate, goalMin],
  )
  if (!plan) return undefined
  const hours = nightHours(now.getTime())
  return { plan, late: plan.bedtime !== undefined && hours > plan.bedtime ? sleepFrom(plan, hours) : undefined }
}

/**
 * The time to fall asleep, the need it comes from and what makes it up; the usual bedtime when later.
 * `compact` fits Em foco's fixed height: the parts in one line, and no note on the time spent awake.
 */
function TonightBody({ plan, late, compact = false }: Tonight & { compact?: boolean }) {
  const parts = needParts(plan)
  return (
    <>
      {plan.bedtime !== undefined && plan.wake !== undefined ? (
        <div>
          <p className="text-4xl leading-none font-semibold tabular-nums">{clock(plan.bedtime)}</p>
          <p className="mt-1 text-sm text-ink-2">
            Pegar no sono a essa hora para dormir {hm(plan.needMin)} e acordar às {clock(plan.wake)}, {wakeFromText(plan)}.
          </p>
        </div>
      ) : (
        <div>
          <p className="text-4xl leading-none font-semibold tabular-nums">{hm(plan.needMin)}</p>
          <p className="mt-1 text-sm text-ink-2">de sono. Com 3 noites com horário, aparece a hora de pegar no sono.</p>
        </div>
      )}
      {parts.length > 1 &&
        (compact ? (
          <p className="mt-2 text-xs text-muted">
            {hm(plan.needMin)}: {needSummary(plan)}.
          </p>
        ) : (
          <ul className="mt-3 space-y-1 text-sm">
            {parts.map((part, index) => (
              <li key={part.label} className="flex items-baseline gap-3">
                <span className="min-w-0 flex-1 text-ink-2">{part.label}</span>
                <span className="tabular-nums">{index === 0 ? hm(part.minutes) : `+${hm(part.minutes)}`}</span>
              </li>
            ))}
          </ul>
        ))}
      {late !== undefined ? (
        <p className="mt-3 text-sm">Já passou da hora: dormindo agora, seriam cerca de {hm(late)}.</p>
      ) : (
        plan.usualBedtime !== undefined &&
        plan.usualSleepMin !== undefined && (
          <p className="mt-3 text-sm">
            No seu horário de costume ({clock(plan.usualBedtime)}), seriam cerca de {hm(plan.usualSleepMin)}.
          </p>
        )
      )}
      {!compact && plan.bedtime !== undefined && plan.awakeMin > 0 && (
        <p className="mt-2 text-xs text-muted">A hora já conta os {hm(plan.awakeMin)} que você costuma passar acordado durante a noite.</p>
      )}
    </>
  )
}

/** Tonight's sleep on the Sono page: the same on every night's page, so the page works it out once. */
export function TonightCard({ tonight }: { tonight: Tonight | undefined }) {
  if (!tonight) return <SkeletonCard lines={5} />
  return (
    <Card title="Hoje à noite">
      <TonightBody {...tonight} />
    </Card>
  )
}

export function TonightBig({ today }: { today: DayKey }) {
  const tonight = useTonight(today)
  if (!tonight) return <SkeletonCard lines={5} />
  return (
    <Card
      icon={BedDouble}
      tone="sleep"
      title="Hoje à noite"
      action={
        <Link to="/sono" className="text-sm font-medium text-accent-ink">
          Sono
        </Link>
      }
    >
      <TonightBody {...tonight} compact />
    </Card>
  )
}

export function TonightSmall({ today }: { today: DayKey }) {
  const tonight = useTonight(today)
  if (!tonight) return <TileSkeleton />
  const { plan, late } = tonight
  return (
    <SmallCard icon={BedDouble} tone="sleep" label="Hoje à noite" to="/sono">
      {plan.bedtime !== undefined && plan.wake !== undefined ? (
        <>
          <Value value={clock(plan.bedtime)} unit="dormir" />
          <Note clamp={2}>
            {late !== undefined
              ? `Já passou: dormindo agora, ${hm(late)}`
              : `${hm(plan.needMin)} de sono, acordar às ${clock(plan.wake)}`}
          </Note>
        </>
      ) : (
        <>
          <Value value={hm(plan.needMin)} unit="de sono" />
          <Note>meta de {hm(plan.goalMin)}</Note>
        </>
      )}
    </SmallCard>
  )
}
