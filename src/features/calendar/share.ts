import { liveQuery } from 'dexie'
import { alive } from '../../db/repo'
import { db, SETTINGS_ID } from '../../db/schema'
import { dayKey, parseDay, shiftDay, type DayKey } from '../../lib/dates'
import type { RemoteRecord } from '../../sync/engine'
import { getSyncState, onSyncStateChange } from '../../sync/controller'
import { supabase } from '../../sync/supabase'
import { plannedEvents } from '../garmin/sync'
import { planWorkouts, readPlan } from '../sisrun/coachPlan'
import { buildAgenda, type AgendaItem, type AgendaStatus } from './agenda'

/**
 * The calendar's workouts, published for NoneTask (github.com/Nonegustavo/nonetask), which shows them
 * on its day pages. The Garmin calendar and the coach's plan only exist on the devices, so the agenda
 * is built here and sent as one `taskAgenda` record per day (id = the day). The app never reads them; the
 * Claude connector reads them (ler_agenda) and changes a day's time there when it sets one (supabase/functions/mcp/schedule.ts).
 */
export const AGENDA_COLLECTION = 'taskAgenda'

/** The days published: the past week (what was done or missed) and the next four. */
export const BEHIND_DAYS = 7
export const AHEAD_DAYS = 28

/** One workout as NoneTask reads it. */
export interface SharedWorkout {
  key: string
  kind: string
  title: string
  status: AgendaStatus
  /** "07:00", when it has a time. */
  time?: string
}

const clock = (time: number): string => {
  const date = new Date(time)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

/** Every day from `from` to `to` with its workouts; a day without any is there too, empty, so one removed goes away. */
export function agendaDays(items: AgendaItem[], from: DayKey, to: DayKey): Map<DayKey, SharedWorkout[]> {
  const days = new Map<DayKey, SharedWorkout[]>()
  for (let day = from; day <= to; day = shiftDay(day, 1)) days.set(day, [])
  for (const item of items) {
    const list = days.get(item.date)
    if (!list) continue
    list.push({
      key: item.key,
      kind: item.kind,
      title: item.title,
      status: item.status,
      ...(item.time !== undefined && { time: clock(item.time) }),
    })
  }
  return days
}

/** The days that changed since the last publish, as records, and what was published after them. */
export function changedDays(
  days: Map<DayKey, SharedWorkout[]>,
  published: Record<DayKey, string>,
  now: number,
): { records: RemoteRecord[]; published: Record<DayKey, string> } {
  const records: RemoteRecord[] = []
  const next: Record<DayKey, string> = {}
  for (const [day, items] of days) {
    const text = JSON.stringify(items)
    next[day] = text
    if (published[day] === text) continue
    records.push({ collection: AGENDA_COLLECTION, id: day, data: { date: day, items, builtAt: now }, updated_at: now, deleted: false })
  }
  return { records, published: next }
}

/** The agenda of the published days, from the local data (as the calendar page builds it). */
async function compute(): Promise<{ from: DayKey; to: DayKey; items: AgendaItem[] }> {
  const today = dayKey()
  const from = shiftDay(today, -BEHIND_DAYS)
  const to = shiftDay(today, AHEAD_DAYS)
  const [settings, sessions, templates, plans, activities, events, eventTimes, races, coachPlan] = await Promise.all([
    db.settings.get(SETTINGS_ID),
    db.workoutSessions.where('date').between(from, to, true, true).toArray(),
    db.workoutTemplates.toArray(),
    // With the deleted rows: a deleted weekly walk's row takes its day off.
    db.workoutPlans.where('date').between(from, to, true, true).toArray(),
    db.activities.where('startTime').aboveOrEqual(parseDay(from).getTime()).toArray(),
    plannedEvents(),
    db.eventTimes.where('date').between(from, to, true, true).toArray(),
    db.races.where('date').between(from, to, true, true).toArray(),
    readPlan(),
  ])
  const items = buildAgenda(from, to, today, {
    plans,
    events,
    sessions: alive(sessions),
    activities: alive(activities),
    templates: alive(templates),
    eventTimes: alive(eventTimes),
    walkRoutine: settings?.walkRoutine,
    coach: planWorkouts(coachPlan),
    races: alive(races),
  })
  return { from, to, items }
}

/** What this device last sent, per account (another account starts from nothing). */
const publishedKey = (email: string) => `nonetask-agenda:${email}`

const readPublished = (email: string): Record<DayKey, string> => {
  try {
    return JSON.parse(localStorage.getItem(publishedKey(email)) ?? '{}') as Record<DayKey, string>
  } catch {
    return {}
  }
}

/** How long the agenda must stay still before it is sent. */
const QUIET_MS = 3_000

/**
 * Keeps NoneTask's copy of the agenda current: a moment after any change to it, when the app comes
 * back (a new day changes what was missed) and after a sync. Only the days that changed go out, and
 * nothing before the first sync of this run (the other devices' plans may not be here yet).
 */
export function startAgendaShare(): void {
  if (!supabase) return
  const client = supabase
  let latest: Awaited<ReturnType<typeof compute>> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let sending = false

  async function send() {
    timer = undefined
    const { email, lastSyncAt } = getSyncState()
    if (!latest || sending || !email || lastSyncAt === undefined) return
    sending = true
    try {
      const { records, published } = changedDays(agendaDays(latest.items, latest.from, latest.to), readPublished(email), Date.now())
      if (records.length === 0) return
      const { error } = await client.rpc('push_records', { items: records })
      if (error) throw new Error(error.message)
      localStorage.setItem(publishedKey(email), JSON.stringify(published))
    } catch (error) {
      // Tried again on the next change, sync or return to the app.
      console.warn('Agenda do NoneTask não enviada', error)
    } finally {
      sending = false
    }
  }

  const later = () => {
    clearTimeout(timer)
    timer = setTimeout(() => void send(), QUIET_MS)
  }

  liveQuery(compute).subscribe({
    next: (agenda) => {
      latest = agenda
      later()
    },
    error: (error: unknown) => console.warn(error),
  })
  const refresh = () => void compute().then((agenda) => ((latest = agenda), later()))
  // A new day moves the published days (and what was missed) even when nothing changed: in the
  // background, kept alive by the service (src/sync/background.ts), the sync notices it.
  let computedDay = dayKey()
  onSyncStateChange(() => {
    if (dayKey() === computedDay) return later()
    computedDay = dayKey()
    refresh()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh()
  })
}
