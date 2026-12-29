import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'

// Minimal stand-ins for what Supabase provides: the API roles, auth.users, auth.uid() and auth.jwt()
// (as Supabase defines it), and the storage tables the photo bucket's policy lives on.
const SUPABASE_STUBS = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable
    as $$ select coalesce(nullif(current_setting('request.jwt.claim', true), ''), nullif(current_setting('request.jwt.claims', true), ''))::jsonb $$;
  grant usage on schema auth, public to anon, authenticated;

  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (bucket_id text, name text, primary key (bucket_id, name));
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable
    as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema storage to authenticated;
  grant select, insert, update, delete on storage.objects to authenticated;
`

const USER_A = '00000000-0000-0000-0000-00000000000a'
const USER_B = '00000000-0000-0000-0000-00000000000b'
const migrationsDir = fileURLToPath(new URL('./migrations/', import.meta.url))

let pg: PGlite

async function applyMigrations() {
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    await pg.exec(readFileSync(migrationsDir + file, 'utf8'))
  }
}

/** Runs `sql` as `user`: signed in to the app, or through another app (OAuth) with its `client`. */
async function asUser<T>(user: string, sql: string, params: unknown[] = [], client?: string): Promise<T[]> {
  const claims = { sub: user, role: 'authenticated', ...(client && { client_id: client }) }
  await pg.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)`, [
    user,
    JSON.stringify(claims),
  ])
  await pg.exec('set role authenticated')
  try {
    return (await pg.query<T>(sql, params)).rows
  } finally {
    await pg.exec('reset role')
  }
}

const push = (user: string, items: object[]) =>
  asUser(user, 'select public.push_records($1::jsonb)', [JSON.stringify(items)])

interface Row {
  id: string
  data: { kg: number }
  updated_at: number | string
  deleted: boolean
  rev: number | string
}

const records = (user: string) =>
  asUser<Row>(user, 'select id, data, updated_at, deleted, rev from public.records order by rev')

const weight = (kg: number, updatedAt: number, deleted = false) => ({
  collection: 'weights',
  id: 'w1',
  data: { kg },
  updated_at: updatedAt,
  deleted,
})

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(SUPABASE_STUBS)
  await pg.exec(`insert into auth.users values ('${USER_A}'), ('${USER_B}')`)
  await applyMigrations()
})

describe('records migration', () => {
  it('stores pushed records for the logged-in user', async () => {
    await push(USER_A, [weight(80, 1000)])
    expect(await records(USER_A)).toEqual([expect.objectContaining({ id: 'w1', data: { kg: 80 } })])
  })

  it('ignores a push older than the stored version', async () => {
    const [before] = await records(USER_A)
    await push(USER_A, [weight(79, 500)])
    const [after] = await records(USER_A)
    expect(after.data.kg).toBe(80)
    expect(Number(after.rev)).toBe(Number(before.rev))
  })

  it('applies a newer push and gives it a higher rev', async () => {
    const [before] = await records(USER_A)
    await push(USER_A, [weight(81, 2000, true)])
    const [after] = await records(USER_A)
    expect(after).toMatchObject({ data: { kg: 81 }, deleted: true })
    expect(Number(after.updated_at)).toBe(2000)
    expect(Number(after.rev)).toBeGreaterThan(Number(before.rev))
  })

  it('keeps each user’s records private', async () => {
    await push(USER_B, [weight(60, 1000)])
    expect(await records(USER_B)).toEqual([expect.objectContaining({ data: { kg: 60 } })])
    expect((await records(USER_A))[0].data.kg).toBe(81)
  })

  it('rejects pushes without a logged-in user', async () => {
    await pg.exec('set role anon')
    try {
      await expect(pg.query('select public.push_records($1::jsonb)', ['[]'])).rejects.toThrow()
    } finally {
      await pg.exec('reset role')
    }
  })

  it('can be applied again without errors', async () => {
    await expect(applyMigrations()).resolves.toBeUndefined()
  })
})

describe('garmin token migration', () => {
  const token = (user: string) =>
    asUser<{ token: string }>(user, 'select token from public.garmin_token')

  it('lets each user keep one token, replaced on the next save', async () => {
    const save = (value: string) =>
      asUser(
        USER_A,
        `insert into public.garmin_token (user_id, token, expires_at) values ($1, $2, now() + interval '1 day')
         on conflict (user_id) do update set token = excluded.token, expires_at = excluded.expires_at`,
        [USER_A, value],
      )
    await save('first')
    await save('second')
    expect(await token(USER_A)).toEqual([{ token: 'second' }])
  })

  it('keeps the token private', async () => {
    expect(await token(USER_B)).toEqual([])
    await expect(
      asUser(USER_B, `insert into public.garmin_token (user_id, token, expires_at) values ($1, 'x', now())`, [USER_A]),
    ).rejects.toThrow()
  })
})

describe('records rev order migration', () => {
  const revOf = async (user: string, id: string) =>
    Number((await asUser<Row>(user, 'select rev from public.records where id = $1', [id]))[0].rev)
  const row = (id: string, kg: number, updatedAt: number) => ({ ...weight(kg, updatedAt), id })

  it('gives an inserted row its rev from the trigger, and later pushes larger ones', async () => {
    const before = Number((await pg.query<{ last_value: string }>('select last_value from public.records_rev_seq')).rows[0].last_value)
    await push(USER_B, [row('order-1', 70, 1000)])
    const first = await revOf(USER_B, 'order-1')
    // The column default takes one value, the trigger the next: the stored rev is the trigger's.
    expect(first).toBe(before + 2)
    await push(USER_B, [row('order-2', 71, 1000)])
    const second = await revOf(USER_B, 'order-2')
    await push(USER_B, [row('order-1', 72, 2000)])
    const third = await revOf(USER_B, 'order-1')
    expect(second).toBeGreaterThan(first)
    expect(third).toBeGreaterThan(second)
  })

  it('changes nothing when the server ignores an older push', async () => {
    const [before] = await asUser<Row>(USER_B, `select * from public.records where id = 'order-1'`)
    await push(USER_B, [row('order-1', 50, 1500)])
    const [after] = await asUser<Row>(USER_B, `select * from public.records where id = 'order-1'`)
    expect(after).toEqual(before)
  })

  // PGlite has a single connection, so two pushes can't actually race here. What can be checked is
  // that a push holds the user's advisory lock until its transaction ends, which is what makes a
  // second push of the same user wait on a real server.
  it('holds an advisory lock from the push until the commit', async () => {
    const advisoryLocks = async () =>
      Number(
        (
          await pg.query<{ count: string }>(
            `select count(*) from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted`,
          )
        ).rows[0].count,
      )
    await pg.exec('begin')
    try {
      await push(USER_B, [row('order-3', 73, 1000)])
      expect(await advisoryLocks()).toBeGreaterThan(0)
    } finally {
      await pg.exec('commit')
    }
    expect(await advisoryLocks()).toBe(0)
  })
})

describe('food photos migration', () => {
  const upload = (user: string, name: string) =>
    asUser(user, `insert into storage.objects (bucket_id, name) values ('fotos', $1)`, [name])
  const list = (user: string) => asUser<{ name: string }>(user, `select name from storage.objects order by name`)

  it('creates a private bucket for JPEG photos', async () => {
    const rows = (await pg.query<{ public: boolean; allowed_mime_types: string[] }>(
      `select public, allowed_mime_types from storage.buckets where id = 'fotos'`,
    )).rows
    expect(rows).toEqual([{ public: false, allowed_mime_types: ['image/jpeg'] }])
  })

  it('lets each user read and write only their own folder', async () => {
    await upload(USER_A, `${USER_A}/prato.jpg`)
    await expect(upload(USER_B, `${USER_A}/intruso.jpg`)).rejects.toThrow()
    await expect(upload(USER_A, 'solta.jpg')).rejects.toThrow()
    expect(await list(USER_A)).toEqual([{ name: `${USER_A}/prato.jpg` }])
    expect(await list(USER_B)).toEqual([])
  })
})

describe('oauth clients migration', () => {
  // The Claude connector's token: the user's, with the app's client_id in it.
  const CLAUDE = '9a0b7c3e-0000-4000-8000-00000000c1a0'
  const asClaude = <T>(user: string, sql: string, params: unknown[] = []) => asUser<T>(user, sql, params, CLAUDE)
  const summary = (id: string, text: string, updatedAt = 1000) => ({
    collection: 'daySummaries',
    id,
    data: { text, builtAt: updatedAt },
    updated_at: updatedAt,
  })
  const visible = (rows: { collection: string; id: string }[]) => rows.map((row) => `${row.collection}/${row.id}`).sort()

  beforeAll(async () => {
    await push(USER_A, [summary('2026-12-07', 'Ontem'), summary('2026-12-08', 'Hoje'), { ...weight(80, 1000), id: 'claude-w' }])
    await push(USER_B, [summary('2026-12-08', 'De outra pessoa')])
  })

  it('lets another app read the user’s records, the same the app reads, and no one else’s', async () => {
    const query = 'select collection, id from public.records'
    const rows = visible(await asClaude<{ collection: string; id: string }>(USER_A, query))
    expect(rows).toEqual(visible(await asUser<{ collection: string; id: string }>(USER_A, query)))
    expect(rows).toEqual(expect.arrayContaining(['daySummaries/2026-12-07', 'daySummaries/2026-12-08', 'weights/claude-w']))
    expect(await asClaude(USER_A, 'select distinct user_id from public.records')).toEqual([{ user_id: USER_A }])
    // The connector's own query (supabase/functions/mcp/supabase.ts).
    const newest = await asClaude<{ id: string; data: { text: string } }>(
      USER_A,
      `select id, data from public.records where collection = 'daySummaries' and deleted is false and id <= $1 order by id desc limit 1`,
      ['2026-12-08'],
    )
    expect(newest).toEqual([{ id: '2026-12-08', data: { text: 'Hoje', builtAt: 1000 } }])
  })

  it('showed another app only the summaries before the SQL that opens the records, which the connector notices', async () => {
    // The connector's probe (readsRecords in supabase/functions/mcp/supabase.ts).
    const probe = `select id from public.records where collection <> 'daySummaries' limit 1`
    await pg.exec('begin')
    try {
      // As the project stands with only the first of the two migrations applied.
      await pg.exec(readFileSync(migrationsDir + '20261208000000_oauth_clients.sql', 'utf8'))
      expect(await asClaude(USER_A, probe)).toEqual([])
    } finally {
      await pg.exec('rollback')
    }
    expect(await asClaude(USER_A, probe)).toHaveLength(1)
  })

  it('lets another app add or change no summary', async () => {
    await expect(asClaude(USER_A, 'select public.push_records($1::jsonb)', [JSON.stringify([summary('2026-12-08', 'Trocado', 5000)])])).rejects.toThrow()
    await expect(asClaude(USER_A, 'select public.push_records($1::jsonb)', [JSON.stringify([summary('2026-12-09', 'Novo', 5000)])])).rejects.toThrow()
    await asClaude(USER_A, `update public.records set data = '{"text": "Trocado"}' where collection = 'daySummaries'`)
    await asClaude(USER_A, `delete from public.records where collection = 'daySummaries'`)
    const rows = await asUser<{ id: string; data: { text: string } }>(
      USER_A,
      `select id, data from public.records where collection = 'daySummaries' order by id`,
    )
    expect(rows.map((row) => [row.id, row.data.text])).toEqual([
      ['2026-12-07', 'Ontem'],
      ['2026-12-08', 'Hoje'],
    ])
  })

  it('keeps the Garmin token and the photos from other apps', async () => {
    await asUser(
      USER_A,
      `insert into public.garmin_token (user_id, token, expires_at) values ($1, 'garmin', now() + interval '1 day')
       on conflict (user_id) do update set token = excluded.token`,
      [USER_A],
    )
    await asUser(USER_A, `insert into storage.objects (bucket_id, name) values ('fotos', $1) on conflict do nothing`, [`${USER_A}/claude.jpg`])
    expect(await asClaude(USER_A, 'select token from public.garmin_token')).toEqual([])
    expect(await asClaude(USER_A, 'select name from storage.objects')).toEqual([])
    await expect(asClaude(USER_A, `insert into storage.objects (bucket_id, name) values ('fotos', $1)`, [`${USER_A}/de-fora.jpg`])).rejects.toThrow()
  })

  it('leaves the app’s own sessions as they were', async () => {
    const rows = await asUser<{ collection: string; id: string }>(USER_A, `select collection, id from public.records where id = 'claude-w'`)
    expect(visible(rows)).toEqual(['weights/claude-w'])
    expect(await asUser(USER_A, 'select token from public.garmin_token')).toEqual([{ token: 'garmin' }])
  })
})

describe('oauth read and log migration', () => {
  const CLAUDE = '9a0b7c3e-0000-4000-8000-00000000c1a0'
  const asClaude = <T>(user: string, sql: string, params: unknown[] = []) => asUser<T>(user, sql, params, CLAUDE)

  interface Item {
    collection: string
    id: string
    data: Record<string, unknown>
    updated_at: number
    deleted: boolean
  }

  // The connector's insert as PostgREST runs it (supabase/functions/mcp/supabase.ts, with
  // "Prefer: return=minimal"): the payload's columns only, the user from the token, nothing read back.
  const add = (user: string, items: Item[]) =>
    asClaude(
      user,
      `insert into public.records (collection, id, data, updated_at, deleted)
       select collection, id, data, updated_at, deleted
       from jsonb_to_recordset($1::jsonb) as i (collection text, id text, data jsonb, updated_at bigint, deleted boolean)
       returning 1`,
      [JSON.stringify(items)],
    )

  const food = (id: string, name: string, updatedAt = 2000): Item => ({
    collection: 'foodLogs',
    id,
    data: { date: '2026-12-08', meal: 'lunch', time: 1796747400000, foodId: 'quick', name, grams: 150, nutrients: { kcal: 192, protein: 3.8, carbs: 42, fat: 0.4 } },
    updated_at: updatedAt,
    deleted: false,
  })
  const water = (id: string, ml: number): Item => ({
    collection: 'waterLogs',
    id,
    data: { date: '2026-12-08', time: 1796760000000, ml },
    updated_at: 2000,
    deleted: false,
  })

  const logs = (user: string) =>
    asUser<{ collection: string; id: string; data: { name?: string; ml?: number }; deleted: boolean; rev: number | string }>(
      user,
      `select collection, id, data, deleted, rev from public.records where collection in ('foodLogs', 'waterLogs') order by rev`,
    )

  it('lets another app add food and water logs, which the app pulls as new', async () => {
    const before = Number((await asUser<{ rev: number | string }>(USER_A, 'select max(rev) as rev from public.records'))[0].rev)
    await add(USER_A, [food('f1', 'Arroz branco cozido'), water('a1', 500)])
    const rows = await logs(USER_A)
    expect(rows.map((row) => `${row.collection}/${row.id}`)).toEqual(['foodLogs/f1', 'waterLogs/a1'])
    expect(rows.every((row) => Number(row.rev) > before && !row.deleted)).toBe(true)
    expect(await logs(USER_B)).toEqual([])
  })

  it('refuses the same id again as a duplicate (the connector takes it as added), leaving the record as it was', async () => {
    await expect(add(USER_A, [food('f1', 'Trocado', 9000)])).rejects.toThrow(/duplicate key/)
    expect((await logs(USER_A)).map((row) => row.data.name ?? row.data.ml)).toEqual(['Arroz branco cozido', 500])
  })

  it('changes nothing through an upsert: ignoring the duplicate leaves it, updating it is refused', async () => {
    await asClaude(
      USER_A,
      `insert into public.records (collection, id, data, updated_at) values ('foodLogs', 'f1', '{"name": "Trocado"}', 9000)
       on conflict (user_id, collection, id) do nothing`,
    )
    await expect(
      asClaude(
        USER_A,
        `insert into public.records (collection, id, data, updated_at) values ('foodLogs', 'f1', '{"name": "Trocado"}', 9000)
         on conflict (user_id, collection, id) do update set data = excluded.data, updated_at = excluded.updated_at`,
      ),
    ).rejects.toThrow(/row-level security/)
    expect((await logs(USER_A)).map((row) => row.data.name ?? row.data.ml)).toEqual(['Arroz branco cozido', 500])
  })

  it('lets another app add nothing else, and nothing already deleted', async () => {
    await expect(add(USER_A, [{ collection: 'weights', id: 'w-claude', data: { kg: 1 }, updated_at: 1, deleted: false }])).rejects.toThrow()
    await expect(add(USER_A, [{ collection: 'daySummaries', id: '2026-12-10', data: { text: 'De fora' }, updated_at: 1, deleted: false }])).rejects.toThrow()
    await expect(add(USER_A, [{ ...food('f2', 'Apagado'), deleted: true }])).rejects.toThrow()
    // All or nothing: one refused row keeps the others out too.
    await expect(add(USER_A, [food('f3', 'Junto'), { collection: 'settings', id: 'settings', data: {}, updated_at: 1, deleted: false }])).rejects.toThrow()
    const rows = await asUser<{ id: string }>(USER_A, `select id from public.records where id in ('w-claude', '2026-12-10', 'f2', 'f3')`)
    expect(rows).toEqual([])
  })

  it('lets another app read the logs, a stretch of days at a time, as ler_registros asks', async () => {
    // As PostgREST runs the connector's query (records in supabase/functions/mcp/supabase.ts).
    const stretch = (from: string, to: string) =>
      asClaude<{ id: string }>(
        USER_A,
        `select id, data from public.records
         where collection = 'foodLogs' and deleted is false and data->>'date' >= $1 and data->>'date' <= $2
         order by data->>'date' asc, id asc limit 100 offset 0`,
        [from, to],
      )
    expect((await stretch('2026-12-02', '2026-12-08')).map((row) => row.id)).toEqual(['f1'])
    expect(await stretch('2026-12-09', '2026-12-15')).toEqual([])
    expect(await asClaude(USER_B, `select id from public.records where collection in ('foodLogs', 'waterLogs')`)).toEqual([])
  })

  it('lets another app change none of the logs, the ones it added included', async () => {
    await expect(asClaude(USER_A, 'select public.push_records($1::jsonb)', [JSON.stringify([food('f1', 'Trocado', 9000)])])).rejects.toThrow()
    await asClaude(USER_A, `update public.records set data = '{}' where collection = 'foodLogs'`)
    await asClaude(USER_A, `delete from public.records where collection = 'waterLogs'`)
    expect((await logs(USER_A)).map((row) => row.data.name ?? row.data.ml)).toEqual(['Arroz branco cozido', 500])
  })

  it('adds only to the user the token belongs to', async () => {
    await expect(
      asClaude(USER_A, `insert into public.records (user_id, collection, id, data, updated_at) values ($1, 'foodLogs', 'f-b', '{}', 1)`, [USER_B]),
    ).rejects.toThrow()
    expect(await logs(USER_B)).toEqual([])
  })

  it('leaves the app’s own sessions free to change and delete the logs', async () => {
    await push(USER_A, [{ ...food('f1', 'Arroz integral', 9000) }, { ...water('a1', 500), updated_at: 9000, deleted: true }])
    expect((await logs(USER_A)).map((row) => [row.data.name ?? row.data.ml, row.deleted])).toEqual([
      ['Arroz integral', false],
      [500, true],
    ])
  })
})

describe('oauth save analysis migration', () => {
  const CLAUDE = '9a0b7c3e-0000-4000-8000-00000000c1a0'
  const asClaude = <T>(user: string, sql: string, params: unknown[] = []) => asUser<T>(user, sql, params, CLAUDE)

  const analysis = (id: string, text: string, updatedAt: number, deleted = false) => ({
    collection: 'claudeAnalyses',
    id,
    data: { text, createdAt: updatedAt },
    updated_at: updatedAt,
    deleted,
  })
  // The connector's save (supabase/functions/mcp/supabase.ts): the app's own push, as the token.
  const save = (user: string, items: object[]) => asClaude(user, 'select public.push_records($1::jsonb)', [JSON.stringify(items)])

  const analyses = (user: string) =>
    asUser<{ id: string; data: { text: string }; deleted: boolean; rev: number | string }>(
      user,
      `select id, data, deleted, rev from public.records where collection = 'claudeAnalyses' order by id`,
    )

  it('lets another app save the day’s analysis, and save it again in its place, which the app pulls as changed', async () => {
    await save(USER_A, [analysis('2026-12-12', 'Primeira', 1000)])
    const [first] = await analyses(USER_A)
    expect([first.id, first.data.text, first.deleted]).toEqual(['2026-12-12', 'Primeira', false])
    await save(USER_A, [analysis('2026-12-12', 'Segunda', 2000)])
    const [second] = await analyses(USER_A)
    expect(second.data.text).toBe('Segunda')
    expect(Number(second.rev)).toBeGreaterThan(Number(first.rev))
    expect(await analyses(USER_B)).toEqual([])
  })

  it('brings back an analysis the app deleted when Claude saves the day again', async () => {
    await push(USER_A, [analysis('2026-12-12', 'Segunda', 3000, true)])
    expect((await analyses(USER_A))[0].deleted).toBe(true)
    await save(USER_A, [analysis('2026-12-12', 'Terceira', 4000)])
    expect((await analyses(USER_A)).map((row) => [row.data.text, row.deleted])).toEqual([['Terceira', false]])
  })

  it('lets another app neither delete an analysis nor save one as deleted', async () => {
    await expect(save(USER_A, [analysis('2026-12-12', 'Apagada', 5000, true)])).rejects.toThrow()
    await expect(save(USER_A, [analysis('2026-12-11', 'Nova apagada', 5000, true)])).rejects.toThrow()
    await asClaude(USER_A, `delete from public.records where collection = 'claudeAnalyses'`)
    expect((await analyses(USER_A)).map((row) => [row.id, row.data.text, row.deleted])).toEqual([['2026-12-12', 'Terceira', false]])
  })

  it('still lets another app change nothing else, not even turning a record into an analysis', async () => {
    await push(USER_A, [{ ...weight(81, 1000), id: 'w-analise' }])
    await expect(save(USER_A, [{ ...weight(1, 9000), id: 'w-analise' }])).rejects.toThrow()
    await asClaude(USER_A, `update public.records set collection = 'claudeAnalyses' where id = 'w-analise'`)
    await asClaude(USER_A, `update public.records set data = '{"text": "De fora"}' where collection = 'daySummaries'`)
    const rows = await asUser<{ collection: string; data: { kg?: number; text?: string } }>(
      USER_A,
      `select collection, data from public.records where id = 'w-analise' or collection = 'daySummaries' order by id`,
    )
    expect(rows.some((row) => row.data.text === 'De fora')).toBe(false)
    expect(rows.find((row) => row.data.kg !== undefined)).toEqual({ collection: 'weights', data: { kg: 81 } })
  })

  it('leaves the app’s own sessions free to change and delete the analyses', async () => {
    await push(USER_A, [analysis('2026-12-12', 'Do app', 9000)])
    await asUser(USER_A, `delete from public.records where collection = 'claudeAnalyses' and id = '2026-12-12'`)
    expect(await analyses(USER_A)).toEqual([])
  })
})

describe('oauth schedule workouts migration', () => {
  const CLAUDE = '9a0b7c3e-0000-4000-8000-00000000c1a0'
  const asClaude = <T>(user: string, sql: string, params: unknown[] = []) => asUser<T>(user, sql, params, CLAUDE)
  // The connector's writes (supabase/functions/mcp/supabase.ts): push_records for a Garmin workout's
  // time, and a plain update (PostgREST's PATCH) for a plan or an agenda day.
  const save = (user: string, items: object[]) => asClaude(user, 'select public.push_records($1::jsonb)', [JSON.stringify(items)])
  const change = (user: string, collection: string, id: string, data: object, updatedAt: number) =>
    asClaude<{ id: string }>(
      user,
      `update public.records set data = $3::jsonb, updated_at = $4
       where collection = $1 and id = $2 and not deleted and updated_at < $4 returning id`,
      [collection, id, JSON.stringify(data), updatedAt],
    )
  const row = async (user: string, collection: string, id: string) =>
    (
      await asUser<{ data: Record<string, unknown>; deleted: boolean; rev: number | string }>(
        user,
        'select data, deleted, rev from public.records where collection = $1 and id = $2',
        [collection, id],
      )
    )[0]

  const time = (id: string, data: object, updatedAt: number, deleted = false) => ({ collection: 'eventTimes', id, data, updated_at: updatedAt, deleted })

  it('lets another app set a Garmin workout’s time, new or over the one the app set, which the app pulls as changed', async () => {
    await save(USER_A, [time('t:corrida|2026-12-15', { date: '2026-12-15', time: '08:00' }, 1000)])
    const first = await row(USER_A, 'eventTimes', 't:corrida|2026-12-15')
    expect(first.data).toEqual({ date: '2026-12-15', time: '08:00' })
    await push(USER_A, [time('t:corrida|2026-12-17', { date: '2026-12-17', time: '07:00' }, 1000)])
    await save(USER_A, [time('t:corrida|2026-12-17', { date: '2026-12-17', time: '18:00' }, 2000)])
    const changed = await row(USER_A, 'eventTimes', 't:corrida|2026-12-17')
    expect(changed.data).toEqual({ date: '2026-12-17', time: '18:00' })
    expect(Number(changed.rev)).toBeGreaterThan(Number(first.rev))
    expect(await row(USER_B, 'eventTimes', 't:corrida|2026-12-15')).toBeUndefined()
  })

  it('brings back a time the app took off, as the app does', async () => {
    await push(USER_A, [time('t:corrida|2026-12-19', { date: '2026-12-19', time: '07:00' }, 1000, true)])
    await save(USER_A, [time('t:corrida|2026-12-19', { date: '2026-12-19', time: '09:00' }, 2000)])
    expect(await row(USER_A, 'eventTimes', 't:corrida|2026-12-19')).toMatchObject({ data: { time: '09:00' }, deleted: false })
  })

  it('lets another app neither delete a time nor save one as deleted', async () => {
    await expect(save(USER_A, [time('t:corrida|2026-12-15', { date: '2026-12-15' }, 3000, true)])).rejects.toThrow()
    await asClaude(USER_A, `delete from public.records where collection = 'eventTimes'`)
    expect((await row(USER_A, 'eventTimes', 't:corrida|2026-12-15')).deleted).toBe(false)
  })

  it('lets another app change a planned workout and an agenda day, but add no agenda day', async () => {
    await push(USER_A, [
      { collection: 'workoutPlans', id: 'p1', data: { date: '2026-12-15', templateId: 'push', time: '12:30' }, updated_at: 1000 },
      { collection: 'taskAgenda', id: '2026-12-15', data: { date: '2026-12-15', items: [] }, updated_at: 1000 },
    ])
    expect(await change(USER_A, 'workoutPlans', 'p1', { date: '2026-12-15', templateId: 'push', time: '18:00' }, 2000)).toEqual([{ id: 'p1' }])
    expect(await change(USER_A, 'taskAgenda', '2026-12-15', { date: '2026-12-15', items: [{ key: 'plan-p1' }] }, 2000)).toEqual([{ id: '2026-12-15' }])
    expect((await row(USER_A, 'workoutPlans', 'p1')).data.time).toBe('18:00')
    // Newest wins: an older change touches nothing.
    expect(await change(USER_A, 'workoutPlans', 'p1', { date: '2026-12-15', time: '06:00' }, 1500)).toEqual([])
    await expect(save(USER_A, [{ collection: 'taskAgenda', id: '2026-12-16', data: { items: [] }, updated_at: 2000 }])).rejects.toThrow()
    expect(await row(USER_A, 'taskAgenda', '2026-12-16')).toBeUndefined()
  })

  it('lets another app neither change a deleted plan nor turn a record into another kind', async () => {
    await expect(
      asClaude(USER_A, `update public.records set collection = 'taskAgenda', updated_at = 3000 where collection = 'workoutPlans' and id = 'p1'`),
    ).rejects.toThrow()
    await push(USER_A, [{ collection: 'workoutPlans', id: 'p3', data: { date: '2026-12-15' }, updated_at: 1000, deleted: true }])
    await asClaude(USER_A, `update public.records set deleted = false, updated_at = 3000 where collection = 'workoutPlans' and id = 'p3'`).catch(() => {})
    expect((await row(USER_A, 'workoutPlans', 'p3')).deleted).toBe(true)
    expect((await row(USER_A, 'workoutPlans', 'p1')).deleted).toBe(false)
  })

  it('still lets another app change nothing else', async () => {
    await push(USER_A, [{ ...weight(81, 1000), id: 'w-agenda' }])
    await asClaude(USER_A, `update public.records set data = '{"kg": 1}', updated_at = 9000 where id = 'w-agenda'`)
    await expect(save(USER_A, [{ ...weight(1, 9000), id: 'w-agenda' }])).rejects.toThrow()
    expect((await row(USER_A, 'weights', 'w-agenda')).data).toEqual({ kg: 81 })
  })

  it('leaves the app’s own sessions free to change, delete and move records', async () => {
    await push(USER_A, [{ collection: 'workoutPlans', id: 'p1', data: { date: '2026-12-16' }, updated_at: 9000, deleted: true }])
    expect((await row(USER_A, 'workoutPlans', 'p1')).deleted).toBe(true)
    await asUser(USER_A, `update public.records set collection = 'workoutPlansOld' where collection = 'workoutPlans' and id = 'p1'`)
    await asUser(USER_A, `delete from public.records where collection = 'eventTimes'`)
    expect(await row(USER_A, 'eventTimes', 't:corrida|2026-12-15')).toBeUndefined()
  })
})

describe('oauth remember food amounts migration', () => {
  const CLAUDE = '9a0b7c3e-0000-4000-8000-00000000c1a0'
  const asClaude = <T>(user: string, sql: string, params: unknown[] = []) => asUser<T>(user, sql, params, CLAUDE)
  // The connector saves a food's preferences with push_records (supabase/functions/mcp/supabase.ts).
  const save = (user: string, items: object[]) => asClaude(user, 'select public.push_records($1::jsonb)', [JSON.stringify(items)])
  const row = async (user: string, id: string) =>
    (
      await asUser<{ data: Record<string, unknown>; deleted: boolean; rev: number | string }>(
        user,
        `select data, deleted, rev from public.records where collection = 'foodPrefs' and id = $1`,
        [id],
      )
    )[0]
  const pref = (id: string, data: object, updatedAt: number, deleted = false) => ({ collection: 'foodPrefs', id, data, updated_at: updatedAt, deleted })

  it('lets another app add a food’s preferences or change them, which the app pulls as changed', async () => {
    await save(USER_A, [pref('taco:53', { favorite: 0, lastGrams: 50, lastUsedAt: 1000 }, 1000)])
    expect((await row(USER_A, 'taco:53')).data).toEqual({ favorite: 0, lastGrams: 50, lastUsedAt: 1000 })
    await push(USER_A, [pref('f-whey', { favorite: 1, lastGrams: 30, emoji: '🥤' }, 1000)])
    const before = await row(USER_A, 'f-whey')
    await save(USER_A, [pref('f-whey', { favorite: 1, lastGrams: 60, lastUsedAt: 2000, emoji: '🥤' }, 2000)])
    const after = await row(USER_A, 'f-whey')
    expect(after.data).toEqual({ favorite: 1, lastGrams: 60, lastUsedAt: 2000, emoji: '🥤' })
    expect(Number(after.rev)).toBeGreaterThan(Number(before.rev))
    expect(await row(USER_B, 'f-whey')).toBeUndefined()
  })

  it('brings back preferences the app took off, as the app does, but neither deletes nor saves them as deleted', async () => {
    await push(USER_A, [pref('taco:1', { favorite: 0, lastGrams: 100 }, 1000, true)])
    await save(USER_A, [pref('taco:1', { favorite: 0, lastGrams: 150, lastUsedAt: 2000 }, 2000)])
    expect(await row(USER_A, 'taco:1')).toMatchObject({ data: { lastGrams: 150 }, deleted: false })
    await expect(save(USER_A, [pref('taco:1', { favorite: 0 }, 3000, true)])).rejects.toThrow()
    await asClaude(USER_A, `delete from public.records where collection = 'foodPrefs'`)
    expect((await row(USER_A, 'taco:1')).deleted).toBe(false)
  })

  it('still lets another app add or change no food, saved meal or other record', async () => {
    await expect(save(USER_A, [{ collection: 'foods', id: 'f-new', data: { name: 'X' }, updated_at: 2000 }])).rejects.toThrow()
    await expect(save(USER_A, [{ collection: 'savedMeals', id: 'm-new', data: { name: 'X', items: [] }, updated_at: 2000 }])).rejects.toThrow()
    await push(USER_A, [{ ...weight(81, 1000), id: 'w-food' }])
    await asClaude(USER_A, `update public.records set data = '{"kg": 1}', updated_at = 9000 where id = 'w-food'`)
    expect(
      (await asUser<{ data: unknown }>(USER_A, `select data from public.records where collection = 'weights' and id = 'w-food'`))[0].data,
    ).toEqual({ kg: 81 })
  })
})

describe('oauth edit workouts migration', () => {
  const CLAUDE = '9a0b7c3e-0000-4000-8000-00000000c1a0'
  const asClaude = <T>(user: string, sql: string, params: unknown[] = []) => asUser<T>(user, sql, params, CLAUDE)
  // The connector's writes (supabase/functions/mcp/supabase.ts): a plain insert, and an update of the
  // version that was read, stamped a millisecond after it.
  const add = (user: string, collection: string, id: string, data: object, updatedAt: number, deleted = false) =>
    asClaude(user, 'insert into public.records (collection, id, data, updated_at, deleted) values ($1, $2, $3::jsonb, $4, $5)', [
      collection,
      id,
      JSON.stringify(data),
      updatedAt,
      deleted,
    ])
  const change = (user: string, collection: string, id: string, data: object, was: number, deleted = false) =>
    asClaude<{ id: string }>(
      user,
      `update public.records set data = $3::jsonb, updated_at = $4::bigint + 1, deleted = $5
       where collection = $1 and id = $2 and not deleted and updated_at = $4 returning id`,
      [collection, id, JSON.stringify(data), was, deleted],
    )
  const row = async (user: string, collection: string, id: string) =>
    (
      await asUser<{ data: Record<string, unknown>; deleted: boolean; updated_at: number | string; rev: number | string }>(
        user,
        'select data, deleted, updated_at, rev from public.records where collection = $1 and id = $2',
        [collection, id],
      )
    )[0]
  const ficha = (id: string, name: string, updatedAt: number, deleted = false) => ({
    collection: 'workoutTemplates',
    id,
    data: { name, order: 0, exercises: [] },
    updated_at: updatedAt,
    deleted,
  })

  it('lets another app add a gym template and a planned gym workout, which the app pulls as new', async () => {
    await add(USER_A, 'workoutTemplates', 'f1', { name: 'Push', order: 0, exercises: [] }, 1000)
    await add(USER_A, 'workoutPlans', 'g1', { date: '2026-12-28', templateId: 'f1', time: '12:30' }, 1000)
    expect(await row(USER_A, 'workoutTemplates', 'f1')).toMatchObject({ data: { name: 'Push' }, deleted: false })
    expect(await row(USER_A, 'workoutPlans', 'g1')).toMatchObject({ data: { templateId: 'f1' }, deleted: false })
    expect(await row(USER_B, 'workoutTemplates', 'f1')).toBeUndefined()
    // The same call sent twice finds its id there.
    await expect(add(USER_A, 'workoutTemplates', 'f1', { name: 'Outra' }, 9000)).rejects.toThrow()
    expect((await row(USER_A, 'workoutTemplates', 'f1')).data.name).toBe('Push')
  })

  it('lets it change a template, and change a gym workout or take it off its day', async () => {
    const before = await row(USER_A, 'workoutTemplates', 'f1')
    expect(await change(USER_A, 'workoutTemplates', 'f1', { name: 'Push 2', order: 0, exercises: [] }, 1000)).toEqual([{ id: 'f1' }])
    const after = await row(USER_A, 'workoutTemplates', 'f1')
    expect(after.data.name).toBe('Push 2')
    expect(Number(after.updated_at)).toBe(1001)
    expect(Number(after.rev)).toBeGreaterThan(Number(before.rev))
    expect(await change(USER_A, 'workoutPlans', 'g1', { date: '2026-12-29', templateId: 'f1' }, 1000)).toEqual([{ id: 'g1' }])
    expect(await change(USER_A, 'workoutPlans', 'g1', { date: '2026-12-29', templateId: 'f1' }, 1001, true)).toEqual([{ id: 'g1' }])
    expect(await row(USER_A, 'workoutPlans', 'g1')).toMatchObject({ data: { date: '2026-12-29' }, deleted: true })
  })

  it('keeps the edit made on a device before it synced, over the change made by another app meanwhile', async () => {
    await push(USER_A, [ficha('f2', 'Pull', 1000)])
    // Edited on the phone at 5000, still offline; Claude changes the version the server has; then the phone syncs.
    expect(await change(USER_A, 'workoutTemplates', 'f2', { name: 'Pull do Claude' }, 1000)).toEqual([{ id: 'f2' }])
    await push(USER_A, [ficha('f2', 'Pull do celular', 5000)])
    expect((await row(USER_A, 'workoutTemplates', 'f2')).data.name).toBe('Pull do celular')
    // And what Claude read before that edit no longer changes anything.
    expect(await change(USER_A, 'workoutTemplates', 'f2', { name: 'Atrasado' }, 1001)).toEqual([])
    expect((await row(USER_A, 'workoutTemplates', 'f2')).data.name).toBe('Pull do celular')
  })

  it('lets it neither delete a template or a walk, nor add a walk or anything already deleted, nor bring a deleted one back', async () => {
    await expect(change(USER_A, 'workoutTemplates', 'f1', { name: 'Push 2' }, 1001, true)).rejects.toThrow()
    await push(USER_A, [
      { collection: 'workoutPlans', id: 'walk-2026-12-28', data: { date: '2026-12-28', kind: 'walk' }, updated_at: 1000 },
      { collection: 'workoutPlans', id: 'w-solta', data: { date: '2026-12-28', kind: 'walk' }, updated_at: 1000 },
      ficha('f-apagada', 'Velha', 1000, true),
    ])
    await expect(change(USER_A, 'workoutPlans', 'walk-2026-12-28', { date: '2026-12-28' }, 1000, true)).rejects.toThrow()
    await expect(change(USER_A, 'workoutPlans', 'w-solta', { date: '2026-12-28', kind: 'walk' }, 1000, true)).rejects.toThrow()
    await expect(add(USER_A, 'workoutPlans', 'w2', { date: '2026-12-28', kind: 'walk' }, 1000)).rejects.toThrow()
    await expect(add(USER_A, 'workoutPlans', 'walk-2026-12-29', { date: '2026-12-29' }, 1000)).rejects.toThrow()
    await expect(add(USER_A, 'workoutTemplates', 'f3', { name: 'X' }, 1000, true)).rejects.toThrow()
    await asClaude(USER_A, `update public.records set deleted = false, updated_at = 9000 where id = 'f-apagada'`).catch(() => {})
    await asClaude(USER_A, `delete from public.records where collection in ('workoutTemplates', 'workoutPlans')`)
    expect((await row(USER_A, 'workoutTemplates', 'f-apagada')).deleted).toBe(true)
    expect((await row(USER_A, 'workoutTemplates', 'f1')).deleted).toBe(false)
    expect((await row(USER_A, 'workoutPlans', 'walk-2026-12-28')).deleted).toBe(false)
    expect((await row(USER_A, 'workoutPlans', 'w-solta')).deleted).toBe(false)
  })

  it('still lets it touch no setting or race', async () => {
    const others = ['settings', 'races']
    for (const collection of others) {
      await push(USER_A, [{ collection, id: 'x1', data: { name: 'dele' }, updated_at: 1000 }])
      expect(await change(USER_A, collection, 'x1', { name: 'do Claude' }, 1000)).toEqual([])
      await expect(add(USER_A, collection, 'x2', { name: 'do Claude' }, 1000)).rejects.toThrow()
      expect((await row(USER_A, collection, 'x1')).data).toEqual({ name: 'dele' })
    }
  })

  it('leaves no older rule of the same kind behind', async () => {
    const { rows } = await pg.query<{ cmd: string; n: number | string }>(
      `select cmd, count(*) as n from pg_policies where schemaname = 'public' and tablename = 'records' and permissive = 'RESTRICTIVE' group by cmd order by cmd`,
    )
    expect(rows.map(({ cmd, n }) => [cmd, Number(n)])).toEqual([
      ['DELETE', 1],
      ['INSERT', 1],
      ['UPDATE', 1],
    ])
  })

  it('leaves the app’s own sessions free to delete templates and plans', async () => {
    await push(USER_A, [ficha('f1', 'Push 2', 9000, true)])
    expect((await row(USER_A, 'workoutTemplates', 'f1')).deleted).toBe(true)
  })

  // 20261225000000_oauth_edit_exercises.sql
  it('lets another app add and change a gym exercise, but not delete one or touch a deleted one', async () => {
    const supino = { name: 'Supino na máquina', muscle: 'chest', equipment: 'machine', type: 'weight_reps' }
    await add(USER_A, 'exercises', 'e1', { ...supino, loadStepKg: 5 }, 1000)
    expect(await row(USER_A, 'exercises', 'e1')).toMatchObject({ data: { loadStepKg: 5 }, deleted: false })
    expect(await row(USER_B, 'exercises', 'e1')).toBeUndefined()
    expect(await change(USER_A, 'exercises', 'e1', { ...supino, loadStepKg: 2.5 }, 1000)).toEqual([{ id: 'e1' }])
    expect((await row(USER_A, 'exercises', 'e1')).data.loadStepKg).toBe(2.5)
    // An edit made on a device after the version Claude read stays.
    await push(USER_A, [{ collection: 'exercises', id: 'e1', data: { ...supino, loadStepKg: 10 }, updated_at: 5000 }])
    expect(await change(USER_A, 'exercises', 'e1', { ...supino, loadStepKg: 1 }, 1001)).toEqual([])
    expect((await row(USER_A, 'exercises', 'e1')).data.loadStepKg).toBe(10)
    await expect(change(USER_A, 'exercises', 'e1', supino, 5000, true)).rejects.toThrow()
    await expect(add(USER_A, 'exercises', 'e2', supino, 1000, true)).rejects.toThrow()
    await push(USER_A, [{ collection: 'exercises', id: 'e-apagado', data: supino, updated_at: 1000, deleted: true }])
    await asClaude(USER_A, `update public.records set deleted = false, updated_at = 9000 where id = 'e-apagado'`).catch(() => {})
    await asClaude(USER_A, `delete from public.records where collection = 'exercises'`)
    expect((await row(USER_A, 'exercises', 'e-apagado')).deleted).toBe(true)
    expect((await row(USER_A, 'exercises', 'e1')).deleted).toBe(false)
  })
})

describe('oauth comment workouts migration', () => {
  const CLAUDE = '9a0b7c3e-0000-4000-8000-00000000c1a0'
  const asClaude = <T>(user: string, sql: string, params: unknown[] = []) => asUser<T>(user, sql, params, CLAUDE)
  // The connector's change (supabase/functions/mcp/supabase.ts).
  const change = (user: string, collection: string, id: string, data: object, was: number, deleted = false) =>
    asClaude<{ id: string }>(
      user,
      `update public.records set data = $3::jsonb, updated_at = $4::bigint + 1, deleted = $5
       where collection = $1 and id = $2 and not deleted and updated_at = $4 returning id`,
      [collection, id, JSON.stringify(data), was, deleted],
    )
  const row = async (collection: string, id: string) =>
    (
      await asUser<{ data: Record<string, unknown>; deleted: boolean; updated_at: number | string; rev: number | string }>(
        USER_A,
        'select data, deleted, updated_at, rev from public.records where collection = $1 and id = $2',
        [collection, id],
      )
    )[0]
  const run = {
    sport: 'running',
    date: '2026-12-29',
    startTime: 1798542793000,
    // Numbers as the watch's file leaves them.
    avgSpeed: 2.6470000000000002,
    maxSpeed: 1e-7,
    distanceM: 7164.200000000001,
    laps: [{ distanceM: 1444.9, elapsedSec: 617.2 }],
    weather: { tempC: 25.2 },
  }
  const gym = { name: 'Push Day', date: '2026-12-28', startedAt: 1, endedAt: 2, exercises: [{ key: 'k', sets: [{ reps: 10, done: true }] }] }

  beforeAll(async () => {
    await push(USER_A, [
      { collection: 'activities', id: 'run', data: run, updated_at: 1000 },
      { collection: 'workoutSessions', id: 'gym', data: gym, updated_at: 1000 },
      { collection: 'activities', id: 'gone', data: run, updated_at: 1000, deleted: true },
    ])
  })

  it('lets another app write the comment, the effort and the discomfort, which the app pulls as changed', async () => {
    const before = await row('activities', 'run')
    // The row as the connector sends it back: read as JSON and written again.
    const said = { ...(JSON.parse(JSON.stringify(before.data)) as object), notes: 'Tranquilo.', effort: 4, discomfort: ['ankle'] }
    expect(await change(USER_A, 'activities', 'run', said, 1000)).toEqual([{ id: 'run' }])
    const after = await row('activities', 'run')
    expect(after.data).toEqual({ ...run, notes: 'Tranquilo.', effort: 4, discomfort: ['ankle'] })
    expect(Number(after.updated_at)).toBe(1001)
    expect(Number(after.rev)).toBeGreaterThan(Number(before.rev))
    expect(await change(USER_A, 'workoutSessions', 'gym', { ...gym, notes: 'Rendeu.' }, 1000)).toEqual([{ id: 'gym' }])
    expect((await row('workoutSessions', 'gym')).data).toEqual({ ...gym, notes: 'Rendeu.' })
  })

  it('refuses any other change to a workout, with or without a comment', async () => {
    const stored = (await row('activities', 'run')).data
    const refused = /only the comment/
    await expect(change(USER_A, 'activities', 'run', { ...stored, distanceM: 10000 }, 1001)).rejects.toThrow(refused)
    await expect(change(USER_A, 'activities', 'run', { ...stored, notes: 'Outro', laps: [] }, 1001)).rejects.toThrow(refused)
    const { weather: _weather, ...without } = stored
    await expect(change(USER_A, 'activities', 'run', without, 1001)).rejects.toThrow(refused)
    await expect(change(USER_A, 'activities', 'run', { ...stored, gearId: 'x' }, 1001)).rejects.toThrow(refused)
    await expect(change(USER_A, 'activities', 'run', [], 1001)).rejects.toThrow()
    await expect(asClaude(USER_A, `update public.records set id = 'run-2' where collection = 'activities' and id = 'run'`)).rejects.toThrow(refused)
    await expect(change(USER_A, 'workoutSessions', 'gym', { ...gym, exercises: [] }, 1001)).rejects.toThrow(refused)
    expect((await row('activities', 'run')).data).toEqual(stored)
  })

  it('lets it add no workout, delete none and touch no deleted one', async () => {
    const add = (collection: string, deleted = false) =>
      asClaude(USER_A, `insert into public.records (collection, id, data, updated_at, deleted) values ($1, 'new', '{}', 1000, $2)`, [collection, deleted])
    await expect(add('activities')).rejects.toThrow()
    await expect(add('workoutSessions')).rejects.toThrow()
    await expect(change(USER_A, 'activities', 'run', (await row('activities', 'run')).data, 1001, true)).rejects.toThrow()
    await asClaude(USER_A, `delete from public.records where collection in ('activities', 'workoutSessions')`)
    await asClaude(USER_A, `update public.records set deleted = false where collection = 'activities' and id = 'gone'`).catch(() => {})
    expect((await row('activities', 'gone')).deleted).toBe(true)
    expect((await row('activities', 'run')).deleted).toBe(false)
    expect((await row('workoutSessions', 'gym')).deleted).toBe(false)
  })

  it('leaves another user’s workouts alone, and the edit made on a device since the version read', async () => {
    expect(await change(USER_B, 'activities', 'run', { ...run, notes: 'De fora' }, 1001)).toEqual([])
    await push(USER_A, [{ collection: 'activities', id: 'run', data: { ...run, notes: 'Do celular' }, updated_at: 5000 }])
    expect(await change(USER_A, 'activities', 'run', { ...run, notes: 'Do Claude' }, 1001)).toEqual([])
    expect((await row('activities', 'run')).data.notes).toBe('Do celular')
  })

  it('leaves the app’s own sessions free to change and delete workouts', async () => {
    await push(USER_A, [{ collection: 'activities', id: 'run', data: { ...run, distanceM: 7000 }, updated_at: 6000 }])
    expect((await row('activities', 'run')).data.distanceM).toBe(7000)
    await push(USER_A, [{ collection: 'activities', id: 'run', data: run, updated_at: 7000, deleted: true }])
    expect((await row('activities', 'run')).deleted).toBe(true)
  })
})
