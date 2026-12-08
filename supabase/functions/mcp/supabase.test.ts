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
