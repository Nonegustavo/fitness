// The function's writes, one record at a time, on NoneFit's table (records) and NoneTask's (task_records).
// As in ../phonebox/supabase.ts, it acts with the project's secret key, which skips the row level security:
// every call names the one user in its secrets. The tables number each write by themselves (rev), and that
// is how the devices learn of it.
import { tables } from '../phonebox/supabase.ts'
import type { Place, Row, Store } from './marks.ts'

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
