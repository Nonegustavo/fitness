import type { AgendaItem } from '../features/calendar/agenda'
import { shortTitle } from '../features/calendar/agenda'
import { latestNight, sleepQuality } from '../features/garmin/recovery'
import { sleepBalance } from '../features/garmin/sleepHabits'
import { weatherCondition } from '../features/activities/weather'
import { dayOf, degrees, localDay, nowWeather, type Forecast } from '../features/weather/forecast'
import type { DailyHealth } from '../db/types'
import { formatTime, parseDay, relativeDay, shiftDay, type DayKey } from '../lib/dates'
import { formatDuration, formatFixed, formatSigned } from '../lib/format'

// What the panel's newer widgets say at a glance (and folded): pure, over the app's own data.

/** Last night in short: how long, the score, when, against the goal and the last week's mean. */
export interface SleepGlance {
  /** The day the night ended on. */
  date: DayKey
  totalSec: number
  score?: number
  quality?: string
  start?: number
  end?: number
  /** Slept minus the goal, in minutes. */
  goalDiffMin: number
  /** The mean of the last 7 nights (this one included), when there are at least two. */
  averageMin?: number
}

/** The latest night in the days given (newest last); undefined with none. */
export function sleepGlance(days: DailyHealth[], goalMin: number): SleepGlance | undefined {
  const night = latestNight(days)
  const sleep = night?.sleep
  if (!night || !sleep) return undefined
  const balance = sleepBalance(days, night.id, goalMin)
  return {
    date: night.id,
    totalSec: sleep.totalSec,
    ...(sleep.score !== undefined && { score: sleep.score, quality: sleepQuality(sleep.score) }),
    ...(sleep.start !== undefined && { start: sleep.start }),
    ...(sleep.end !== undefined && { end: sleep.end }),
    goalDiffMin: Math.round(sleep.totalSec / 60 - goalMin),
    ...(balance && balance.nights > 1 && { averageMin: Math.round(balance.averageMin) }),
  }
}

/** "7h32 · nota 84", "7h32 · ontem": the night folded. */
export function sleepFolded(glance: SleepGlance, today: DayKey): string {
  const parts = [formatDuration(glance.totalSec * 1000)]
  if (glance.score !== undefined) parts.push(`nota ${glance.score}`)
  if (glance.date !== today) parts.push(relativeDay(glance.date, today))
  return parts.join(' · ')
}

/** "23:40 – 07:12", when the night has both. */
export const sleepTimes = (glance: Pick<SleepGlance, 'start' | 'end'>): string | undefined =>
  glance.start !== undefined && glance.end !== undefined ? `${formatTime(glance.start)} – ${formatTime(glance.end)}` : undefined

/** "na meta", "40 min abaixo da meta", "1h10 acima da meta" (within 15 minutes is on it). */
export function goalText(diffMin: number): string {
  if (Math.abs(diffMin) <= 15) return 'na meta'
  return `${formatDuration(Math.abs(diffMin) * 60_000)} ${diffMin < 0 ? 'abaixo' : 'acima'} da meta`
}

/** The weather now, folded: "22° · nublado · máx 27°"; undefined when the forecast doesn't cover now. */
export function weatherFolded(forecast: Forecast, now: number): string | undefined {
  const current = nowWeather(forecast, now)
  const day = dayOf(forecast, localDay(now, forecast.utcOffsetSec))
  if (!current && !day) return undefined
  const sky = weatherCondition(current?.code ?? day?.code)
  const parts = [current ? degrees(current.tempC) : `${degrees(day!.minC)} a ${degrees(day!.maxC)}`]
  if (sky) parts.push(sky)
  if (current && day) parts.push(`máx ${degrees(day.maxC)}`)
  if (day?.rainChance !== undefined && day.rainChance >= 30) parts.push(`chuva ${day.rainChance}%`)
  return parts.join(' · ')
}

/** The workouts the panel lists: today's (any status), then the next planned ones, `count` in all. */
export function upcomingWorkouts(agenda: AgendaItem[], today: DayKey, count = 4): AgendaItem[] {
  const workouts = agenda.filter((item) => item.kind !== 'rest')
  const todays = workouts.filter((item) => item.date === today)
  const ahead = workouts.filter((item) => item.date > today && item.status === 'planned')
  return [...todays, ...ahead].slice(0, Math.max(count, todays.length))
}

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']

/** "Rodagem 8 km · hoje 07:00", "Pernas · amanhã": the next workout still to do, folded. */
export function nextWorkoutFolded(items: AgendaItem[], today: DayKey): string | undefined {
  const next = items.find((item) => item.status === 'active') ?? items.find((item) => item.status === 'planned' && item.date >= today)
  if (!next) return items.some((item) => item.date === today && item.status === 'done') ? 'feito hoje' : undefined
  if (next.status === 'active') return `${shortTitle(next)} · em andamento`
  const day =
    next.date === today
      ? 'hoje'
      : next.date === shiftDay(today, 1)
        ? 'amanhã'
        : WEEKDAYS[parseDay(next.date).getDay()]
  return `${shortTitle(next)} · ${day}${next.time !== undefined ? ` ${formatTime(next.time)}` : ''}`
}

/** "82,4 kg · −0,3 em 7 dias". */
export const weightFolded = (kg: number, change7: number | undefined): string =>
  `${formatFixed(kg)} kg${change7 !== undefined ? ` · ${formatSigned(change7)} em 7 dias` : ''}`
