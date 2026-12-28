// The function's reads, on NoneFit's table (records) and NoneTask's (task_records). The panel can't sign in,
// so the function acts with the project's secret key, always for the one user in its secrets
// (PHONEBOX_USUARIO), and filters by that user itself: the secret key skips the row level security. Only GET
// goes out from here, so nothing the function does can change a record.
import { shiftDay } from '../mcp/dates.ts'
import { weekStart, type Habit, type HabitLog } from './habits.ts'
import { AHEAD_DAYS, type DayData, type Reader, type Workout } from './phonebox.ts'
import type { Bullet, HolidaySettings } from './tasks.ts'

/**
 * The project's secret key, which the platform gives every function (SUPABASE_SECRET_KEYS, a JSON
 * object by key name), or the legacy service role key.
 */
export function secretKey(env: (name: string) => string | undefined): string | undefined {
  try {
    const keys = JSON.parse(env('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, unknown>
    const key = keys.default ?? Object.values(keys)[0]
    if (typeof key === 'string' && key) return key
  } catch {
    // Falls back to the legacy key.
  }
  return env('SUPABASE_SERVICE_ROLE_KEY') || undefined
}

/** Where the tables answer, and with what. A legacy key is a JWT and goes as the bearer too; a new secret key goes as the apikey alone. */
export const tables = (url: string, key: string): { base: string; headers: Record<string, string> } => ({
  base: `${url.replace(/\/+$/, '')}/rest/v1`,
  headers: { apikey: key, ...(key.split('.').length === 3 && { Authorization: `Bearer ${key}` }) },
})

type Filter = [column: string, condition: string]

export const LIVE: Filter = ['deleted', 'is.false']
/** Both apps keep their settings in one row, with this id. */
export const SETTINGS: Filter = ['id', 'eq.settings']

/** What reads the user's rows of a collection. */
export function rowReader(url: string, key: string, userId: string, fetcher: typeof fetch = fetch) {
  const { base, headers } = tables(url, key)
  return async <T>(table: 'records' | 'task_records', collection: string, select: string, ...filters: Filter[]): Promise<T[]> => {
    const params = new URLSearchParams([
      ['select', select],
      ['user_id', `eq.${userId}`],
      ['collection', `eq.${collection}`],
      ...filters,
      ['order', 'id.asc'],
    ])
    const response = await fetcher(`${base}/${table}?${params}`, { headers })
    if (!response.ok) throw new Error(`${table}/${collection}: the database answered ${response.status}`)
    return (await response.json()) as T[]
  }
}

export function dayReader(url: string, key: string, userId: string, fetcher: typeof fetch = fetch): Reader {
  const rows = rowReader(url, key, userId, fetcher)

  /** A row of NoneTask's bullets, with the columns the page's order and the series go by. */
  type BulletRow = { id: string; data: Omit<Bullet, 'id'>; updated_at: number; deleted: boolean }
  const BULLET = 'id,data,updated_at,deleted'
  const bullet = (row: BulletRow): Bullet => ({ ...row.data, id: row.id, updatedAt: row.updated_at, deleted: row.deleted })

  return async (day): Promise<DayData> => {
    const [agenda, water, settings, habits, habitLogs, page, copies, repeating, taskSettings] = await Promise.all([
      rows<{ id: string; items: Workout[] }>('records', 'taskAgenda', 'id,items:data->items', LIVE, ['id', `gte.${day}`], ['id', `lte.${shiftDay(day, AHEAD_DAYS)}`]),
      rows<{ ml: number }>('records', 'waterLogs', 'ml:data->ml', LIVE, ['data->>date', `eq.${day}`]),
      rows<{ waterGoalMl?: number | null }>('records', 'settings', 'waterGoalMl:data->waterGoalMl', SETTINGS),
      rows<{ id: string; data: Omit<Habit, 'id'> }>('records', 'habits', 'id,data', LIVE),
      rows<HabitLog>('records', 'habitLogs', 'habitId:data->>habitId,date:data->>date,value:data->value,skipped:data->skipped', LIVE, ['data->>date', `gte.${weekStart(day)}`]),
      rows<BulletRow>('task_records', 'entries', BULLET, LIVE, ['data->>log', 'eq.daily'], ['data->>date', `eq.${day}`]),
      // Deleted ones too, and the ones moved to another day: a copy written once isn't written again.
      rows<{ id: string }>('task_records', 'entries', 'id', ['id', `like.*~${day}`]),
      rows<BulletRow>('task_records', 'entries', BULLET, ['data->repeat', 'not.is.null']),
      rows<{ holidays?: Partial<HolidaySettings> | null; signifiers?: { symbol: string }[] | null }>('task_records', 'settings', 'holidays:data->holidays,signifiers:data->signifiers', SETTINGS),
    ])
    return {
      agenda,
      water,
      waterGoalMl: settings[0]?.waterGoalMl ?? undefined,
      habits: habits.map((row) => ({ ...row.data, id: row.id })),
      habitLogs,
      page: page.map(bullet),
      copies: copies.map((row) => row.id),
      repeating: repeating.map(bullet),
      holidays: taskSettings[0]?.holidays ?? undefined,
      signifiers: taskSettings[0]?.signifiers ?? undefined,
    }
  }
}
