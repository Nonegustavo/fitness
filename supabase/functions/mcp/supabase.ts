// The connector's calls to the project's API, always with the signed-in user's own token: the database's
// row level security keeps every read and write to that user's rows. With the migrations
// 20261208000000_oauth_clients.sql, 20261209000000_oauth_read_and_log.sql and
// 20261213000000_oauth_save_analysis.sql and 20261214000000_oauth_schedule_workouts.sql, a token given to
// Claude reads the user's records, only adds food and water logs, only saves (adds or replaces) the day's
// analyses and the Garmin workouts' times, and only changes the planned workouts and the published agenda.
// With 20261224000000_oauth_edit_workouts.sql it also adds and changes gym templates, and adds and takes
// off planned gym workouts. With 20261229000000_oauth_comment_workouts.sql it also changes the comment, the
// effort and the discomfort of a workout, and nothing else in it.
import {
  RefusedWrite,
  type Backend,
  type NewRecord,
  type RecordQuery,
  type SavedRecord,
  type StoredRecord,
  type StoredSummary,
} from './mcp.ts'

/** The collection the app saves the summaries in (the Dexie table `daySummaries`). */
export const SUMMARY_COLLECTION = 'daySummaries'

/**
 * The project's publishable key, which the platform gives every function (SUPABASE_PUBLISHABLE_KEYS, a
 * JSON object by key name), or the legacy anon key. Public on purpose: the login protects the data.
 */
export function publishableKey(env: (name: string) => string | undefined): string | undefined {
  try {
    const keys = JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') ?? '{}') as Record<string, unknown>
    const key = keys.default ?? Object.values(keys)[0]
    if (typeof key === 'string' && key) return key
  } catch {
    // Falls back to the legacy key.
  }
  return env('SUPABASE_ANON_KEY') || undefined
}

export function supabaseBackend(url: string, apikey: string, fetcher: typeof fetch = fetch): Backend {
  const base = url.replace(/\/+$/, '')
  const headers = (token: string) => ({ apikey, Authorization: `Bearer ${token}` })
  return {
    async user(token) {
      const response = await fetcher(`${base}/auth/v1/user`, { headers: headers(token) })
      // 401 for a token that isn't one, 403 for an expired or revoked one: Claude then refreshes it.
      if (response.status === 401 || response.status === 403) return undefined
      if (!response.ok) throw new Error(`Supabase Auth answered ${response.status}`)
      const user = (await response.json()) as { id?: unknown }
      return typeof user.id === 'string' ? { id: user.id } : undefined
    },
    async summary(token, day): Promise<StoredSummary | undefined> {
      const query = new URLSearchParams({
        select: 'id,data',
        collection: `eq.${SUMMARY_COLLECTION}`,
        deleted: 'is.false',
        id: `lte.${day}`,
        order: 'id.desc',
        limit: '1',
      })
      const response = await fetcher(`${base}/rest/v1/records?${query}`, { headers: headers(token) })
      if (!response.ok) throw new Error(`The database answered ${response.status}`)
      const [row] = (await response.json()) as { id?: unknown; data?: { text?: unknown; builtAt?: unknown } }[]
      if (!row || typeof row.id !== 'string' || typeof row.data?.text !== 'string') return undefined
      return { day: row.id, text: row.data.text, ...(typeof row.data.builtAt === 'number' && { builtAt: row.data.builtAt }) }
    },
    async records(token: string, query: RecordQuery): Promise<{ rows: StoredRecord[]; total?: number }> {
      const params = new URLSearchParams({ select: 'id,data,updated_at', collection: `eq.${query.collection}`, deleted: 'is.false' })
      if (query.id !== undefined) params.append('id', `eq.${query.id}`)
      // The day is the `date` field of the row, or the record's id (one record a day).
      const day = query.day === 'date' ? 'data->>date' : 'id'
      if (query.from !== undefined) params.append(day, `gte.${query.from}`)
      if (query.to !== undefined) params.append(day, `lte.${query.to}`)
      params.set('order', query.day === 'date' ? 'data->>date.asc,id.asc' : 'id.asc')
      params.set('offset', String(query.offset))
      params.set('limit', String(query.limit))
      const response = await fetcher(`${base}/rest/v1/records?${params}`, {
        headers: { ...headers(token), ...(query.count && { Prefer: 'count=exact' }) },
      })
      // "0-99/412" (or "*/412"): the total after the slash, when counted.
      const counted = /\/(\d+)$/.exec(response.headers.get('Content-Range') ?? '')?.[1]
      const total = counted !== undefined ? { total: Number(counted) } : {}
      // Counting, PostgREST answers an offset past the last record with 416: nothing there.
      if (response.status === 416) return { rows: [], ...total }
      if (!response.ok) throw new Error(`The database answered ${response.status}`)
      const rows = (await response.json()) as { id?: unknown; data?: unknown; updated_at?: unknown }[]
      // Every row, so the offsets keep counting right; `data` is always the app's object.
      const rowOf = ({ id, data, updated_at }: { id?: unknown; data?: unknown; updated_at?: unknown }): StoredRecord => ({
        id: String(id),
        data: data !== null && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {},
        ...(updated_at !== undefined && updated_at !== null && Number.isFinite(Number(updated_at)) && { updatedAt: Number(updated_at) }),
      })
      return { rows: rows.map(rowOf), ...total }
    },
    async readsRecords(token: string): Promise<boolean> {
      const query = new URLSearchParams({ select: 'id', collection: `neq.${SUMMARY_COLLECTION}`, limit: '1' })
      const response = await fetcher(`${base}/rest/v1/records?${query}`, { headers: headers(token) })
      if (!response.ok) throw new Error(`The database answered ${response.status}`)
      return ((await response.json()) as unknown[]).length > 0
    },
    async add(token: string, records: NewRecord[], updatedAt: number): Promise<boolean> {
      // As the app's push would store them (src/sync/engine.ts), and the user_id is the token's own
      // (the column's default). One statement, so all go in or none, and nothing read back. A plain
      // insert: the same call sent twice finds its ids there (23505), and nothing that exists changes.
      const rows = records.map(({ collection, id, data }) => ({ collection, id, data, updated_at: updatedAt, deleted: false }))
      const response = await fetcher(`${base}/rest/v1/records`, {
        method: 'POST',
        headers: { ...headers(token), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify(rows),
      })
      if (response.ok) return true
      const problem = (await response.json().catch(() => null)) as { code?: unknown; message?: unknown } | null
      // 23505: a record with the same id is there already, as the same call sent twice leaves it.
      if (problem?.code === '23505') return false
      // 42501: a row the policies don't let in.
      if (problem?.code === '42501') throw new RefusedWrite(String(problem.message ?? 'row-level security'))
      throw new Error(`The database answered ${response.status}${typeof problem?.message === 'string' ? `: ${problem.message}` : ''}`)
    },
    async save(token: string, record: SavedRecord, updatedAt: number): Promise<void> {
      // The app's own push (push_records, src/sync/engine.ts): the newest timestamp wins, and the row is
      // the token's user's. It runs as the caller, so the policies decide what it may write.
      const items = [{ collection: record.collection, id: record.id, data: record.data, updated_at: updatedAt, deleted: false }]
      const response = await fetcher(`${base}/rest/v1/rpc/push_records`, {
        method: 'POST',
        headers: { ...headers(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      })
      if (response.ok) return
      const problem = (await response.json().catch(() => null)) as { code?: unknown; message?: unknown } | null
      if (problem?.code === '42501') throw new RefusedWrite(String(problem.message ?? 'row-level security'))
      throw new Error(`The database answered ${response.status}${typeof problem?.message === 'string' ? `: ${problem.message}` : ''}`)
    },
    async update(token: string, record: SavedRecord, updatedAt: number): Promise<boolean> {
      // Only a row that is there, not deleted and older than this change (the newest wins, as in
      // push_records). The rows changed come back, so none means nothing changed.
      const query = new URLSearchParams({
        collection: `eq.${record.collection}`,
        id: `eq.${record.id}`,
        deleted: 'is.false',
        updated_at: `lt.${updatedAt}`,
        select: 'id',
      })
      const response = await fetcher(`${base}/rest/v1/records?${query}`, {
        method: 'PATCH',
        headers: { ...headers(token), 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({ data: record.data, updated_at: updatedAt }),
      })
      if (response.ok) return ((await response.json()) as unknown[]).length > 0
      const problem = (await response.json().catch(() => null)) as { code?: unknown; message?: unknown } | null
      if (problem?.code === '42501') throw new RefusedWrite(String(problem.message ?? 'row-level security'))
      throw new Error(`The database answered ${response.status}${typeof problem?.message === 'string' ? `: ${problem.message}` : ''}`)
    },
    async change(token: string, record: SavedRecord, was: number, deleted = false): Promise<boolean> {
      // Only the version that was read, and stamped right after it: the server can't see an edit still
      // waiting on a device, and any made since that version is newer than this stamp, so it wins.
      const query = new URLSearchParams({
        collection: `eq.${record.collection}`,
        id: `eq.${record.id}`,
        deleted: 'is.false',
        updated_at: `eq.${was}`,
        select: 'id',
      })
      const response = await fetcher(`${base}/rest/v1/records?${query}`, {
        method: 'PATCH',
        headers: { ...headers(token), 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({ data: record.data, updated_at: was + 1, deleted }),
      })
      if (response.ok) return ((await response.json()) as unknown[]).length > 0
      const problem = (await response.json().catch(() => null)) as { code?: unknown; message?: unknown } | null
      if (problem?.code === '42501') throw new RefusedWrite(String(problem.message ?? 'row-level security'))
      throw new Error(`The database answered ${response.status}${typeof problem?.message === 'string' ? `: ${problem.message}` : ''}`)
    },
  }
}
