// The two tables in memory, behind the few calls of PostgREST the function makes: for the tests.
import type { Place, Row } from './marks.ts'

type Kept = Row & Omit<Place, 'table'>
type Condition = [column: string, condition: string]

/** `data->x` as it is (`data->x->y`, inside it), `data->>x` as text, or a column. */
function valueOf(row: Kept, column: string): unknown {
  if (!column.startsWith('data->')) return row[column as keyof Kept]
  let value: unknown = row.data
  for (const [, field] of column.matchAll(/->>?(\w+)/g)) value = (value as Record<string, unknown> | null)?.[field] ?? null
  return column.includes('->>') && value !== null ? String(value) : value
}

function meets(row: Kept, [column, condition]: Condition): boolean {
  const value = valueOf(row, column)
  const [, name, wanted] = /^(eq|gte|lte|like|is|not\.is)\.(.*)$/.exec(condition) ?? []
  if (name === 'eq') return String(value) === wanted
  if (name === 'gte') return String(value) >= wanted
  if (name === 'lte') return String(value) <= wanted
  if (name === 'like') return new RegExp(`^${wanted.replaceAll('*', '.*')}$`).test(String(value))
  if (name === 'is') return String(value) === wanted
  if (name === 'not.is') return String(value) !== wanted
  throw new Error(`A condition these tables don't know: ${column}=${condition}`)
}

export function database(userId: string) {
  const tables: Record<string, Kept[]> = { records: [], task_records: [] }
  /** Every call, as "GET records/habits". */
  const calls: string[] = []
  const base = {
    calls,
    /** What it answers instead of what it should, to see what happens then. */
    broken: undefined as number | undefined,
    /** Runs right before a write: another device writing. */
    meanwhile: undefined as (() => void) | undefined,
    put({ table, collection, id }: Place, data: Row['data'], updated_at = 1, deleted = false): void {
      tables[table] = [...tables[table].filter((row) => row.collection !== collection || row.id !== id), { collection, id, data, updated_at, deleted }]
    },
    get: ({ table, collection, id }: Place): Row | undefined => {
      const row = tables[table].find((each) => each.collection === collection && each.id === id)
      return row && { data: row.data, updated_at: row.updated_at, deleted: row.deleted }
    },
    fetcher: (async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = new URL(String(input))
      const table = url.pathname.split('/').pop() ?? ''
      const method = init.method ?? 'GET'
      const { select = '', on_conflict, order: _order, ...rest } = Object.fromEntries(url.searchParams)
      const body = init.body ? (JSON.parse(String(init.body)) as Kept & { user_id?: string }) : undefined
      calls.push(`${method} ${table}/${body?.collection ?? rest.collection?.replace('eq.', '')}`)
      if (base.broken) return Response.json({ message: 'broken' }, { status: base.broken })
      if ((body?.user_id ?? rest.user_id?.replace('eq.', '')) !== userId) throw new Error('A call without the user')
      const show = (row: Kept) => Object.fromEntries(select.split(',').map((column) => column.split(':')).map(([name, from = name]) => [name, valueOf(row, from)]))
      if (method !== 'GET') base.meanwhile?.()
      if (method === 'POST' && body) {
        if (on_conflict !== 'user_id,collection,id') throw new Error('A POST that would fail on a record already there')
        const { user_id: _user, ...row } = body
        if (base.get({ table: table as Place['table'], ...row })) return Response.json([])
        tables[table].push(row)
        return Response.json([show(row)], { status: 201 })
      }
      const conditions = [...url.searchParams].filter(([name]) => !['select', 'order', 'user_id'].includes(name))
      const found = tables[table].filter((row) => conditions.every((each) => meets(row, each)))
      if (method === 'PATCH') for (const row of found) Object.assign(row, body)
      return Response.json(found.map(show))
    }) as typeof fetch,
  }
  return base
}
