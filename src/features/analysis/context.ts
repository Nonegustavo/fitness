import type { DailyInsight, Exercise, Habit, MeasurementEntry, Race, Settings } from '../../db/types'
import { dayRange, formatDay, formatTime, shiftDay, weekStart, type DayKey } from '../../lib/dates'
import { formatDuration, formatNumber } from '../../lib/format'
import { eventKind, type AgendaItem, type AgendaKind } from '../calendar/agenda'
import { coachSummary } from '../calendar/eventText'
import type { PlannedEvent } from '../garmin/calendar'
import { sleepGoalMin } from '../garmin/sleepHabits'
import { planSentence, sleepPlan, tonightWakeDate } from '../garmin/sleepPlan'
import { vitalsCheck, vitalsLine } from '../garmin/vitals'
import { frequencyText, habitTime } from '../habits/habits'
import { describe, highlights, strengthLabel } from '../insights/analysis'
import { buildDailyData, formatMetric, type DailyData, type DayRow, type Metric, type Sources } from '../insights/metrics'
import { mean } from '../insights/stats'
import { firstDayOf } from '../insights/useDailyData'
import { painLines, painsText } from '../journal/pains'
import { dailyLoads } from '../running/load'
import { readinessDay } from '../running/readiness'
import type { EffortSource } from '../running/running'
import { athleteLines } from './athleteLines'
import { checkInLines } from './contextCheckIn'
import {
  adherenceLines,
  bodyLines,
  compositionText,
  dayWorkouts,
  energyLines,
  freshnessLines,
  mealsText,
  measurementText,
  oneLine,
  recoveryParts,
  runningLines,
  sleepHabitsLine,
  sleepParts,
  strengthLines,
  walkingLines,
  weekLines,
  type Freshness,
} from './contextParts'

export const DETAIL_DAYS = 14
/** The last days get each meal and what was in it; the older ones, the totals. */
const MEAL_DAYS = 7
const TREND_DAYS = 30
const DIARY_CHARS = 600
const PLANNED_DAYS = 7
export const PROFILE_CHARS = 3000

/** A workout of the Garmin calendar as the summary tells it, with the kind the calendar gave it. */
export type PlannedWorkout = PlannedEvent & { kind?: AgendaKind }

/**
 * The Garmin calendar's workouts for the summary: the time the user planned each one at, when there
 * is one, the coach's prescription from SisRUN in place of the description, and the kind the calendar
 * gave it, so the walks stay apart from the running. A walk's distance estimated at a running pace
 * (SisRUN gives only its time) is left out.
 */
export function plannedWorkouts(visible: PlannedEvent[] | null, agenda: AgendaItem[]): PlannedWorkout[] | null {
  if (!visible) return null
  const items = new Map(agenda.flatMap((item) => (item.event ? [[item.event, item] as const] : [])))
  return visible.map((event) => {
    const item = items.get(event)
    if (!item) return event
    const coach = item.coach && item.kind === 'walk' && item.coach.plannedKmEstimated ? { ...item.coach, plannedKm: undefined } : item.coach
    const text = coach && coachSummary(coach)
    return {
      ...event,
      kind: item.kind,
      ...(item.time !== undefined && { time: item.time }),
      ...(text && { description: event.description ? `${text} · ${event.description}` : text }),
    }
  })
}

export interface ContextInput {
  sources: Sources
  settings: Settings
  /** The coach's workouts from the Garmin calendar; `time` is the one the user planned, when set. */
  planned: PlannedWorkout[] | null
  /** The races of the app's list. */
  races?: Race[]
  /** Templates scheduled in the app and not done yet. */
  gymPlans?: { date: DayKey; name: string; time?: string }[]
  /** Walks scheduled in the app (once or every week) and not done yet. */
  walkPlans?: { date: DayKey; title: string; time?: string }[]
  /** Yesterday's analysis, so today's doesn't repeat it. */
  previous?: DailyInsight
  /** The analyses of the last days, for their tips. */
  insights?: DailyInsight[]
  /** Exercise names and muscles, for the gym workouts. */
  exercises?: Map<string, Exercise>
  measurements?: MeasurementEntry[]
  /** The runs' best stretches (their samples, or the cache of what they hold), for the records and predictions. */
  streams?: EffortSource
  /** The calendar of the last two weeks and the next one: planned against done. */
  agenda?: AgendaItem[]
  /** When each source last brought data. */
  synced?: Freshness
  today: DayKey
  now: Date
}

/** What a day of data would need for the analysis to say anything. */
export function hasRecentData(sources: Sources, today: DayKey): boolean {
  const data = buildDailyData(sources, shiftDay(today, -6), today)
  return [...data.rows.values()].filter((row) => Object.keys(row).length >= 3).length >= 3
}

const section = (out: string[], title: string, lines: string[]) => {
  if (lines.length > 0) out.push('', `## ${title}`, ...lines)
}

/**
 * Everything the daily analysis reads, as plain text: the goals, how fresh the data is, the last
 * two weeks day by day (sleep, recovery, each workout with what the user said about it, the meals,
 * the diary), the last weeks one line each, the lifts, the running, the body, the energy balance,
 * how well the plan and the habits were kept, the last month against the one before, the relations
 * the app found and the workouts planned ahead. Built on the device, from the local data.
 */
export function buildContext(input: ContextInput): string {
  const { sources, settings, planned, gymPlans, previous, today, now } = input
  const exercises = input.exercises ?? new Map<string, Exercise>()
  const first = firstDayOf(sources) ?? today
  const all = buildDailyData(sources, first, today)
  const metric = new Map(all.metrics.map((m) => [m.key, m]))
  const habits = sources.habits.filter((habit) => !habit.archived)
  const out: string[] = []

  out.push(`Hoje é ${formatDay(today, "EEEE, d 'de' MMMM 'de' yyyy")}; agora são ${formatTime(now.getTime())}.`)
  if (previous) out.push(`A análise de ontem começou com: "${previous.headline}". Não repita, traga o que mudou.`)

  const profile = settings.profile?.trim()
  if (profile) {
    out.push('', '## Sobre a pessoa (escrito por ela)')
    out.push('Leve em conta a rotina, as limitações e os objetivos abaixo ao interpretar os dados e ao dar dicas.')
    out.push(profile.slice(0, PROFILE_CHARS))
  }

  out.push('', '## Metas')
  out.push(`- Água: ${formatNumber(settings.waterGoalMl / 1000, 1)} L por dia.`)
  const goals = settings.nutrition
  if (goals) {
    out.push(`- Alimentação: ${macros(goals.normal)} por dia.`)
    if (goals.training) out.push(`- Em dia de treino: ${macros(goals.training)}.`)
  }
  const weightGoal = settings.weightGoal
  if (weightGoal) {
    const rate = formatNumber(Math.abs(weightGoal.kgPerWeek), 2)
    const pace =
      weightGoal.kgPerWeek === 0 ? 'manter' : `${weightGoal.kgPerWeek < 0 ? 'perder' : 'ganhar'} ${rate} kg por semana`
    out.push(`- Peso: chegar a ${formatNumber(weightGoal.targetKg, 1)} kg (${pace}).`)
  }
  const sleepGoal = sleepGoalMin(settings)
  out.push(`- Sono: ${formatDuration(sleepGoal * 60_000)} por noite.`)
  for (const habit of habits) out.push(`- Hábito: ${describeHabit(habit)}.`)

  const todaysLogs = sources.foodLogs.filter((log) => log.date === today)
  section(
    out,
    'De quando são os dados',
    freshnessLines(input.synced ?? {}, {
      date: today,
      weighed: sources.weights.some((entry) => entry.date === today),
      lastMeal: todaysLogs.length ? Math.max(...todaysLogs.map((log) => log.time)) : undefined,
      slept: sources.health.some((row) => row.id === today && row.sleep),
      workouts:
        sources.activities.filter((activity) => activity.date === today).length +
        sources.sessions.filter((session) => session.date === today && session.endedAt).length,
    }),
  )

  out.push('', `## Últimos ${DETAIL_DAYS} dias (do mais recente)`)
  dayRange(shiftDay(today, -(DETAIL_DAYS - 1)), today)
    .reverse()
    .forEach((day, index) => {
      out.push(dayLine(day, all.rows.get(day), metric, input, habits, exercises))
      if (index < MEAL_DAYS) {
        const meals = mealsText(sources.foodLogs.filter((log) => log.date === day))
        if (meals) out.push(`  Refeições: ${meals}`)
      }
      const diary = sources.journal.find((entry) => entry.id === day)?.text.trim()
      if (diary) out.push(`  Diário: "${diary.length > DIARY_CHARS ? `${diary.slice(0, DIARY_CHARS)}…` : diary}"`)
      const pains = painsText(sources.pains ?? [], day)
      if (pains) out.push(`  Dores (de 1 a 10): ${pains}`)
    })

  // The habit behind the nights above: when they usually start and end, the week against the goal, and
  // tonight's need with the time to fall asleep; then last night's vital signs against their normal.
  const sleepHabits = sleepHabitsLine(sources.health, today, sleepGoal)
  const slept = sources.health.some((row) => row.sleep)
  const wakeDate = tonightWakeDate(today, now.getHours())
  const tonight =
    slept &&
    planSentence(
      sleepPlan({
        days: sources.health,
        wakeDate,
        goalMin: sleepGoal,
        load: dailyLoads(sources.activities, sources.streams).get(shiftDay(wakeDate, -1)),
      }),
    )
  section(out, 'Sono: regularidade, saldo contra a meta e hoje à noite', [sleepHabits, tonight].filter((line): line is string => !!line))
  const night = readinessDay(sources.health, today)
  const vitals = vitalsCheck(sources.health, night)
  const vitalsText = vitals && vitalsLine(vitals, night === today ? 'noite passada' : `noite que terminou em ${formatDay(night, 'd/MM')}`)
  section(out, 'Monitor de saúde (calculado pelo app)', vitalsText ? [vitalsText] : [])
  section(out, 'Semanas (domingo a sábado; da mais antiga à atual)', weekLines(sources, today))
  section(out, 'Musculação', strengthLines(sources.sessions, exercises, today))
  const week = weekStart(today)
  section(
    out,
    'Corrida',
    runningLines(
      {
        activities: sources.activities,
        streams: input.streams,
        weekAgenda: input.agenda?.filter((item) => item.date >= week && item.date <= shiftDay(week, 6)),
        events: planned,
        races: input.races,
      },
      today,
    ),
  )
  section(out, 'Caminhada', walkingLines(sources.activities, settings.walkRoutine, today))
  section(
    out,
    'Corpo',
    bodyLines({ weights: sources.weights, measurements: input.measurements ?? [], sites: settings.measurementSites, settings }, today),
  )
  section(out, 'Dores e desconfortos (contadas no diário, de 1 a 10)', painLines(sources.pains ?? [], today))
  section(out, 'Carga, prontidão e previsões de prova (calculadas pelo app)', athleteLines(input))
  section(out, 'Energia e proteína', energyLines({ foodLogs: sources.foodLogs, weights: sources.weights, health: sources.health }, today))
  section(out, 'Check-in semanal das metas de alimentação', checkInLines(sources, settings, today))
  section(
    out,
    'Constância e aderência',
    adherenceLines(
      {
        agenda: input.agenda,
        habits: sources.habits,
        habitLogs: sources.habitLogs,
        water: sources.waterLogs,
        foodLogs: sources.foodLogs,
        sessions: sources.sessions,
        settings,
        insights: input.insights,
      },
      today,
    ),
  )

  const trends = trendLines(all, today, metric)
  if (trends.length > 0) out.push('', `## Últimos ${TREND_DAYS} dias contra os ${TREND_DAYS} anteriores (médias)`, ...trends)

  const found = highlights(all)
  if (found.length > 0) {
    out.push('', '## Relações que o app encontrou nos dados (estatística, não prova de causa)')
    for (const finding of found) out.push(`- ${describe(finding)} (relação ${strengthLabel(finding)}, ${finding.n} dias)`)
  }

  const upcoming = (date: DayKey) => date >= today && date <= shiftDay(today, PLANNED_DAYS)
  const ahead = (planned ?? []).filter((event) => upcoming(event.date))
  // The walks go in a list of their own, the app's and the coach's: listed among the runs, their km
  // were read as running volume.
  const isWalk = (event: PlannedWorkout) => (event.kind ?? eventKind(event)) === 'walk'
  const coachWalks = ahead.filter(isWalk)
  const workouts = ahead.filter((event) => !isWalk(event))
  const appWalks = (input.walkPlans ?? []).filter((plan) => upcoming(plan.date))
  const eventLine = (event: PlannedWorkout): PlannedLine => {
    // Room for the coach's whole prescription from SisRUN (steps, paces, heart rate and note).
    const detail = event.description ? oneLine(event.description.replace(/\s+/g, ' '), 600) : ''
    return { date: event.date, at: event.time !== undefined ? formatTime(event.time) : undefined, text: `${event.title}${detail ? ` — ${detail}` : ''}` }
  }
  if (workouts.length > 0) {
    out.push('', '## Treinos planejados (SisRUN, pelo Garmin)', ...plannedLines(workouts.map(eventLine)))
  }
  if (coachWalks.length > 0 || appWalks.length > 0) {
    const origins = [appWalks.length > 0 && 'programadas no app', coachWalks.length > 0 && 'do SisRUN, pelo Garmin'].filter(Boolean)
    out.push(
      '',
      `## Caminhadas planejadas (${origins.join(' e ')}; não são corrida: ficam fora do volume e do previsto de corrida)`,
      ...plannedLines([...coachWalks.map(eventLine), ...appWalks.map((plan) => ({ date: plan.date, at: plan.time, text: plan.title }))]),
    )
  }

  const gym = (gymPlans ?? []).filter((plan) => plan.date >= today && plan.date <= shiftDay(today, PLANNED_DAYS))
  if (gym.length > 0) {
    out.push('', '## Musculação programada no app')
    for (const plan of gym) out.push(`- ${formatDay(plan.date, 'EEE d/MM')}: ${plan.name}${plan.time ? ` às ${plan.time}` : ''}`)
  }
  return out.join('\n')
}

interface PlannedLine {
  date: DayKey
  /** "06:30", when it has a time. */
  at?: string
  text: string
}

/** The planned workouts by day and time, one per line. */
const plannedLines = (lines: PlannedLine[]) =>
  [...lines]
    .sort((a, b) => a.date.localeCompare(b.date) || (a.at ?? '99').localeCompare(b.at ?? '99'))
    .map((line) => `- ${formatDay(line.date, 'EEE d/MM')}${line.at ? ` às ${line.at}` : ''}: ${line.text}`)

const macros = (goals: { kcal: number; protein: number; carbs: number; fat: number }) =>
  `${formatNumber(goals.kcal, 0)} kcal, proteína ${formatNumber(goals.protein, 0)} g, carboidratos ${formatNumber(goals.carbs, 0)} g, gorduras ${formatNumber(goals.fat, 0)} g`

function describeHabit(habit: Habit): string {
  const aim = habit.polarity === 'good' ? 'fazer' : 'evitar'
  const time = habitTime(habit)
  const at = time ? `, às ${time}` : ''
  // "3 vezes por semana", "até 2 dias por semana" for a weekly habit.
  const weekly = frequencyText(habit)
  const often = weekly ? `, ${weekly}` : ''
  if (habit.kind === 'check') return `${habit.name} (${aim}${often}${at})`
  const unit = habit.unit ? ` ${habit.unit}` : ''
  const target = habit.target === undefined ? '' : `, ${habit.polarity === 'good' ? 'meta' : 'limite'} ${formatNumber(habit.target)}${unit} por dia`
  return `${habit.name} (${aim}, quantidade${target}${often}${at})`
}

function dayLine(
  day: DayKey,
  row: DayRow | undefined,
  metric: Map<string, Metric>,
  { sources, settings, measurements }: ContextInput,
  habits: Habit[],
  exercises: Map<string, Exercise>,
) {
  const value = (key: string) => row?.[key]
  const show = (key: string) => {
    const v = value(key)
    const m = metric.get(key)
    return v === undefined || !m ? undefined : formatMetric(m, v)
  }
  const health = sources.health.find((entry) => entry.id === day)
  const parts: string[] = [...sleepParts(health)]
  if (!health?.sleep && show('sleepHours')) parts.push(`sono ${show('sleepHours')}`)
  parts.push(...recoveryParts(health))

  const workouts = dayWorkouts(day, sources.activities, sources.sessions, exercises)
  if (workouts.length > 0) parts.push(`treino: ${workouts.join('; ')}`)
  else if (value('activityMinutes') === 0) parts.push('sem treino')

  if (value('kcal') !== undefined) {
    const last = show('lastMeal') ? `, última refeição às ${show('lastMeal')}` : ''
    parts.push(`comeu ${show('kcal')} (proteína ${show('protein')}, carboidratos ${show('carbs')}, gorduras ${show('fat')}${last})`)
  }
  if (show('water')) parts.push(`água ${show('water')}`)
  const weighIn = sources.weights.filter((entry) => entry.date === day).sort((a, b) => a.time - b.time)[0]
  if (weighIn) {
    const composition = compositionText(weighIn)
    parts.push(`peso ${formatNumber(weighIn.weightKg, 1)} kg${composition ? ` (${composition})` : ''}`)
  }
  const measured = (measurements ?? []).find((entry) => entry.date === day)
  const sizes = measured && measurementText(measured, settings.measurementSites)
  if (sizes) parts.push(sizes)
  if (show('mood')) parts.push(`humor ${show('mood')}/5`)
  if (show('energy')) parts.push(`energia ${show('energy')}/5`)

  // A skipped day has no value (it's missing in the correlations), but the reason says why.
  const skips = new Map(sources.habitLogs.filter((log) => log.date === day && log.skipped).map((log) => [log.habitId, log.note]))
  const habitParts = habits.flatMap((habit) => {
    if (skips.has(habit.id)) {
      const note = skips.get(habit.id)?.trim()
      return [`${habit.name} (pulado${note ? `: ${oneLine(note, 120)}` : ''})`]
    }
    const v = value(`habit:${habit.id}`)
    if (v === undefined) return []
    return habit.kind === 'check' ? [`${habit.name} ${v > 0 ? 'sim' : 'não'}`] : [`${habit.name} ${formatNumber(v)}${habit.unit ? ` ${habit.unit}` : ''}`]
  })
  if (habitParts.length > 0) parts.push(`hábitos: ${habitParts.join(', ')}`)

  return `- ${formatDay(day, 'EEE d/MM')}: ${parts.length > 0 ? parts.join(' · ') : 'sem dados'}`
}

const TREND_KEYS = [
  'sleepHours',
  'sleepScore',
  'hrv',
  'restingHr',
  'bodyBattery',
  'stress',
  'steps',
  'kcal',
  'protein',
  'water',
  'weight',
  'bodyFat',
  'mood',
  'energy',
]

function trendLines(data: DailyData, today: DayKey, metric: Map<string, Metric>): string[] {
  const recent = dayRange(shiftDay(today, -(TREND_DAYS - 1)), today)
  const before = dayRange(shiftDay(today, -(2 * TREND_DAYS - 1)), shiftDay(today, -TREND_DAYS))
  const values = (days: DayKey[], key: string) => days.flatMap((day) => (data.rows.get(day)?.[key] === undefined ? [] : [data.rows.get(day)![key]]))
  const lines: string[] = []
  for (const key of TREND_KEYS) {
    const m = metric.get(key)
    const now = values(recent, key)
    if (!m || now.length < 5) continue
    const then = values(before, key)
    const comparison = then.length >= 5 ? ` (antes: ${formatMetric(m, mean(then))})` : ''
    lines.push(`- ${m.label}: ${formatMetric(m, mean(now))}${comparison}`)
  }
  // Training as time per week, counting the days without any.
  const minutes = (days: DayKey[]) => values(days, 'activityMinutes')
  const nowMinutes = minutes(recent)
  if (nowMinutes.length >= 7) {
    const perWeek = (list: number[]) => formatDuration((list.reduce((sum, v) => sum + v, 0) / list.length) * 7 * 60_000)
    const thenMinutes = minutes(before)
    lines.push(`- Treino por semana: ${perWeek(nowMinutes)}${thenMinutes.length >= 7 ? ` (antes: ${perWeek(thenMinutes)})` : ''}`)
  }
  return lines
}
