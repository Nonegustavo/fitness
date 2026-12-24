import { describe, expect, it, vi } from 'vitest'
import { RefusedWrite } from './mcp.ts'
import { publishableKey, supabaseBackend } from './supabase.ts'

const reply = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status })

function api(...responses: Response[]) {
  const fetcher = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => responses.shift() ?? reply(500))
  return { fetcher, backend: supabaseBackend('https://ref.supabase.co/', 'sb_publishable_x', fetcher as typeof fetch) }
}

describe('supabaseBackend', () => {
  it('asks Supabase Auth who the token belongs to, with the publishable key', async () => {
    const { fetcher, backend } = api(reply(200, { id: 'user-a', email: 'a@b.c' }))
    expect(await backend.user('tok')).toEqual({ id: 'user-a' })
    const [url, init] = fetcher.mock.calls[0]
    expect(url).toBe('https://ref.supabase.co/auth/v1/user')
    expect(init?.headers).toEqual({ apikey: 'sb_publishable_x', Authorization: 'Bearer tok' })
  })

  it('takes a refused token for no user, and a broken Auth for an error', async () => {
    expect(await api(reply(401)).backend.user('tok')).toBeUndefined()
    expect(await api(reply(403, { code: 'session_not_found' })).backend.user('tok')).toBeUndefined()
    await expect(api(reply(502)).backend.user('tok')).rejects.toThrow('502')
  })

  it('reads the newest summary up to the day, as the user', async () => {
    const { fetcher, backend } = api(reply(200, [{ id: '2026-12-07', data: { text: 'Resumo', builtAt: 1765150000000 } }]))
    expect(await backend.summary('tok', '2026-12-08')).toEqual({ day: '2026-12-07', text: 'Resumo', builtAt: 1765150000000 })
    const url = new URL(String(fetcher.mock.calls[0][0]))
    expect(url.origin + url.pathname).toBe('https://ref.supabase.co/rest/v1/records')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      select: 'id,data',
      collection: 'eq.daySummaries',
      deleted: 'is.false',
      id: 'lte.2026-12-08',
      order: 'id.desc',
      limit: '1',
    })
    expect(fetcher.mock.calls[0][1]?.headers).toEqual({ apikey: 'sb_publishable_x', Authorization: 'Bearer tok' })
  })

  it('finds no summary in an empty answer or a row without text, and fails on an error', async () => {
    expect(await api(reply(200, [])).backend.summary('tok', '2026-12-08')).toBeUndefined()
    expect(await api(reply(200, [{ id: '2026-12-08', data: {} }])).backend.summary('tok', '2026-12-08')).toBeUndefined()
    await expect(api(reply(401)).backend.summary('tok', '2026-12-08')).rejects.toThrow('401')
  })

  const counted = (status: number, body: unknown, range: string) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Range': range } })
  const params = (fetcher: ReturnType<typeof api>['fetcher'], call = 0) => [...new URL(String(fetcher.mock.calls[call][0])).searchParams]

  it('reads records by the day in their date field, ordered, a chunk at a time, counting them when asked', async () => {
    const rows = [{ id: 'f1', data: { date: '2026-12-02', name: 'Arroz' } }]
    const { fetcher, backend } = api(counted(206, rows, '0-0/412'))
    const query = { collection: 'foodLogs', day: 'date' as const, from: '2026-12-01', to: '2026-12-07', offset: 100, limit: 100, count: true }
    expect(await backend.records('tok', query)).toEqual({ rows, total: 412 })
    expect(params(fetcher)).toEqual([
      ['select', 'id,data,updated_at'],
      ['collection', 'eq.foodLogs'],
      ['deleted', 'is.false'],
      ['data->>date', 'gte.2026-12-01'],
      ['data->>date', 'lte.2026-12-07'],
      ['order', 'data->>date.asc,id.asc'],
      ['offset', '100'],
      ['limit', '100'],
    ])
    expect(fetcher.mock.calls[0][1]?.headers).toEqual({ apikey: 'sb_publishable_x', Authorization: 'Bearer tok', Prefer: 'count=exact' })
  })

  it('reads records by the day in their id, or one by its id, without counting unless asked', async () => {
    const { fetcher, backend } = api(counted(200, [{ id: '2026-12-07', data: { restingHr: 52 } }], '0-0/*'), reply(200, []))
    const daily = await backend.records('tok', { collection: 'dailyHealth', day: 'id', from: '2026-11-25', offset: 0, limit: 100, count: false })
    expect(daily).toEqual({ rows: [{ id: '2026-12-07', data: { restingHr: 52 } }] })
    expect(params(fetcher)).toContainEqual(['id', 'gte.2026-11-25'])
    expect(params(fetcher)).toContainEqual(['order', 'id.asc'])
    expect(fetcher.mock.calls[0][1]?.headers).toEqual({ apikey: 'sb_publishable_x', Authorization: 'Bearer tok' })
    await backend.records('tok', { collection: 'activityStreams', day: 'id', id: 'run-1', offset: 0, limit: 100, count: false })
    expect(params(fetcher, 1)).toContainEqual(['id', 'eq.run-1'])
  })

  it('takes an offset past the end for nothing there, keeps every row the database sends, and fails on an error', async () => {
    const query = { collection: 'weights', day: 'date' as const, offset: 500, limit: 100, count: true }
    expect(await api(counted(416, { code: 'PGRST103' }, '*/412')).backend.records('tok', query)).toEqual({ rows: [], total: 412 })
    // A row whose data isn't an object still counts, so the next offset lands right.
    expect((await api(reply(200, [{ id: 'w1', data: null }])).backend.records('tok', query)).rows).toEqual([{ id: 'w1', data: {} }])
    await expect(api(reply(500)).backend.records('tok', query)).rejects.toThrow('The database answered 500')
  })

  it('finds out whether the token reads more than the summaries', async () => {
    const { fetcher, backend } = api(reply(200, [{ id: 'w1' }]), reply(200, []))
    expect(await backend.readsRecords('tok')).toBe(true)
    expect(params(fetcher)).toEqual([
      ['select', 'id'],
      ['collection', 'neq.daySummaries'],
      ['limit', '1'],
    ])
    expect(await backend.readsRecords('tok')).toBe(false)
    await expect(api(reply(401)).backend.readsRecords('tok')).rejects.toThrow('401')
  })

  const WATER = { collection: 'waterLogs' as const, id: 'water-1', data: { date: '2026-12-08', time: 1765238400000, ml: 500 } }

  it('adds records as the app’s push stores them, in one plain insert that reads nothing back', async () => {
    const { fetcher, backend } = api(reply(201))
    expect(await backend.add('tok', [WATER], 1765238401000)).toBe(true)
    const [url, init] = fetcher.mock.calls[0]
    // No on_conflict and no Prefer: resolution, which would need the right to read the rows.
    expect(url).toBe('https://ref.supabase.co/rest/v1/records')
    expect(init?.method).toBe('POST')
    expect(init?.headers).toEqual({
      apikey: 'sb_publishable_x',
      Authorization: 'Bearer tok',
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    })
    expect(JSON.parse(String(init?.body))).toEqual([
      { collection: 'waterLogs', id: 'water-1', data: WATER.data, updated_at: 1765238401000, deleted: false },
    ])
  })

  it('takes a duplicate id for records there already, a policy for a refused write, and anything else for an error', async () => {
    expect(await api(reply(409, { code: '23505', message: 'duplicate key value violates unique constraint "records_pkey"' })).backend.add('tok', [WATER], 1)).toBe(false)
    const refused = api(reply(403, { code: '42501', message: 'new row violates row-level security policy for table "records"' })).backend.add('tok', [WATER], 1)
    await expect(refused).rejects.toBeInstanceOf(RefusedWrite)
    await expect(api(reply(400, { code: '22P02', message: 'invalid input syntax' })).backend.add('tok', [WATER], 1)).rejects.toThrow(
      'The database answered 400: invalid input syntax',
    )
    await expect(api(new Response('Bad gateway', { status: 502 })).backend.add('tok', [WATER], 1)).rejects.toThrow(/^The database answered 502$/)
  })

  const ANALYSIS = { collection: 'claudeAnalyses' as const, id: '2026-12-08', data: { text: 'Dia bom.', createdAt: 1765238400000 } }

  it('saves a record through the app’s own push, as the user, not deleted', async () => {
    const { fetcher, backend } = api(reply(204))
    await backend.save('tok', ANALYSIS, 1765238401000)
    const [url, init] = fetcher.mock.calls[0]
    expect(url).toBe('https://ref.supabase.co/rest/v1/rpc/push_records')
    expect(init?.method).toBe('POST')
    expect(init?.headers).toEqual({ apikey: 'sb_publishable_x', Authorization: 'Bearer tok', 'Content-Type': 'application/json' })
    expect(JSON.parse(String(init?.body))).toEqual({
      items: [{ collection: 'claudeAnalyses', id: '2026-12-08', data: ANALYSIS.data, updated_at: 1765238401000, deleted: false }],
    })
  })

  it('takes a policy for a refused save, and anything else for an error', async () => {
    const refused = api(reply(403, { code: '42501', message: 'new row violates row-level security policy for table "records"' })).backend.save('tok', ANALYSIS, 1)
    await expect(refused).rejects.toBeInstanceOf(RefusedWrite)
    await expect(api(reply(400, { code: '22P02', message: 'invalid input syntax' })).backend.save('tok', ANALYSIS, 1)).rejects.toThrow(
      'The database answered 400: invalid input syntax',
    )
  })

  it('changes a record that is there, not deleted and older, and says whether one changed', async () => {
    const { fetcher, backend } = api(reply(200, [{ id: 'p1' }]), reply(200, []))
    const plan = { collection: 'workoutPlans' as const, id: 'p1', data: { date: '2026-12-15', time: '18:00' } }
    expect(await backend.update('tok', plan, 1765238401000)).toBe(true)
    const [url, init] = fetcher.mock.calls[0]
    expect(Object.fromEntries(new URL(String(url)).searchParams)).toEqual({
      collection: 'eq.workoutPlans',
      id: 'eq.p1',
      deleted: 'is.false',
      updated_at: 'lt.1765238401000',
      select: 'id',
    })
    expect(init?.method).toBe('PATCH')
    expect(init?.headers).toMatchObject({ Prefer: 'return=representation' })
    expect(JSON.parse(String(init?.body))).toEqual({ data: plan.data, updated_at: 1765238401000 })
    expect(await backend.update('tok', plan, 1765238401000)).toBe(false)
  })

  it('changes a record only at the version it was read, stamped right after it, or marks it deleted', async () => {
    const { fetcher, backend } = api(reply(200, [{ id: 'p1' }]), reply(200, []))
    const plan = { collection: 'workoutPlans' as const, id: 'p1', data: { date: '2026-12-15' } }
    expect(await backend.change('tok', plan, 1765238401000)).toBe(true)
    const [url, init] = fetcher.mock.calls[0]
    expect(Object.fromEntries(new URL(String(url)).searchParams)).toEqual({
      collection: 'eq.workoutPlans',
      id: 'eq.p1',
      deleted: 'is.false',
      updated_at: 'eq.1765238401000',
      select: 'id',
    })
    expect(init?.method).toBe('PATCH')
    expect(JSON.parse(String(init?.body))).toEqual({ data: plan.data, updated_at: 1765238401001, deleted: false })
    expect(await backend.change('tok', plan, 1765238401000, true)).toBe(false)
    expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body)).deleted).toBe(true)
    await expect(api(reply(403, { code: '42501', message: 'row-level security' })).backend.change('tok', plan, 1)).rejects.toBeInstanceOf(RefusedWrite)
  })

  it('takes a policy for a refused change, and anything else for an error', async () => {
    const day = { collection: 'taskAgenda' as const, id: '2026-12-15', data: {} }
    await expect(api(reply(403, { code: '42501', message: 'row-level security' })).backend.update('tok', day, 1)).rejects.toBeInstanceOf(RefusedWrite)
    await expect(api(reply(502)).backend.update('tok', day, 1)).rejects.toThrow('502')
  })

  it('reads when each record last changed', async () => {
    const { backend } = api(reply(200, [{ id: 'p1', data: { date: '2026-12-15' }, updated_at: '1765238401000' }]))
    const query = { collection: 'workoutPlans', day: 'id' as const, id: 'p1', offset: 0, limit: 1, count: false }
    expect(await backend.records('tok', query)).toEqual({ rows: [{ id: 'p1', data: { date: '2026-12-15' }, updatedAt: 1765238401000 }] })
  })
})

describe('publishableKey', () => {
  const env = (values: Record<string, string>) => (name: string) => values[name]

  it('takes the default publishable key, or the only one there is', () => {
    expect(publishableKey(env({ SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_a","web":"sb_publishable_b"}' }))).toBe('sb_publishable_a')
    expect(publishableKey(env({ SUPABASE_PUBLISHABLE_KEYS: '{"web":"sb_publishable_b"}' }))).toBe('sb_publishable_b')
  })

  it('falls back to the legacy anon key', () => {
    expect(publishableKey(env({ SUPABASE_PUBLISHABLE_KEYS: 'not json', SUPABASE_ANON_KEY: 'eyJ.anon' }))).toBe('eyJ.anon')
    expect(publishableKey(env({}))).toBeUndefined()
  })
})