import { ChevronRight, Plus } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Sparkline } from '../components/MiniCharts'
import { toneColor } from '../components/tone'
import { Button, cx, SkeletonLines } from '../components/ui'
import { useNow, useSettings } from '../db/hooks'
import type { DailyHealth } from '../db/types'
import { relativeDay, shiftDay, type DayKey } from '../lib/dates'
import { formatDuration, formatFixed, formatSigned } from '../lib/format'
import { changeOver } from '../lib/stats'
import { metricSeries, useWeights } from '../features/body/body'
import { WeightModal } from '../features/body/WeightModal'
import { AgendaItems } from '../features/calendar/components'
import { useAgenda } from '../features/calendar/plans'
import { latestNight, STAGE_CLASS, useDailyHealth } from '../features/garmin/recovery'
import { clock, sleepGoalMin } from '../features/garmin/sleepHabits'
import { nightStages } from '../features/garmin/TodaySleepCard'
import { useTonight } from '../features/garmin/TonightCards'
import { BANDS } from '../features/running/readiness'
import { Factors, ScoreRing, useReadiness } from '../features/running/ReadinessCards'
import { missingText, WeatherNow } from '../features/weather/HomeCards'
import { useForecast, useForecastStatus } from '../features/weather/store'
import { goalText, nextWorkoutFolded, sleepFolded, sleepGlance, sleepTimes, upcomingWorkouts, weatherFolded, weightFolded } from './glance'
import { FOOT_ACTION, Widget, WidgetFoot } from './Widget'

// The panel's widgets for a look at the day: sleep, weather, the next workouts, readiness and weight,
// drawn from what the app keeps on the device (the weather from the forecast the app keeps too).

/** A link into the app's screen with more (the panel opens the app there): the widget's last line. */
function More({ to, children }: { to: string; children: ReactNode }) {
  return (
    <WidgetFoot>
      <Link to={to} className={cx(FOOT_ACTION, 'text-accent-ink')}>
        <span className="truncate">{children}</span>
        <ChevronRight size={16} aria-hidden className="shrink-0" />
      </Link>
    </WidgetFoot>
  )
}

const quiet = (text: string) => <p className="text-sm text-muted">{text}</p>

/** The nights the sleep widget looks back over: the last one, and the week's mean. */
const NIGHTS = 7

export function SleepWidget({ today }: { today: DayKey }) {
  const goalMin = sleepGoalMin(useSettings())
  const days = useDailyHealth(shiftDay(today, -(NIGHTS - 1)), today)
  const glance = days && sleepGlance(days, goalMin)
  return (
    <Widget
      id="sleep"
      summary={glance && glance.date !== today && relativeDay(glance.date, today)}
      folded={days && (glance ? sleepFolded(glance, today) : 'sem noite registrada')}
    >
      {!days ? (
        <SkeletonLines lines={3} />
      ) : glance ? (
        <LastNight days={days} goalMin={goalMin} />
      ) : (
        quiet('Nenhuma noite nos últimos 7 dias. O sono chega pelo Garmin ou pelo Health Connect.')
      )}
      <TonightLine today={today} />
      <More to="/sono">Detalhes do sono</More>
    </Widget>
  )
}

/** Last night: the score, how long and when, against the goal, and the time in each stage. */
function LastNight({ days, goalMin }: { days: DailyHealth[]; goalMin: number }) {
  const night = latestNight(days)!
  const glance = sleepGlance(days, goalMin)!
  const stages = nightStages(night.sleep!, night.sleepStages)
  const total = stages.reduce((sum, part) => sum + part.seconds, 0)
  const times = sleepTimes(glance)
  return (
    <>
      <div className="flex items-end gap-4">
        {glance.score !== undefined && (
          <div className="shrink-0">
            <p className="num text-3xl leading-none">{glance.score}</p>
            <p className="mt-1 text-xs text-ink-2">{glance.quality}</p>
          </div>
        )}
        <div className="min-w-0">
          <p className={cx('num leading-tight', glance.score !== undefined ? 'text-xl' : 'text-3xl')}>
            {formatDuration(glance.totalSec * 1000)}
          </p>
          <p className="mt-0.5 text-xs text-ink-2 tabular-nums">{times ?? 'dormiu'}</p>
        </div>
        <div className="ml-auto shrink-0 text-right text-xs">
          <p className={cx('font-medium', Math.abs(glance.goalDiffMin) <= 15 ? 'text-good' : 'text-ink-2')}>{goalText(glance.goalDiffMin)}</p>
          {glance.averageMin !== undefined && (
            <p className="mt-0.5 text-muted tabular-nums">média {formatDuration(glance.averageMin * 60_000)}</p>
          )}
        </div>
      </div>
      {total > 0 && (
        <>
          <div className="mt-3 flex h-2 overflow-hidden rounded-full" role="img" aria-label="Fases do sono">
            {stages.map((part) => (
              <span key={part.key} className={cx('h-full', STAGE_CLASS[part.key])} style={{ width: `${(part.seconds / total) * 100}%` }} />
            ))}
          </div>
          <ul className="mt-2 grid grid-cols-4 gap-2 text-xs" aria-label="Tempo em cada fase">
            {stages.map((part) => (
              <li key={part.key} className="min-w-0">
                <span className="flex items-center gap-1 text-ink-2">
                  <span aria-hidden className={cx('size-2 shrink-0 rounded-full', STAGE_CLASS[part.key])} />
                  <span className="truncate">{part.label}</span>
                </span>
                <span className="mt-0.5 block font-semibold tabular-nums">{formatDuration(part.seconds * 1000)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}

/** "Hoje à noite": when to fall asleep for the night's need (the Sono screen's card, in a line). */
function TonightLine({ today }: { today: DayKey }) {
  const tonight = useTonight(today)
  if (!tonight) return null
  const { plan, late } = tonight
  const hm = (minutes: number) => formatDuration(minutes * 60_000)
  let text: string
  if (late !== undefined) text = `Já passou da hora: dormindo agora, seriam cerca de ${hm(late)}.`
  else if (plan.bedtime !== undefined && plan.wake !== undefined)
    text = `Pegar no sono às ${clock(plan.bedtime)} para dormir ${hm(plan.needMin)} e acordar às ${clock(plan.wake)}.`
  else text = `${hm(plan.needMin)} de sono (meta de ${hm(plan.goalMin)}).`
  return (
    <p className="mt-3 border-t border-line pt-2 text-sm">
      <span className="font-medium">Hoje à noite: </span>
      <span className="text-ink-2">{text}</span>
    </p>
  )
}

export function WeatherWidget() {
  const now = useNow(60_000).getTime()
  const { place, forecast, loading } = useForecast()
  const status = useForecastStatus()
  const reading = place === undefined || (loading && !forecast)
  return (
    <Widget id="weather" folded={forecast && weatherFolded(forecast, now)}>
      {reading ? (
        <SkeletonLines lines={3} />
      ) : place && forecast ? (
        <WeatherNow place={place} forecast={forecast} now={now} />
      ) : (
        quiet(missingText(!!place, !!status.failedAt))
      )}
      <More to="/clima">Previsão completa</More>
    </Widget>
  )
}

/** Two weeks of the calendar: today's workouts and the next ones. */
const AGENDA_DAYS = 14

export function AgendaWidget({ today }: { today: DayKey }) {
  const agenda = useAgenda(today, shiftDay(today, AGENDA_DAYS - 1), today)
  const items = useMemo(() => agenda && upcomingWorkouts(agenda, today), [agenda, today])
  return (
    <Widget id="agenda" folded={items && (nextWorkoutFolded(items, today) ?? 'nada programado')}>
      {!items ? (
        <SkeletonLines lines={3} />
      ) : items.length === 0 ? (
        quiet('Nada programado nas próximas duas semanas.')
      ) : (
        <AgendaItems items={items} today={today} showDay compact />
      )}
      <More to="/calendario">Calendário</More>
    </Widget>
  )
}

export function ReadinessWidget({ today }: { today: DayKey }) {
  const result = useReadiness(today)
  const band = result && BANDS[result.band]
  return (
    <Widget
      id="readiness"
      summary={result && result.date !== today && relativeDay(result.date, today)}
      folded={result === null ? 'sem dados' : result && band && `${result.score} · ${band.label.toLowerCase()}`}
    >
      {result === undefined && <SkeletonLines lines={3} />}
      {result === null && quiet('Faltam dados: a nota precisa de dois entre sono, HRV, FC de repouso e carga de treino.')}
      {result && band && (
        <>
          <div className="flex items-center gap-4" role="img" aria-label={`Prontidão ${result.score} de 100: ${band.label.toLowerCase()}`}>
            <ScoreRing score={result.score} color={band.color} />
            <div className="min-w-0">
              <p className="text-lg font-semibold">{band.label}</p>
              <p className="text-sm text-ink-2">{band.advice}</p>
            </div>
          </div>
          <div className="mt-3">
            <Factors result={result} />
          </div>
        </>
      )}
      <More to="/sono">Recuperação</More>
    </Widget>
  )
}

/** The weight trend drawn over these last days. */
const TREND_DAYS = 60

export function WeightWidget({ today }: { today: DayKey }) {
  const weights = useWeights()
  const goal = useSettings().weightGoal?.targetKg
  const [adding, setAdding] = useState(false)
  const series = useMemo(() => metricSeries(weights ?? [], (entry) => entry.weightKg), [weights])
  const latest = weights?.at(-1)
  const trendNow = series.trend.at(-1)?.value
  const change7 = changeOver(series.trend, 7)
  const change30 = changeOver(series.trend, 30)
  const from = shiftDay(today, -TREND_DAYS)
  const trend = series.trend.filter((point) => point.date >= from)
  const weighedToday = !!weights?.some((entry) => entry.date === today)
  return (
    <Widget id="weight" folded={weights && (latest ? weightFolded(latest.weightKg, change7) : 'nenhuma pesagem')}>
      {!weights ? (
        <SkeletonLines lines={3} />
      ) : latest ? (
        <>
          <div className="flex items-end gap-3">
            <p className="num text-3xl leading-none">
              {formatFixed(latest.weightKg)}
              <span className="ml-1 text-sm font-normal text-ink-2">kg</span>
            </p>
            <p className="min-w-0 truncate pb-0.5 text-xs text-ink-2">
              {relativeDay(latest.date, today)}
              {trendNow !== undefined && ` · tendência ${formatFixed(trendNow)} kg`}
            </p>
          </div>
          {trend.length > 1 && (
            <div className="mt-3">
              <Sparkline
                values={trend.map((point) => point.value)}
                color={toneColor('body')}
                label={`Tendência do peso nos últimos ${TREND_DAYS} dias`}
                height={48}
              />
            </div>
          )}
          <p className="mt-2 text-xs text-muted">
            {[
              change7 !== undefined && `${formatSigned(change7)} kg em 7 dias`,
              change30 !== undefined && `${formatSigned(change30)} kg em 30 dias`,
              goal !== undefined && trendNow !== undefined && `faltam ${formatFixed(Math.abs(trendNow - goal))} kg para a meta`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </>
      ) : (
        quiet('Nenhuma pesagem ainda.')
      )}
      {weights && !weighedToday && (
        <Button size="sm" variant="secondary" className="mt-3 w-full" onClick={() => setAdding(true)}>
          <Plus size={16} /> Registrar o peso de hoje
        </Button>
      )}
      <More to="/corpo">Gráficos do corpo</More>
      {adding && <WeightModal entry={null} onClose={() => setAdding(false)} />}
    </Widget>
  )
}
