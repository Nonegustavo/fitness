// What the function writes, one record at a time, on NoneFit's table (records) and NoneTask's (task_records), and
// what it reads for "Agora" and for the calendar. As in ../phonebox/supabase.ts, it acts with the project's
// secret key, which skips the row level security: every call names the one user in its secrets. The tables
// number each write by themselves (rev), and that is how the devices learn of it.
import { shiftDay } from '../mcp/dates.ts'
import { weekStart } from '../phonebox/habits.ts'
import { LIVE, rowReader, SETTINGS, tables } from '../phonebox/supabase.ts'
import type { Bullet } from '../phonebox/tasks.ts'
import { asksGoals, weekGoals, WINDOW, type GoalSettings, type NewGoals } from './goals.ts'
import type { Place, Row, Store } from './marks.ts'
import { monthEnds, type MonthData } from './month.ts'
import type { Activity, NowData } from './now.ts'
import { PLAN_DAYS, type HealthDay, type SleepData } from './sleep.ts'
import { TREND_DAYS, WEIGHT_DAYS, type WeighIn, type WeightData } from './weight.ts'

/** What Claude wrote of a day, through NoneFit's connector. */
export interface Written {
  id: string
  text: string
  createdAt: number
}

/** Reads what comes only when it is asked for. */
export interface MoreReader {
  now(today: string): Promise<NowData>
  month(month: string, today: string): Promise<MonthData>
  /** The nights that a plan for the one that ends on this morning goes by. */
  sleep(morning: string): Promise<SleepData>
  weight(today: string): Promise<WeightData>
  /** Today's analysis, or else yesterday's. */
  analysis(today: string): Promise<Written | undefined>
}

export function moreReader(url: string, key: string, userId: string, fetcher: typeof fetch = fetch): MoreReader {
  const rows = rowReader(url, key, userId, fetcher)
  const since = (day: string): [string, string] => ['data->>date', `gte.${day}`]
  const until = (day: string): [string, string] => ['data->>date', `lte.${day}`]
  const weighIns = (...when: [string, string][]) => rows<WeighIn>('records', 'weights', 'date:data->>date,time:data->time,weightKg:data->weightKg', LIVE, ...when)

  /** The new targets of the week that began on this Sunday, from the four weeks before it. */
  async function goals(week: string, settings: GoalSettings): Promise<NewGoals | undefined> {
    if (!asksGoals(week, settings)) return undefined
    const [from, to] = [since(shiftDay(week, -WINDOW)), until(shiftDay(week, -1))]
    // A week at a time: the database gives a thousand rows at most, and each thing eaten is one.
    const weeks = Array.from({ length: WINDOW / 7 }, (_, i) => shiftDay(week, -7 * (i + 1)))
    const [eaten, weights, trained] = await Promise.all([
      Promise.all(weeks.map((sunday) => rows<{ date: string; kcal: number }>('records', 'foodLogs', 'date:data->>date,kcal:data->nutrients->kcal', LIVE, since(sunday), until(shiftDay(sunday, 6))))),
      weighIns(since(shiftDay(week, -TREND_DAYS)), to),
      rows<{ date: string }>('records', 'workoutSessions', 'date:data->>date', LIVE, from, to),
    ])
    return weekGoals(week, settings, { eaten: eaten.flat(), weights, trained: trained.map(({ date }) => date) })
  }

  return {
    async now(today) {
      const lastWeek = since(shiftDay(today, -7))
      const [sessions, weights, meals, glasses, journal, activities, [settings]] = await Promise.all([
        rows<{ id: string; name: string; startedAt: number }>('records', 'workoutSessions', 'id,name:data->>name,startedAt:data->startedAt', LIVE, ['data->>endedAt', 'is.null']),
        rows<{ date: string }>('records', 'weights', 'date:data->>date', LIVE, lastWeek, until(today)),
        rows<{ date: string; meal: string }>('records', 'foodLogs', 'date:data->>date,meal:data->>meal', LIVE, lastWeek, until(today)),
        rows<{ ml: number; order: number }>('records', 'waterContainers', 'ml:data->ml,order:data->order', LIVE, ['data->>favorite', 'eq.1']),
        rows<{ id: string }>('records', 'journal', 'id', LIVE, ['id', `eq.${today}`]),
        rows<Activity>(
          'records',
          'activities',
          'id,sport:data->>sport,subSport:data->>subSport,title:data->>title,startTime:data->startTime,elapsedSec:data->elapsedSec,notes:data->>notes,effort:data->effort',
          LIVE,
          ['data->>date', `eq.${today}`],
        ),
        rows<GoalSettings & { reminders?: NowData['reminders'] }>(
          'records',
          'settings',
          'reminders:data->smartReminders,nutrition:data->nutrition,weightGoal:data->weightGoal,goalCheckIn:data->goalCheckIn',
          SETTINGS,
        ),
      ])
      const [active] = sessions.sort((a, b) => b.startedAt - a.startedAt)
      const [glass] = glasses.sort((a, b) => a.order - b.order || a.ml - b.ml)
      const week = weekStart(today)
      return {
        active: active && { id: active.id, name: active.name },
        weighed: weights.map(({ date }) => date),
        meals,
        glassMl: glass?.ml,
        journaled: journal.length > 0,
        activities,
        reminders: settings?.reminders,
        // "Agora" only speaks of them on the first two days of the week.
        goals: settings && today <= shiftDay(week, 1) ? await goals(week, settings) : undefined,
      }
    },

    async month(month, today) {
      const { first, last } = monthEnds(month)
      // The copies of what repeats that were written from today on, also the ones then deleted or moved: an id ends with its day.
      const ahead = [...new Set([first, `${month}-01`, last].map((day) => day.slice(0, 7)))].filter((each) => each >= today.slice(0, 7))
      const [bullets, ...copies] = await Promise.all([
        rows<Bullet & { updated_at: number }>(
          'task_records',
          'entries',
          ['id', 'updated_at', 'date:data->>date', ...['type', 'text', 'status', 'time', 'parentId', 'order', 'priority', 'inspiration', 'marks', 'offCalendar'].map((name) => `${name}:data->${name}`)].join(','),
          LIVE,
          ['data->>log', 'eq.daily'],
          since(first),
          until(last),
        ),
        ...ahead.map((each) => rows<{ id: string }>('task_records', 'entries', 'id', ['id', `like.*~${each}-*`])),
      ])
      return { bullets: bullets.map(({ updated_at, ...bullet }) => ({ ...bullet, updatedAt: updated_at })), copies: copies.flat().map(({ id }) => id) }
    },

    async sleep(morning) {
      const [days, trained, [settings]] = await Promise.all([
        rows<HealthDay>(
          'records',
          'dailyHealth',
          'id,sleep:data->sleep,hrv:data->hrv,restingHr:data->restingHr,battery:data->bodyBattery',
          LIVE,
          ['id', `gte.${shiftDay(morning, -PLAN_DAYS)}`],
          ['id', `lte.${morning}`],
        ),
        rows<{ zones: number[] | null }>('records', 'activities', 'zones:data->hrZones->seconds', LIVE, ['data->>date', `eq.${shiftDay(morning, -1)}`]),
        rows<{ goalMin: number | null }>('records', 'settings', 'goalMin:data->sleepGoalMin', SETTINGS),
      ])
      return { days, goalMin: settings?.goalMin, zones: trained.map(({ zones }) => zones) }
    },

    async weight(today) {
      const [weights, [settings]] = await Promise.all([
        weighIns(since(shiftDay(today, -WEIGHT_DAYS))),
        rows<Pick<WeightData, 'goal'>>('records', 'settings', 'goal:data->weightGoal', SETTINGS),
      ])
      return { weights, goal: settings?.goal }
    },

    async analysis(today) {
      const written = await rows<Written>('records', 'claudeAnalyses', 'id,text:data->>text,createdAt:data->createdAt', LIVE, ['id', `gte.${shiftDay(today, -1)}`], ['id', `lte.${today}`])
      return written.sort((a, b) => a.id.localeCompare(b.id)).at(-1)
    },
  }
}

export function markStore(url: string, key: string, userId: string, fetcher: typeof fetch = fetch): Store {
  const { base, headers } = tables(url, key)

  async function ask<T>(table: Place['table'], params: Record<string, string>, init?: { method: 'POST' | 'PATCH'; body: unknown; prefer: string }): Promise<T[]> {
    const response = await fetcher(
      `${base}/${table}?${new URLSearchParams(params)}`,
      init ? { method: init.method, headers: { ...headers, 'Content-Type': 'application/json', Prefer: init.prefer }, body: JSON.stringify(init.body) } : { headers },
    )
    if (!response.ok) throw new Error(`${table}: the database answered ${response.status}`)
    return (await response.json()) as T[]
  }

  const at = ({ collection, id }: Place) => ({ user_id: `eq.${userId}`, collection: `eq.${collection}`, id: `eq.${id}` })

  return {
    async read(place) {
      const [row] = await ask<Row>(place.table, { select: 'data,updated_at,deleted', ...at(place) })
      return row
    },
    async write(place, row, before) {
      const written = before
        ? await ask(place.table, { select: 'id', ...at(place), updated_at: `eq.${before.updated_at}` }, { method: 'PATCH', body: row, prefer: 'return=representation' })
        : await ask(
            place.table,
            { select: 'id', on_conflict: 'user_id,collection,id' },
            { method: 'POST', body: { user_id: userId, collection: place.collection, id: place.id, ...row }, prefer: 'resolution=ignore-duplicates,return=representation' },
          )
      return written.length > 0
    },
    async nextOrder(day) {
      const rows = await ask<{ order: number | null; parentId: string | null }>('task_records', {
        select: 'order:data->order,parentId:data->>parentId',
        user_id: `eq.${userId}`,
        collection: 'eq.entries',
        deleted: 'is.false',
        'data->>log': 'eq.daily',
        'data->>date': `eq.${day}`,
      })
      return rows.reduce((next, { order, parentId }) => (parentId ? next : Math.max(next, (order ?? 0) + 1)), 0)
    },
  }
}
