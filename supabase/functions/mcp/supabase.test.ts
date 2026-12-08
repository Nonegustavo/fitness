import { describe, expect, it, vi } from 'vitest'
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
