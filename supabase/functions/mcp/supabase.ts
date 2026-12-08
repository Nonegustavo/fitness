// The connector's calls to the project's API, always with the signed-in user's own token: the database's
// row level security keeps every read and write to that user's rows. With the migrations
// 20261208000000_oauth_clients.sql and 20261209000000_oauth_food_water.sql, a token given to Claude
// only reads the day's summaries and only adds food and water logs.
import { RefusedWrite, type Backend, type NewRecord, type StoredSummary } from './mcp.ts'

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
    async add(token: string, records: NewRecord[], updatedAt: number): Promise<boolean> {
      // As the app's push would store them (src/sync/engine.ts), and the user_id is the token's own
      // (the column's default). One statement, so all go in or none. Nothing is read back: Claude's
      // token can't read these collections. For the same reason a plain insert, not an upsert or
      // "ignore duplicates": ON CONFLICT with a target needs the right to read the rows.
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
  }
}
