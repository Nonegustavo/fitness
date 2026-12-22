// The function's reads and writes on the records table. The watch can't sign in, so the function
// acts with the project's secret key, always for the one user in its secrets (RELOGIO_USUARIO), and
// filters by that user itself: the secret key skips the database's row level security.
import type { Backend } from './relogio.ts'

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

/** Records of the day-filed collections carry the day in `date`. */
const DATED = new Set(['workoutSessions', 'workoutPlans'])
const PAGE = 1000

export function recordsBackend(url: string, key: string, userId: string, fetcher: typeof fetch = fetch): Backend {
  const base = `${url.replace(/\/+$/, '')}/rest/v1/records`
  // A legacy key is a JWT and goes as the bearer too; a new secret key goes as the apikey alone.
  const headers: Record<string, string> = { apikey: key, ...(key.split('.').length === 3 && { Authorization: `Bearer ${key}` }) }
  return {
    async list(collection, fromDay) {
      const rows: Record<string, unknown>[] = []
      for (let offset = 0; ; offset += PAGE) {
        const params = new URLSearchParams({
          select: 'id,data',
          user_id: `eq.${userId}`,
          collection: `eq.${collection}`,
          deleted: 'is.false',
          order: 'id.asc',
          offset: String(offset),
          limit: String(PAGE),
        })
        if (fromDay !== undefined && DATED.has(collection)) params.append('data->>date', `gte.${fromDay}`)
        const response = await fetcher(`${base}?${params}`, { headers })
        if (!response.ok) throw new Error(`The database answered ${response.status}`)
        const page = (await response.json()) as { id: string; data: Record<string, unknown> }[]
        for (const row of page) rows.push({ ...row.data, id: row.id })
        if (page.length < PAGE) return rows
      }
    },
    async put(collection, id, data, updatedAt) {
      const response = await fetcher(`${base}?on_conflict=user_id,collection,id`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ user_id: userId, collection, id, data, updated_at: updatedAt, deleted: false }),
      })
      if (!response.ok) throw new Error(`The database answered ${response.status}: ${await response.text()}`)
    },
  }
}
