// The calendar of workouts as Claude reads it (ler_agenda) and the times Claude sets on it
// (agendar_horario). The Garmin calendar and the coach's plan exist only on the devices, so the agenda
// read here is the one the app publishes, one `taskAgenda` record per day (src/features/calendar/share.ts),
// as of the last time the app was open. A time goes where the app keeps it: a Garmin workout's in
// `eventTimes` (setEventTime in src/features/calendar/plans.ts), a gym workout's or a walk's in its
// `workoutPlans` row (reschedule). The day's `taskAgenda` record gets the new time too, so NoneTask and
// the next read show it before the app is opened again; the app publishes its own version then.
// The database lets another app write these three collections and no others
// (supabase/migrations/20261214000000_oauth_schedule_workouts.sql). Pure, so the tests run it in Node.
import { clock, dayIn, dayText, isClock, isDayKey, shiftDay } from './dates.ts'

export const AGENDA_COLLECTION = 'taskAgenda'
export const EVENT_TIMES_COLLECTION = 'eventTimes'
export const PLANS_COLLECTION = 'workoutPlans'

/** The days the app publishes: the past week and the next four (BEHIND_DAYS and AHEAD_DAYS in share.ts). */
export const AGENDA_DAYS_BEHIND = 7
export const AGENDA_DAYS_AHEAD = 28
/** What ler_agenda reads without a period: today and the next week. */
export const DEFAULT_DAYS = 8

/** One workout of a day, as the app publishes it (SharedWorkout in share.ts). */
export interface AgendaWorkout {
  key: string
  kind: string
  title: string
  status: string
  /** "07:00", when it has a time. */
  time?: string
}

export interface AgendaDay {
  date: string
  items: AgendaWorkout[]
  /** When the app built it (ms). */
  builtAt?: number
}

/** A day's record as the app wrote it; undefined when it isn't one. */
export function agendaDay(id: string, data: Record<string, unknown>): AgendaDay | undefined {
  if (!isDayKey(id) || !Array.isArray(data.items)) return undefined
  const items = data.items.flatMap((item): AgendaWorkout[] => {
    if (item === null || typeof item !== 'object') return []
    const { key, kind, title, status, time } = item as Record<string, unknown>
    if (typeof key !== 'string' || typeof title !== 'string') return []
    return [
      {
        key,
        kind: typeof kind === 'string' ? kind : 'other',
        title,
        status: typeof status === 'string' ? status : 'planned',
        ...(typeof time === 'string' && isClock(time) && { time }),
      },
    ]
  })
  return { date: id, items, ...(typeof data.builtAt === 'number' && { builtAt: data.builtAt }) }
}

const KINDS: Record<string, string> = {
  gym: 'musculação',
  run: 'corrida',
  walk: 'caminhada',
  ride: 'pedal',
  swim: 'natação',
  rest: 'descanso',
  other: 'outro',
}

const STATUSES: Record<string, string> = {
  planned: 'planejado',
  done: 'feito',
  missed: 'não feito',
  active: 'em andamento',
}

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']

export const weekday = (day: string): string => WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()]

/** "terça, 15/12/2026" */
const dayLabel = (day: string) => `${weekday(day)}, ${dayText(day)}`

/** Earlier times first and the ones without a time last, as the app orders a day. */
export const byTime = (a: AgendaWorkout, b: AgendaWorkout): number => (a.time ?? '99').localeCompare(b.time ?? '99')

// --- Reading ----------------------------------------------------------------------------------------

export interface AgendaPeriod {
  from: string
  to: string
}

/** The days ler_agenda reads: the ones asked, or today and the next week; or what is wrong. */
export function agendaPeriod(args: unknown, now: Date): AgendaPeriod | string {
  const input = (args ?? {}) as Record<string, unknown>
  for (const value of [input.de, input.ate]) {
    if (value !== undefined && (typeof value !== 'string' || !isDayKey(value))) return 'As datas vão no formato AAAA-MM-DD, como 2026-12-15.'
  }
  const today = dayIn(now)
  const from = (input.de as string | undefined) ?? today
  const to = (input.ate as string | undefined) ?? shiftDay(from, DEFAULT_DAYS - 1)
  if (from > to) return `O período começa (de, ${dayText(from)}) depois de acabar (ate, ${dayText(to)}).`
  if (to > shiftDay(from, 40)) return 'Leia no máximo 40 dias de uma vez.'
  return { from, to }
}

/** The agenda of the days asked, as Claude reads it: each workout with the key agendar_horario takes. */
export function agendaText(days: AgendaDay[], period: AgendaPeriod, now: Date): string {
  const today = dayIn(now)
  const lines: string[] = []
  const range = period.from === period.to ? dayText(period.from) : `${dayText(period.from)} a ${dayText(period.to)}`
  if (days.length === 0) {
    lines.push(
      `A agenda de treinos de ${range} não está no servidor. O app publica a agenda (a semana passada e as próximas 4) quando é aberto, no celular ou no computador, com a sincronização ligada.`,
    )
    return lines.join('\n')
  }
  const built = days.map((day) => day.builtAt).filter((at): at is number => at !== undefined)
  const oldest = built.length > 0 ? Math.min(...built) : undefined
  lines.push(
    `Agenda de treinos de ${range}, como o app a publicou${oldest !== undefined ? ` (dias montados desde ${dayText(dayIn(new Date(oldest)))} às ${clock(oldest)}, horário de Brasília)` : ''}.`,
    'O que mudou no app ou no calendário do Garmin depois disso só aparece quando o app é aberto. Horários em Brasília.',
    'Para marcar ou mudar a hora de um treino planejado, use agendar_horario com a data e a chave (treino=…) dele.',
    '',
  )
  const byDay = new Map(days.map((day) => [day.date, day]))
  for (let day = period.from; day <= period.to; day = shiftDay(day, 1)) {
    const found = byDay.get(day)
    const head = `${dayLabel(day)}${day === today ? ' (hoje)' : ''}`
    if (!found) {
      lines.push(`${head}: sem agenda publicada.`)
      continue
    }
    if (found.items.length === 0) {
      lines.push(`${head}: nenhum treino.`)
      continue
    }
    lines.push(`${head}:`)
    for (const item of [...found.items].sort(byTime)) {
      const kind = KINDS[item.kind] ?? item.kind
      const status = STATUSES[item.status] ?? item.status
      lines.push(`- ${item.time ?? 'sem hora'}, ${kind}: ${item.title} (${status}). treino=${item.key}`)
    }
  }
  return lines.join('\n')
}

// --- Setting a time ---------------------------------------------------------------------------------

export interface ScheduleEntry {
  date: string
  key: string
  /** "07:30"; undefined takes the time off. */
  time?: string
}

/** The arguments of agendar_horario as an entry, or what is wrong with them. */
export function parseSchedule(args: unknown, now: Date): ScheduleEntry | string {
  const input = (args ?? {}) as Record<string, unknown>
  const today = dayIn(now)
  const date = input.data
  if (typeof date !== 'string' || !isDayKey(date)) return 'A data vai no formato AAAA-MM-DD, como 2026-12-15.'
  if (date < today) return `${dayText(date)} já passou: hoje é ${dayText(today)} no horário de Brasília. Só treinos de hoje em diante ganham horário.`
  if (date > shiftDay(today, AGENDA_DAYS_AHEAD)) return `O app publica a agenda só até ${AGENDA_DAYS_AHEAD} dias à frente (até ${dayText(shiftDay(today, AGENDA_DAYS_AHEAD))}).`
  const key = typeof input.treino === 'string' ? input.treino.trim() : ''
  if (!key) return 'Mande em "treino" a chave do treino, como vem na ler_agenda (treino=…).'
  const time = input.horario
  if (typeof time !== 'string' || (time !== '' && !isClock(time))) return 'O horário vai como HH:MM no horário de Brasília, como 07:30, ou "" para tirar o horário.'
  return { date, key, ...(time !== '' && { time }) }
}

/** Where a workout's time is kept, by its key in the agenda; or why Claude can't set it. */
export type Target = { collection: typeof EVENT_TIMES_COLLECTION; id: string } | { collection: typeof PLANS_COLLECTION; id: string }

export function targetOf(item: AgendaWorkout): Target | string {
  if (item.status === 'done' || item.status === 'active') {
    return 'Esse treino já foi feito (ou está em andamento): a hora dele é a de quando aconteceu.'
  }
  if (item.kind === 'rest') return 'Esse é um dia de descanso do calendário: não tem horário.'
  if (item.key.startsWith('event-')) return { collection: EVENT_TIMES_COLLECTION, id: item.key.slice('event-'.length) }
  if (item.key.startsWith('plan-')) return { collection: PLANS_COLLECTION, id: item.key.slice('plan-'.length) }
  if (item.key.startsWith('race-')) return 'A hora de uma prova é a da largada: ela muda no app, em Provas.'
  return 'Esse treino já foi feito: a hora dele é a de quando aconteceu.'
}

/** A Garmin workout's time as the app saves it (setEventTime): a hidden one stays hidden. */
export function eventTimeData(entry: ScheduleEntry, stored: Record<string, unknown> | undefined): Record<string, unknown> {
  return { date: entry.date, ...(entry.time && { time: entry.time }), ...(stored?.hidden === true && { hidden: true }) }
}

/** A plan's row with the new time, or without one (the app's reschedule drops a cleared time). */
export function planData(entry: ScheduleEntry, stored: Record<string, unknown>): Record<string, unknown> {
  const { time: _old, ...rest } = stored
  return { ...rest, ...(entry.time && { time: entry.time }) }
}

/** The day's agenda with the workout's new time, in the app's order. */
export function agendaWithTime(day: AgendaDay, entry: ScheduleEntry): AgendaWorkout[] {
  return day.items
    .map((item) => {
      if (item.key !== entry.key) return item
      const { time: _old, ...rest } = item
      return { ...rest, ...(entry.time && { time: entry.time }) }
    })
    .sort((a, b) => byTime(a, b) || a.key.localeCompare(b.key))
}

export function scheduleMessage(item: AgendaWorkout, entry: ScheduleEntry, now: Date, agendaUpdated: boolean): string {
  const today = dayIn(now)
  const when = entry.date === today ? `hoje (${dayText(entry.date)})` : dayLabel(entry.date)
  const what = `${KINDS[item.kind] ?? 'treino'} "${item.title}" de ${when}`
  const done = entry.time
    ? item.time === entry.time
      ? `O treino ${what} já estava às ${entry.time}; ficou assim.`
      : `Treino ${what} marcado para ${entry.time} no app${item.time ? ` (antes, ${item.time})` : ''}.`
    : `Horário do treino ${what} tirado no app.`
  return [
    done,
    `Chega aos aparelhos na próxima sincronização (com o app aberto, em até 1 minuto)${agendaUpdated ? '' : '; a agenda lida pela ler_agenda e pelo NoneTask mostra a mudança quando o app for aberto'}.`,
  ].join(' ')
}
