// The connector's calls to the project's API, always with the signed-in user's own token: the database's
// row level security keeps every read to that user's rows (and, with the migration
// 20261208000000_oauth_clients.sql, a token given to Claude only reads the day's summaries).
import type { Backend, StoredSummary } from './mcp.ts'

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
  }
}
