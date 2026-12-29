import { describe, expect, it, vi } from 'vitest'
import { CHAT_INSTRUCTIONS, chatMessage } from '../../../src/features/analysis/chatPrompt.ts'
import { GUIDE, GUIDE_INTRO, TABLES } from './guide.ts'
import {
  aboutSummary,
  configFor,
  dayIn,
  handle,
  isDayKey,
  PAGE_CHARS,
  PROTOCOL_VERSIONS,
  RefusedWrite,
  tidy,
  type Backend,
  type NewRecord,
  type RecordQuery,
  type SavedRecord,
  type StoredRecord,
  type StoredSummary,
} from './mcp.ts'

const config = configFor('https://ref.supabase.co/')
const ENDPOINT = 'https://ref.supabase.co/functions/v1/mcp'
const TOKEN = 'token-do-claude'
// 21:00 in Brasília on 8 December (00:00 UTC on the 9th).
const NOW = new Date('2026-12-09T00:00:00Z')
const SUMMARY = 'Hoje é terça-feira, 8 de dezembro de 2026; agora são 20:30.\n\n## Metas\n- Água: 3 L por dia.'

const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * A backend holding some summaries by day and some records by collection, answering only TOKEN, and
 * taking every record it is given. It reads the records as the database does: the day in the `date`
 * field or in the id, ordered by day and then by id.
 */
function backend(
  summaries: StoredSummary[] = [{ day: '2026-12-08', text: SUMMARY, builtAt: Date.parse('2026-12-08T23:30:00Z') }],
  records: Record<string, StoredRecord[]> = {},
) {
  return {
    user: vi.fn(async (token: string) => (token === TOKEN ? { id: 'user-a' } : undefined)),
    summary: vi.fn(async (_token: string, day: string) =>
      summaries.filter((s) => s.day <= day).sort((a, b) => b.day.localeCompare(a.day))[0],
    ),
    records: vi.fn(async (_token: string, query: RecordQuery) => {
      const day = (record: StoredRecord) => (query.day === 'date' ? String(record.data.date) : record.id)
      const rows = (records[query.collection] ?? [])
        .filter((record) => query.id === undefined || record.id === query.id)
        .filter((record) => (query.from === undefined || day(record) >= query.from) && (query.to === undefined || day(record) <= query.to))
        .sort((a, b) => order(day(a), day(b)) || order(a.id, b.id))
      return { rows: rows.slice(query.offset, query.offset + query.limit), ...(query.count && { total: rows.length }) }
    }),
    readsRecords: vi.fn(async (_token: string) => true),
    add: vi.fn(async (_token: string, _records: NewRecord[], _updatedAt: number) => true),
    save: vi.fn(async (_token: string, _record: SavedRecord, _updatedAt: number) => {}),
    update: vi.fn(async (_token: string, _record: SavedRecord, _updatedAt: number) => true),
    change: vi.fn(async (_token: string, _record: SavedRecord, _was: number, _deleted?: boolean) => true),
  } satisfies Backend
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

const rpc = (method: string, params?: unknown, id: number | string = 1) => ({ jsonrpc: '2.0', id, method, ...(params !== undefined && { params }) })

/** A JSON-RPC answer, with every field the tests read (each answer has only some of them). */
interface Answer {
  id: string | number | null
  error: { code: number; message: string }
  result: {
    protocolVersion: string
    instructions: string
    tools: { name: string }[]
    content: { type: string; text: string }[]
    isError?: boolean
  }
}

async function call(body: unknown, api: Backend = backend(), headers?: Record<string, string>) {
  const response = await handle(post(body, headers), config, api, () => NOW)
  const answer: unknown = response.status === 202 ? null : await response.json()
  return { response, body: answer as Answer }
}

const callTool = (args: unknown, api?: Backend) => call(rpc('tools/call', { name: 'resumo_do_dia', arguments: args }), api)

describe('sign-in', () => {
  it('serves the protected resource metadata without a token', async () => {
    const response = await handle(new Request(`${ENDPOINT}/.well-known/oauth-protected-resource`), config, backend())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      resource: ENDPOINT,
      authorization_servers: ['https://ref.supabase.co/auth/v1'],
      scopes_supported: ['email'],
      bearer_methods_supported: ['header'],
      resource_name: 'Fitness',
    })
  })

  it('answers a call without a token with 401 and where to sign in', async () => {
    const api = backend()
    const response = await handle(new Request(ENDPOINT, { method: 'POST', body: JSON.stringify(rpc('initialize')) }), config, api)
    expect(response.status).toBe(401)
    expect(response.headers.get('WWW-Authenticate')).toBe(
      `Bearer resource_metadata="${ENDPOINT}/.well-known/oauth-protected-resource", scope="email"`,
    )
    expect(api.user).not.toHaveBeenCalled()
  })

  it('answers a token Supabase Auth refuses with invalid_token, so Claude refreshes it', async () => {
    const { response } = await call(rpc('tools/list'), backend(), { Authorization: 'Bearer outro' })
    expect(response.status).toBe(401)
    expect(response.headers.get('WWW-Authenticate')).toMatch(/^Bearer error="invalid_token", .*resource_metadata="/)
  })

  it('says so when Supabase Auth cannot be reached, instead of asking for a new sign-in', async () => {
    const api = backend()
    api.user.mockRejectedValueOnce(new Error('offline'))
    const { response } = await call(rpc('tools/list'), api)
    expect(response.status).toBe(503)
  })

  it('answers the browser preflight', async () => {
    const response = await handle(new Request(ENDPOINT, { method: 'OPTIONS' }), config, backend())
    expect(response.status).toBe(204)
    expect(response.headers.get('Access-Control-Allow-Headers')).toContain('mcp-protocol-version')
  })
})

describe('MCP', () => {
  it('initializes with the version the client asked for, when known', async () => {
    const { response, body } = await call(rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-ai', version: '1' } }))
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('application/json')
    expect(body).toMatchObject({
      jsonrpc: '2.0',
      id: 1,
      result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fitness' } },
    })
    expect(body.result.instructions).toContain('resumo_do_dia')
    expect(body.result.instructions).toContain('ler_registros')
  })

  it('offers its newest version to a client asking for an unknown one', async () => {
    const { body } = await call(rpc('initialize', { protocolVersion: '2099-01-01' }))
    expect(body.result.protocolVersion).toBe(PROTOCOL_VERSIONS[0])
  })

  it('accepts notifications with 202 and no body', async () => {
    const { response } = await call({ jsonrpc: '2.0', method: 'notifications/initialized' })
    expect(response.status).toBe(202)
    expect(await response.text()).toBe('')
  })

  it('lists the tools: the summary and the records read-only, the logs as writes that destroy nothing', async () => {
    const { body } = await call(rpc('tools/list', {}, 'a'))
    expect(body.id).toBe('a')
    expect(body.result.tools.map((tool) => tool.name)).toEqual([
      'resumo_do_dia',
      'ler_registros',
      'ler_alimentos',
      'registrar_refeicao',
      'registrar_agua',
      'registrar_analise',
      'ler_agenda',
      'agendar_horario',
      'ler_fichas',
      'ler_exercicios',
      'salvar_ficha',
      'salvar_exercicio',
      'planejar_treino',
      'comentar_treino',
    ])
    expect(body.result.tools[0]).toMatchObject({
      name: 'resumo_do_dia',
      inputSchema: { type: 'object', properties: { data: { type: 'string' }, incluir_instrucoes: { type: 'boolean' } } },
      annotations: { readOnlyHint: true, destructiveHint: false },
    })
    expect(body.result.tools[1]).toMatchObject({
      inputSchema: { required: ['tabela'], properties: { tabela: { enum: TABLES }, pular: { type: 'integer' } } },
      annotations: { readOnlyHint: true, destructiveHint: false },
    })
    expect(body.result.tools[2]).toMatchObject({
      name: 'ler_alimentos',
      inputSchema: { properties: { busca: { type: 'string' } } },
      annotations: { readOnlyHint: true, destructiveHint: false },
    })
    expect(body.result.tools[3]).toMatchObject({
      inputSchema: {
        properties: { itens: { type: 'array' }, refeicao_salva: { type: 'string' }, refeicao: { enum: expect.arrayContaining(['almoco', 'jantar']) } },
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    })
    expect(body.result.tools[4]).toMatchObject({
      inputSchema: { required: ['ml'] },
      annotations: { readOnlyHint: false, destructiveHint: false },
    })
  })

  it('answers ping, and empty lists for what it does not offer', async () => {
    expect((await call(rpc('ping'))).body.result).toEqual({})
    expect((await call(rpc('prompts/list'))).body.result).toEqual({ prompts: [] })
    expect((await call(rpc('resources/list'))).body.result).toEqual({ resources: [] })
  })

  it('rejects unknown methods and tools, bad JSON and unknown protocol versions', async () => {
    expect((await call(rpc('sampling/createMessage'))).body.error.code).toBe(-32601)
    expect((await call(rpc('tools/call', { name: 'apagar_tudo' }))).body.error.code).toBe(-32602)
    const bad = await call('{"jsonrpc": "2.0", "id": 1,')
    expect(bad.response.status).toBe(400)
    expect(bad.body.error.code).toBe(-32700)
    expect((await call({ id: 1, method: 'ping' })).body.error.code).toBe(-32600)
    const version = await call(rpc('tools/list'), backend(), { 'MCP-Protocol-Version': '1999-01-01' })
    expect(version.response.status).toBe(400)
  })

  it('takes no GET stream, only POST', async () => {
    const response = await handle(new Request(ENDPOINT, { headers: { Authorization: `Bearer ${TOKEN}` } }), config, backend())
    expect(response.status).toBe(405)
  })

  it('answers a batch in order, leaving out the notifications', async () => {
    const { body } = await call([rpc('ping', undefined, 1), { jsonrpc: '2.0', method: 'notifications/initialized' }, rpc('tools/list', undefined, 2)])
    expect((body as unknown as Answer[]).map((item) => item.id)).toEqual([1, 2])
  })
})

describe('resumo_do_dia', () => {
  it('returns today’s summary in Brasília, exactly as "Copiar resumo" copies it', async () => {
    const api = backend()
    const { body } = await callTool({}, api)
    expect(api.summary).toHaveBeenCalledWith(TOKEN, '2026-12-08')
    expect(body.result.isError).toBeUndefined()
    const [about, summary] = body.result.content
    expect(summary).toEqual({ type: 'text', text: chatMessage(SUMMARY, false) })
    expect(about.text).toMatch(/^Resumo de 08\/12\/2026, montado pelo app às 20:30 \(horário de Brasília, há 30 min\)\./)
  })

  it('puts the app’s instructions before it when asked', async () => {
    const { body } = await callTool({ incluir_instrucoes: true })
    expect(body.result.content[1].text).toBe(chatMessage(SUMMARY, true))
    expect(body.result.content[1].text.startsWith(CHAT_INSTRUCTIONS)).toBe(true)
  })

  it('falls back to the last summary before the day asked, and says so', async () => {
    const api = backend([{ day: '2026-12-06', text: 'Resumo antigo', builtAt: Date.parse('2026-12-06T22:00:00Z') }])
    const today = (await callTool({}, api)).body.result
    expect(today.content[0].text).toMatch(/^O app ainda não salvou o resumo de hoje \(08\/12\/2026\)\. Este é o último antes dessa data, de 06\/12\/2026/)
    expect(today.content[1].text).toBe('Resumo antigo')
    const past = (await callTool({ data: '2026-12-07' }, api)).body.result
    expect(past.content[0].text).toMatch(/^Não há resumo salvo de 07\/12\/2026\. Este é o último antes dessa data, de 06\/12\/2026/)
  })

  it('reads a past day asked by date', async () => {
    const api = backend([
      { day: '2026-12-01', text: 'Dia 1', builtAt: Date.parse('2026-12-01T23:00:00Z') },
      { day: '2026-12-08', text: SUMMARY, builtAt: Date.parse('2026-12-08T23:30:00Z') },
    ])
    const { body } = await callTool({ data: '2026-12-01' }, api)
    expect(api.summary).toHaveBeenCalledWith(TOKEN, '2026-12-01')
    expect(body.result.content[1].text).toBe('Dia 1')
    expect(body.result.content[0].text).toContain('há 7 dias')
  })

  it('refuses a malformed day, a day that does not exist and one still ahead', async () => {
    for (const data of ['08/12/2026', '2026-02-30', 20261208]) {
      const { body } = await callTool({ data })
      expect(body.result.isError).toBe(true)
      expect(body.result.content[0].text).toContain('AAAA-MM-DD')
    }
    const ahead = (await callTool({ data: '2026-12-09' })).body.result
    expect(ahead.isError).toBe(true)
    expect(ahead.content[0].text).toContain('ainda não chegou')
  })

  it('says how to get a summary when the app never saved one', async () => {
    const { body } = await callTool({}, backend([]))
    expect(body.result.isError).toBe(true)
    expect(body.result.content[0].text).toContain('salva sozinho quando está aberto')
  })

  it('reports a failed read as a tool error, not a broken connection', async () => {
    const api = backend()
    api.summary.mockRejectedValueOnce(new Error('503'))
    const { response, body } = await callTool({}, api)
    expect(response.status).toBe(200)
    expect(body.result.isError).toBe(true)
  })
})

const read = (args: unknown, api: Backend = backend()) => call(rpc('tools/call', { name: 'ler_registros', arguments: args }), api)
/** A lunch logged on `date` at 12:40 in Brasília, with the tail the app's sums leave. */
const lunch = (id: string, date: string, more: Record<string, unknown> = {}): StoredRecord => ({
  id,
  data: { date, meal: 'lunch', time: Date.parse(`${date}T15:40:00Z`), foodId: 'quick', name: 'Arroz', grams: 150, nutrients: { kcal: 187.10000000000002, protein: 3.8 }, ...more },
})
/** The records an answer brings, one JSON per line. */
const rowsOf = (result: Answer['result']) =>
  (result.content[1]?.text ?? '').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>)
const firstLine = (result: Answer['result']) => result.content[0].text.split('\n')[0]

describe('ler_registros', () => {
  it('reads the table’s latest days by default, as Claude reads them, with the guide', async () => {
    const api = backend(undefined, { foodLogs: [lunch('a', '2026-12-01'), lunch('c', '2026-12-08'), lunch('b', '2026-12-02')] })
    const { body } = await read({ tabela: 'foodLogs' }, api)
    expect(api.records).toHaveBeenCalledWith(TOKEN, { collection: 'foodLogs', day: 'date', from: '2026-12-02', to: '2026-12-08', offset: 0, limit: 100, count: true })
    expect(body.result.isError).toBeUndefined()
    expect(firstLine(body.result)).toBe(`foodLogs (${GUIDE.foodLogs.label}), de 02/12/2026 a 08/12/2026: registros 1 a 2 de 2.`)
    expect(body.result.content[0].text).toContain(`\n\n${GUIDE_INTRO}\n\nGuia de foodLogs:\n${GUIDE.foodLogs.text}`)
    const meal = { meal: 'lunch', foodId: 'quick', name: 'Arroz', grams: 150, nutrients: { kcal: 187.1, protein: 3.8 } }
    expect(rowsOf(body.result)).toEqual([
      { id: 'b', date: '2026-12-02', time: '2026-12-02 12:40', ...meal },
      { id: 'c', date: '2026-12-08', time: '2026-12-08 12:40', ...meal },
    ])
    expect(api.readsRecords).not.toHaveBeenCalled()
  })

  it('reads the days asked, open at either end', async () => {
    const api = backend()
    const query = () => api.records.mock.lastCall?.[1]
    expect(firstLine((await read({ tabela: 'weights', de: '2026-11-01', ate: '2026-11-30' }, api)).body.result)).toMatch(/^weights \(pesagens\), de 01\/11\/2026 a 30\/11\/2026: /)
    expect(query()).toMatchObject({ from: '2026-11-01', to: '2026-11-30' })
    expect(firstLine((await read({ tabela: 'weights', de: '2026-12-01' }, api)).body.result)).toMatch(/, de 01\/12\/2026 em diante: /)
    expect(query()).toEqual({ collection: 'weights', day: 'date', from: '2026-12-01', offset: 0, limit: 100, count: true })
    expect(firstLine((await read({ tabela: 'foodLogs', de: '2026-12-07', ate: '2026-12-07' }, api)).body.result)).toMatch(/, de 07\/12\/2026: /)
    // Up to a day: the table's usual stretch before it, or all before it in a table read whole.
    expect(firstLine((await read({ tabela: 'weights', ate: '2026-11-30' }, api)).body.result)).toMatch(/, de 01\/11\/2026 a 30\/11\/2026: /)
    expect(firstLine((await read({ tabela: 'measurements', ate: '2026-11-30' }, api)).body.result)).toMatch(/^measurements \(medidas do corpo\), até 30\/11\/2026: /)
    expect(query()).toEqual({ collection: 'measurements', day: 'date', to: '2026-11-30', offset: 0, limit: 100, count: true })
    expect(firstLine((await read({ tabela: 'measurements' }, api)).body.result)).toBe('measurements (medidas do corpo): nenhum registro.')
    expect(query()).toEqual({ collection: 'measurements', day: 'date', offset: 0, limit: 100, count: true })
  })

  it('reads the days kept in the id, and a table with no day whole', async () => {
    const at = (iso: string) => Date.parse(iso)
    const night = {
      id: '2026-12-07',
      data: {
        sleep: { start: at('2026-12-07T02:10:00Z'), end: at('2026-12-07T09:45:00Z'), deepSec: 5400 },
        sleepStages: [{ start: at('2026-12-07T02:10:00Z'), end: at('2026-12-07T02:40:00Z'), stage: 'light' }],
        restingHr: 52,
      },
    }
    const api = backend(undefined, { dailyHealth: [night], exercises: [{ id: 'squat', data: { name: 'Agachamento' } }] })
    const health = await read({ tabela: 'dailyHealth' }, api)
    expect(api.records).toHaveBeenLastCalledWith(TOKEN, { collection: 'dailyHealth', day: 'id', from: '2026-11-25', to: '2026-12-08', offset: 0, limit: 100, count: true })
    expect(rowsOf(health.body.result)).toEqual([
      {
        id: '2026-12-07',
        sleep: { start: '2026-12-06 23:10', end: '2026-12-07 06:45', deepSec: 5400 },
        sleepStages: [{ start: '2026-12-06 23:10', end: '2026-12-06 23:40', stage: 'light' }],
        restingHr: 52,
      },
    ])
    const exercises = await read({ tabela: 'exercises', de: '2026-12-01' }, api)
    expect(api.records).toHaveBeenLastCalledWith(TOKEN, { collection: 'exercises', day: 'id', offset: 0, limit: 100, count: true })
    expect(exercises.body.result.content[0].text.split('\n').slice(0, 2)).toEqual([
      'exercises (exercícios de musculação): registros 1 a 1 de 1.',
      'Esta tabela não tem dia: vieram os registros sem filtro de data.',
    ])
    expect(rowsOf(exercises.body.result)).toEqual([{ id: 'squat', name: 'Agachamento' }])
  })

  it('reads one record by its id, and a run’s points one run at a time, the route only when asked', async () => {
    const run = { id: 'run-1', data: { date: '2026-12-06', type: 'running', start: Date.parse('2026-12-06T09:00:00Z'), distance: 10012.4, durationSec: 3000 } }
    const points = { id: 'run-1', data: { step: 5, hr: [120, 131.5, null], track: [[-23.55, -46.63], [-23.551, -46.631]] } }
    const api = backend(undefined, { activities: [run, { ...run, id: 'run-2' }], activityStreams: [points] })
    const one = await read({ tabela: 'activities', id: 'run-1', de: '2026-01-01' }, api)
    expect(api.records).toHaveBeenLastCalledWith(TOKEN, { collection: 'activities', day: 'date', id: 'run-1', offset: 0, limit: 100, count: true })
    expect(firstLine(one.body.result)).toBe('activities (corridas e outras atividades do relógio), id run-1: registros 1 a 1 de 1.')
    expect(rowsOf(one.body.result)).toEqual([{ id: 'run-1', date: '2026-12-06', type: 'running', start: '2026-12-06 06:00', distance: 10012.4, durationSec: 3000 }])

    const all = await read({ tabela: 'activityStreams' }, api)
    expect(all.body.result.isError).toBe(true)
    expect(all.body.result.content[0].text).toContain('mande o id da atividade')
    expect(rowsOf((await read({ tabela: 'activityStreams', id: 'run-1' }, api)).body.result)).toEqual([{ id: 'run-1', step: 5, hr: [120, 131.5, null] }])
    expect(rowsOf((await read({ tabela: 'activityStreams', id: 'run-1', trajeto: true }, api)).body.result)).toEqual([{ id: 'run-1', ...points.data }])
  })

  it('answers in pages of whole records, with the guide on the first only', async () => {
    // About 20 thousand characters each: two fit in a page.
    const long = (id: string, date: string) => lunch(id, date, { name: 'x'.repeat(20_000) })
    const api = backend(undefined, { foodLogs: [long('a', '2026-12-06'), long('b', '2026-12-07'), long('c', '2026-12-08')] })
    const first = (await read({ tabela: 'foodLogs' }, api)).body.result
    expect(first.content[0].text.split('\n').slice(0, 2)).toEqual([
      `foodLogs (${GUIDE.foodLogs.label}), de 02/12/2026 a 08/12/2026: registros 1 a 2 de 3.`,
      'Para continuar, chame de novo com tabela=foodLogs, de=2026-12-02, ate=2026-12-08 e pular=2.',
    ])
    expect(rowsOf(first).map((row) => row.id)).toEqual(['a', 'b'])
    const second = (await read({ tabela: 'foodLogs', de: '2026-12-02', ate: '2026-12-08', pular: 2 }, api)).body.result
    expect(second.content[0].text).toBe(`foodLogs (${GUIDE.foodLogs.label}), de 02/12/2026 a 08/12/2026: registros 3 a 3 de 3.`)
    expect(rowsOf(second).map((row) => row.id)).toEqual(['c'])
    const past = (await read({ tabela: 'foodLogs', de: '2026-12-02', ate: '2026-12-08', pular: 3 }, api)).body.result
    expect(past.content).toEqual([{ type: 'text', text: `foodLogs (${GUIDE.foodLogs.label}), de 02/12/2026 a 08/12/2026: nada depois desses.` }])
    expect(api.readsRecords).not.toHaveBeenCalled()
  })

  it('reads on past the database’s chunks, and brings a record bigger than a page alone', async () => {
    const weights = Array.from({ length: 250 }, (_, i) => ({ id: `w${String(i).padStart(3, '0')}`, data: { date: '2026-12-01', kg: 80 } }))
    const api = backend(undefined, { weights })
    const { body } = await read({ tabela: 'weights', de: '2026-12-01' }, api)
    // Counted once, on the first chunk.
    expect(api.records.mock.calls.map(([, query]) => [query.offset, query.count])).toEqual([[0, true], [100, false], [200, false]])
    expect(firstLine(body.result)).toBe('weights (pesagens), de 01/12/2026 em diante: registros 1 a 250 de 250.')
    expect(rowsOf(body.result)).toHaveLength(250)

    const huge = backend(undefined, { measurements: [{ id: 'm1', data: { date: '2026-12-01', note: 'x'.repeat(PAGE_CHARS) } }, { id: 'm2', data: { date: '2026-12-02' } }] })
    const alone = (await read({ tabela: 'measurements' }, huge)).body.result
    expect(rowsOf(alone).map((row) => row.id)).toEqual(['m1'])
    expect(alone.content[0].text.split('\n').slice(0, 2)).toEqual([
      'measurements (medidas do corpo): registros 1 a 1 de 2.',
      'Para continuar, chame de novo com tabela=measurements e pular=1.',
    ])
  })

  it('tells an empty stretch from records the database still hides', async () => {
    const api = backend()
    const empty = (await read({ tabela: 'weights' }, api)).body.result
    expect(empty.isError).toBeUndefined()
    expect(empty.content).toHaveLength(1)
    expect(firstLine(empty)).toBe('weights (pesagens), de 09/11/2026 a 08/12/2026: nenhum registro.')
    expect(api.readsRecords).toHaveBeenCalledWith(TOKEN)
    api.readsRecords.mockResolvedValueOnce(false)
    const hidden = (await read({ tabela: 'weights' }, api)).body.result
    expect(hidden.isError).toBe(true)
    expect(hidden.content[0].text).toContain('falta aplicar no Supabase o SQL do conector')
    // A probe that fails doesn't stand in the way.
    api.readsRecords.mockRejectedValueOnce(new Error('offline'))
    expect((await read({ tabela: 'weights' }, api)).body.result.isError).toBeUndefined()
    // Claude always read the summaries.
    api.readsRecords.mockClear()
    await read({ tabela: 'daySummaries' }, api)
    expect(api.readsRecords).not.toHaveBeenCalled()
  })

  it('refuses what it can’t read, and reads nothing', async () => {
    const api = backend()
    const wrong: [unknown, string][] = [
      [{}, 'A tabela é uma destas: weights, measurements'],
      [{ tabela: 'auth.users' }, 'A tabela é uma destas'],
      [{ tabela: 'toString' }, 'A tabela é uma destas'],
      [{ tabela: 'weights', de: '01/12/2026' }, 'AAAA-MM-DD'],
      [{ tabela: 'weights', ate: '2026-02-30' }, 'AAAA-MM-DD'],
      [{ tabela: 'weights', de: '2026-12-08', ate: '2026-12-01' }, 'O período começa (de, 08/12/2026) depois de acabar (ate, 01/12/2026).'],
      [{ tabela: 'weights', pular: -1 }, 'pular'],
      [{ tabela: 'weights', pular: 1.5 }, 'pular'],
      [{ tabela: 'weights', pular: '2' }, 'pular'],
      [{ tabela: 'weights', id: ' ' }, 'O id vai como texto'],
      [{ tabela: 'weights', id: 7 }, 'O id vai como texto'],
      [{ tabela: 'activityStreams', id: 'run-1', trajeto: 'sim' }, 'trajeto'],
    ]
    for (const [args, says] of wrong) {
      const { body } = await read(args, api)
      expect(body.result.isError, JSON.stringify(args)).toBe(true)
      expect(body.result.content[0].text, JSON.stringify(args)).toContain(says)
    }
    expect(api.records).not.toHaveBeenCalled()
  })

  it('reports a failed read as a tool error, not a broken connection', async () => {
    const api = backend()
    api.records.mockRejectedValueOnce(new Error('The database answered 500'))
    const { response, body } = await read({ tabela: 'weights' }, api)
    expect(response.status).toBe(200)
    expect(body.result.isError).toBe(true)
    expect(body.result.content[0].text).toContain('Não foi possível ler os registros')
  })

  it('writes the instants as day and time in Brasília, rounds the numbers and leaves the route out', () => {
    const at = Date.parse('2026-12-08T15:40:00Z')
    expect(
      tidy({ time: at, kg: 80.12349, reps: 10, sets: [{ startedAt: at, weight: 42.300000000000004 }], start: 3600, note: '1.23456', track: [[-23.5, -46.6]] }),
    ).toEqual({ time: '2026-12-08 12:40', kg: 80.123, reps: 10, sets: [{ startedAt: '2026-12-08 12:40', weight: 42.3 }], start: 3600, note: '1.23456' })
    expect(tidy({ track: [[-23.123456, -46.654321]] }, true)).toEqual({ track: [[-23.123456, -46.654321]] })
  })
})

const logTool = (name: string, args: unknown, api: Backend = backend()) => call(rpc('tools/call', { name, arguments: args }), api)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const RICE = { nome: 'Arroz branco cozido', gramas: 150, proteina: 3.8, carboidratos: 42.3, gorduras: 0.3 }
const BEANS = { nome: 'Feijão carioca', gramas: 100, kcal: 76, proteina: 4.8, carboidratos: 13.6, gorduras: 0.5, fibras: 8.5 }
/** The records the backend was given, call by call. */
const added = (api: ReturnType<typeof backend>) => api.add.mock.calls.map(([, records]) => records)

describe('registrar_refeicao', () => {
  it('logs each food in the meal of the hour, now, as the app’s quick entry does', async () => {
    const api = backend()
    const { body } = await logTool('registrar_refeicao', { itens: [RICE, BEANS] }, api)
    expect(body.result.isError).toBeUndefined()
    const [token, records, updatedAt] = api.add.mock.calls[0]
    expect([token, updatedAt]).toEqual([TOKEN, NOW.getTime()])
    const log = { date: '2026-12-08', meal: 'dinner', time: NOW.getTime(), foodId: 'quick' }
    expect(records).toEqual([
      {
        collection: 'foodLogs',
        id: expect.stringMatching(UUID),
        data: { ...log, name: 'Arroz branco cozido', grams: 150, nutrients: { kcal: 187.1, protein: 3.8, carbs: 42.3, fat: 0.3 } },
      },
      {
        collection: 'foodLogs',
        id: expect.stringMatching(UUID),
        data: { ...log, name: 'Feijão carioca', grams: 100, nutrients: { kcal: 76, protein: 4.8, carbs: 13.6, fat: 0.5, fiber: 8.5 } },
      },
    ])
    expect(body.result.content[0].text.split('\n').slice(0, 4)).toEqual([
      'Registrado no app, em Jantar de hoje (08/12/2026), às 21:00:',
      '- Arroz branco cozido: 150 g, 187 kcal',
      '- Feijão carioca: 100 g, 76 kcal',
      'Total: 263 kcal, 8,6 g de proteína, 55,9 g de carboidratos e 0,8 g de gorduras.',
    ])
    expect(body.result.content[0].text).toContain('em Alimentação')
  })

  it('puts a meal said without the time at its usual time once that has passed, or now', async () => {
    const api = backend()
    const lunch = await logTool('registrar_refeicao', { itens: [RICE], refeicao: 'almoco' }, api)
    const supper = await logTool('registrar_refeicao', { itens: [RICE], refeicao: 'ceia' }, api)
    const [[lunchLog], [supperLog]] = added(api)
    expect(lunchLog.data).toMatchObject({ meal: 'lunch', time: Date.parse('2026-12-08T15:30:00Z') })
    expect(lunch.body.result.content[0].text).toMatch(/^Registrado no app, em Almoço de hoje \(08\/12\/2026\), às 12:30:/)
    // Supper's usual 22:30 hasn't come yet at 21:00.
    expect(supperLog.data).toMatchObject({ meal: 'supper', time: NOW.getTime() })
    expect(supper.body.result.content[0].text).toMatch(/em Ceia de hoje \(08\/12\/2026\), às 21:00:/)
  })

  it('logs a past day at the time given, or at the meal’s usual time', async () => {
    const api = backend()
    const breakfast = await logTool('registrar_refeicao', { itens: [RICE], data: '2026-12-07', refeicao: 'cafe_da_manha' }, api)
    const timed = await logTool('registrar_refeicao', { itens: [RICE], data: '2026-12-01', hora: '13:15' }, api)
    const [[breakfastLog], [timedLog]] = added(api)
    expect(breakfastLog.data).toMatchObject({ date: '2026-12-07', meal: 'breakfast', time: Date.parse('2026-12-07T11:00:00Z') })
    expect(breakfast.body.result.content[0].text).toMatch(/em Café da manhã de ontem \(07\/12\/2026\), às 08:00:/)
    expect(timedLog.data).toMatchObject({ date: '2026-12-01', meal: 'lunch', time: Date.parse('2026-12-01T16:15:00Z') })
    expect(timed.body.result.content[0].text).toMatch(/em Almoço de 01\/12\/2026, às 13:15:/)
  })

  it('gives the same call the same ids, and says so when it was there already', async () => {
    const api = backend()
    const args = { itens: [RICE, BEANS], hora: '12:40' }
    await logTool('registrar_refeicao', args, api)
    api.add.mockResolvedValueOnce(false)
    const again = await logTool('registrar_refeicao', args, api)
    await logTool('registrar_refeicao', { ...args, itens: [RICE, { ...BEANS, gramas: 120 }] }, api)
    const [first, second, third] = added(api).map((records) => records.map((record) => record.id))
    expect(second).toEqual(first)
    expect(third[0]).toBe(first[0])
    expect(third[1]).not.toBe(first[1])
    expect(new Set(first).size).toBe(2)
    expect(again.body.result.isError).toBeUndefined()
    expect(again.body.result.content[0].text).toMatch(/^Nada mudou: o app já tinha um registro igual a este, no mesmo minuto, em Almoço/)
    // A second helping in the same minute gets logged a minute later.
    expect(again.body.result.content[0].text).toContain('Se ele comeu isso de novo, registre outra vez com a hora um minuto depois.')
  })

  it('refuses what doesn’t make a meal, and writes nothing', async () => {
    const api = backend()
    const wrong: unknown[] = [
      {},
      { itens: [] },
      { itens: Array.from({ length: 31 }, () => RICE) },
      { itens: [RICE], refeicao: 'brunch' },
      { itens: [RICE], refeicao: 'toString' },
      { itens: [RICE], data: '2026-12-09' },
      { itens: [RICE], data: '2026-11-07' },
      { itens: [RICE], data: '08/12/2026' },
      { itens: [RICE], hora: '24:00' },
      { itens: [RICE], hora: '7:30' },
      { itens: [{ ...RICE, nome: ' ' }] },
      { itens: [{ ...RICE, nome: 'x'.repeat(81) }] },
      { itens: [{ ...RICE, gramas: 0 }] },
      { itens: [{ ...RICE, gramas: 5001 }] },
      { itens: [{ ...RICE, gramas: '150' }] },
      { itens: [{ nome: 'Arroz', gramas: 150, proteina: 3, carboidratos: 40 }] },
      { itens: [{ ...RICE, proteina: -1 }] },
      { itens: [{ ...RICE, fibras: Number.NaN }] },
      { itens: [{ ...RICE, kcal: 'muito' }] },
      // More macros than food, and more energy than pure fat.
      { itens: [{ nome: 'Whey', gramas: 30, proteina: 80, carboidratos: 3, gorduras: 2 }] },
      { itens: [{ ...RICE, kcal: 2000 }] },
    ]
    for (const args of wrong) {
      const { body } = await logTool('registrar_refeicao', args, api)
      expect(body.result.isError, JSON.stringify(args)).toBe(true)
    }
    expect(api.add).not.toHaveBeenCalled()
    // The edges that do make one: 30 days back, 23:59, oil (all fat).
    for (const args of [{ itens: [RICE], data: '2026-11-08' }, { itens: [RICE], hora: '23:59' }, { itens: [{ nome: 'Azeite', gramas: 13, kcal: 117, proteina: 0, carboidratos: 0, gorduras: 13 }] }]) {
      expect((await logTool('registrar_refeicao', args, api)).body.result.isError, JSON.stringify(args)).toBeUndefined()
    }
  })

  it('says what to do when the database refuses the write, or fails', async () => {
    const api = backend()
    api.add.mockRejectedValueOnce(new RefusedWrite('new row violates row-level security policy'))
    const refused = await logTool('registrar_refeicao', { itens: [RICE] }, api)
    expect(refused.body.result).toMatchObject({ isError: true })
    expect(refused.body.result.content[0].text).toContain('falta aplicar no Supabase o SQL')
    api.add.mockRejectedValueOnce(new Error('The database answered 502'))
    const failed = await logTool('registrar_refeicao', { itens: [RICE] }, api)
    expect(failed.body.result).toMatchObject({ isError: true })
    expect(failed.body.result.content[0].text).toContain('com a data 2026-12-08 e a hora 21:00')
  })
})

describe('registrar_agua', () => {
  it('logs the water now, in whole ml', async () => {
    const api = backend()
    const { body } = await logTool('registrar_agua', { ml: 500.4 }, api)
    expect(added(api)).toEqual([[{ collection: 'waterLogs', id: expect.stringMatching(UUID), data: { date: '2026-12-08', time: NOW.getTime(), ml: 500 } }]])
    expect(body.result.content[0].text).toMatch(/^Registrado no app: 500 ml de água hoje \(08\/12\/2026\), às 21:00\.\n/)
    expect(body.result.content[0].text).toContain('em Água')
  })

  it('logs a past day at noon, unless told the time', async () => {
    const api = backend()
    const { body } = await logTool('registrar_agua', { ml: 1500, data: '2026-12-07' }, api)
    await logTool('registrar_agua', { ml: 300, data: '2026-12-07', hora: '07:05' }, api)
    const [[noon], [morning]] = added(api)
    expect(noon.data).toEqual({ date: '2026-12-07', time: Date.parse('2026-12-07T15:00:00Z'), ml: 1500 })
    expect(morning.data).toEqual({ date: '2026-12-07', time: Date.parse('2026-12-07T10:05:00Z'), ml: 300 })
    expect(body.result.content[0].text).toMatch(/^Registrado no app: 1\.500 ml de água ontem \(07\/12\/2026\), às 12:00\./)
  })

  it('gives the same glass the same id, and says how to log a second one in the same minute', async () => {
    const api = backend()
    await logTool('registrar_agua', { ml: 250 }, api)
    api.add.mockResolvedValueOnce(false)
    const { body } = await logTool('registrar_agua', { ml: 250 }, api)
    const [[first], [second]] = added(api)
    expect(second.id).toBe(first.id)
    expect(body.result.isError).toBeUndefined()
    expect(body.result.content[0].text.split('\n').slice(0, 2)).toEqual([
      'Nada mudou: o app já tinha um registro igual a este, no mesmo minuto: 250 ml de água hoje (08/12/2026), às 21:00.',
      'Se ele bebeu de novo, registre outra vez com a hora um minuto depois.',
    ])
  })

  it('refuses an amount that isn’t one, and writes nothing', async () => {
    const api = backend()
    for (const args of [{}, { ml: 0 }, { ml: 0.2 }, { ml: 5001 }, { ml: '500' }, { ml: 500, data: '2026-12-09' }, { ml: 500, hora: 'já' }]) {
      const { body } = await logTool('registrar_agua', args, api)
      expect(body.result.isError, JSON.stringify(args)).toBe(true)
    }
    expect(api.add).not.toHaveBeenCalled()
  })
})

describe('registrar_analise', () => {
  const TEXT = 'Dia bom: dormiu 7 h e o HRV voltou à faixa normal.\n\n- Manter o leve de amanhã.'

  it('saves the analysis of today, the day as its id, stamped now', async () => {
    const api = backend()
    const { body } = await logTool('registrar_analise', { texto: `  ${TEXT.replace(/\n/g, '\r\n')}\n` }, api)
    expect(body.result.isError).toBeUndefined()
    expect(api.save.mock.calls).toEqual([
      [TOKEN, { collection: 'claudeAnalyses', id: '2026-12-08', data: { text: TEXT, createdAt: NOW.getTime() } }, NOW.getTime()],
    ])
    expect(body.result.content[0].text.split('\n')[0]).toBe('Análise de hoje (08/12/2026) salva no app.')
    expect(body.result.content[0].text).toContain('em Análise do dia')
  })

  it('saves a past day, and says when it took the place of the day’s analysis', async () => {
    const api = backend(undefined, { claudeAnalyses: [{ id: '2026-12-07', data: { text: 'A primeira', createdAt: 1 } }] })
    const { body } = await logTool('registrar_analise', { texto: TEXT, data: '2026-12-07' }, api)
    expect(api.save.mock.calls[0][1]).toEqual({ collection: 'claudeAnalyses', id: '2026-12-07', data: { text: TEXT, createdAt: NOW.getTime() } })
    expect(body.result.content[0].text.split('\n')[0]).toBe('Análise de ontem (07/12/2026) salva no app, no lugar da que já estava salva nesse dia.')
  })

  it('still saves when it can’t tell whether there was one', async () => {
    const api = backend()
    api.records.mockRejectedValueOnce(new Error('down'))
    const { body } = await logTool('registrar_analise', { texto: TEXT }, api)
    expect(body.result.isError).toBeUndefined()
    expect(api.save).toHaveBeenCalledTimes(1)
  })

  it('refuses a text or a day that isn’t one, and saves nothing', async () => {
    const api = backend()
    for (const args of [{}, { texto: '' }, { texto: '   ' }, { texto: 3 }, { texto: 'x'.repeat(12_001) }, { texto: TEXT, data: '2026-12-09' }, { texto: TEXT, data: '2026-11-07' }, { texto: TEXT, data: 'hoje' }]) {
      const { body } = await logTool('registrar_analise', args, api)
      expect(body.result.isError, JSON.stringify(args).slice(0, 60)).toBe(true)
    }
    expect(api.save).not.toHaveBeenCalled()
  })

  it('says what is missing when the database refuses the save, and to try again on another error', async () => {
    const api = backend()
    api.save.mockRejectedValueOnce(new RefusedWrite('row-level security'))
    const refused = await logTool('registrar_analise', { texto: TEXT }, api)
    expect(refused.body.result.isError).toBe(true)
    expect(refused.body.result.content[0].text).toContain('falta aplicar no Supabase o SQL')
    api.save.mockRejectedValueOnce(new Error('The database answered 502'))
    const failed = await logTool('registrar_analise', { texto: TEXT }, api)
    expect(failed.body.result.content[0].text).toMatch(/^Não foi possível salvar/)
  })
})

describe('ler_agenda and agendar_horario', () => {
  // NOW is Tuesday, 8 December, 21:00 in Brasília.
  const BUILT = Date.parse('2026-12-08T11:00:00Z') // 08:00 in Brasília
  const RUN = 'event-t:10/12 qui - corrida intervalado|2026-12-10'
  const GYM = 'plan-p1'
  const day10 = {
    id: '2026-12-10',
    data: {
      date: '2026-12-10',
      builtAt: BUILT,
      items: [
        { key: GYM, kind: 'gym', title: 'Push', status: 'planned', time: '12:30' },
        { key: RUN, kind: 'run', title: 'Corrida Intervalado', status: 'planned' },
      ],
    },
  }
  const day08 = {
    id: '2026-12-08',
    data: { date: '2026-12-08', builtAt: BUILT, items: [{ key: 'activity-a1', kind: 'run', title: 'Corrida', status: 'done', time: '08:05' }] },
  }
  const records = () => ({
    taskAgenda: [day08, day10],
    workoutPlans: [{ id: 'p1', data: { date: '2026-12-10', templateId: 'push', time: '12:30' }, updatedAt: 1 }],
    eventTimes: [] as StoredRecord[],
  })

  it('reads the published agenda day by day, with each workout’s key and how old it is', async () => {
    const { body } = await logTool('ler_agenda', { de: '2026-12-08', ate: '2026-12-11' }, backend(undefined, records()))
    const text = body.result.content[0].text
    expect(text).toContain('Agenda de treinos de 08/12/2026 a 11/12/2026, como o app a publicou (dias montados desde 08/12/2026 às 08:00')
    expect(text).toContain('terça, 08/12/2026 (hoje):\n- 08:05, corrida: Corrida (feito). treino=activity-a1')
    expect(text).toContain('quarta, 09/12/2026: sem agenda publicada.')
    // Earlier times first, the ones without a time last.
    expect(text).toContain(`quinta, 10/12/2026:\n- 12:30, musculação: Push (planejado). treino=${GYM}\n- sem hora, corrida: Corrida Intervalado (planejado). treino=${RUN}`)
  })

  it('says when the app hasn’t published the agenda, and reads today and the next week by default', async () => {
    const api = backend(undefined, {})
    const { body } = await logTool('ler_agenda', {}, api)
    expect(body.result.content[0].text).toMatch(/^A agenda de treinos de 08\/12\/2026 a 15\/12\/2026 não está no servidor/)
    expect(api.records.mock.calls[0][1]).toMatchObject({ collection: 'taskAgenda', day: 'id', from: '2026-12-08', to: '2026-12-15' })
  })

  it('sets a coach’s run time in eventTimes, as the app does, and on the published day', async () => {
    const api = backend(undefined, records())
    const { body } = await logTool('agendar_horario', { data: '2026-12-10', treino: RUN, horario: '08:00' }, api)
    expect(body.result.isError).toBeUndefined()
    expect(api.save.mock.calls).toEqual([
      [TOKEN, { collection: 'eventTimes', id: 't:10/12 qui - corrida intervalado|2026-12-10', data: { date: '2026-12-10', time: '08:00' } }, NOW.getTime()],
    ])
    expect(api.update.mock.calls).toEqual([
      [
        TOKEN,
        {
          collection: 'taskAgenda',
          id: '2026-12-10',
          data: {
            date: '2026-12-10',
            builtAt: BUILT,
            items: [
              { key: RUN, kind: 'run', title: 'Corrida Intervalado', status: 'planned', time: '08:00' },
              { key: GYM, kind: 'gym', title: 'Push', status: 'planned', time: '12:30' },
            ],
          },
        },
        NOW.getTime(),
      ],
    ])
    expect(body.result.content[0].text).toMatch(/^Treino corrida "Corrida Intervalado" de quinta, 10\/12\/2026 marcado para 08:00 no app\./)
  })

  it('keeps a hidden workout hidden, and takes a time off', async () => {
    const data = records()
    data.eventTimes = [{ id: 't:10/12 qui - corrida intervalado|2026-12-10', data: { date: '2026-12-10', time: '07:00', hidden: true } }]
    const api = backend(undefined, data)
    await logTool('agendar_horario', { data: '2026-12-10', treino: RUN, horario: '' }, api)
    expect(api.save.mock.calls[0][1].data).toEqual({ date: '2026-12-10', hidden: true })
  })

  it('changes a gym plan’s time in its own row, keeping the rest', async () => {
    const api = backend(undefined, records())
    const { body } = await logTool('agendar_horario', { data: '2026-12-10', treino: GYM, horario: '18:00' }, api)
    expect(api.save).not.toHaveBeenCalled()
    // Over the version it was read at, so an edit waiting on the phone still wins.
    expect(api.change.mock.calls).toEqual([
      [TOKEN, { collection: 'workoutPlans', id: 'p1', data: { date: '2026-12-10', templateId: 'push', time: '18:00' } }, 1, false],
    ])
    expect(api.update.mock.calls.map(([, record]) => record.collection)).toEqual(['taskAgenda'])
    expect(body.result.content[0].text).toContain('marcado para 18:00 no app (antes, 12:30)')
  })

  it('says the plan’s change was refused when the database hides the row from the token', async () => {
    const api = backend(undefined, records())
    api.change.mockResolvedValueOnce(false)
    const { body } = await logTool('agendar_horario', { data: '2026-12-10', treino: GYM, horario: '18:00' }, api)
    expect(body.result.isError).toBe(true)
    expect(body.result.content[0].text).toContain('falta aplicar no Supabase o SQL')
  })

  it('still sets the time when the published day can’t be changed, and says when NoneTask will show it', async () => {
    const api = backend(undefined, records())
    api.update.mockRejectedValueOnce(new Error('down'))
    const { body } = await logTool('agendar_horario', { data: '2026-12-10', treino: RUN, horario: '08:00' }, api)
    expect(body.result.isError).toBeUndefined()
    expect(body.result.content[0].text).toContain('mostra a mudança quando o app for aberto')
  })

  it('refuses what has no time to set, past days, unknown keys and bad times, writing nothing', async () => {
    const data = records()
    data.taskAgenda.push({
      id: '2026-12-12',
      data: {
        date: '2026-12-12',
        builtAt: BUILT,
        items: [
          { key: 'race-r1', kind: 'run', title: 'Rústica', status: 'planned', time: '07:00' },
          { key: 'plan-walk-2026-12-12', kind: 'walk', title: 'Caminhada', status: 'planned' },
        ],
      },
    })
    const api = backend(undefined, data)
    const cases: [object, RegExp][] = [
      [{ data: '2026-12-08', treino: 'activity-a1', horario: '09:00' }, /já foi feito/],
      [{ data: '2026-12-07', treino: RUN, horario: '09:00' }, /já passou/],
      [{ data: '2027-02-01', treino: RUN, horario: '09:00' }, /até 28 dias/],
      [{ data: '2026-12-10', treino: 'event-outro', horario: '09:00' }, /Não há esse treino.*Corrida Intervalado \(treino=/],
      [{ data: '2026-12-09', treino: RUN, horario: '09:00' }, /não está no servidor/],
      [{ data: '2026-12-10', treino: RUN, horario: '25:00' }, /HH:MM/],
      [{ data: '2026-12-10', horario: '09:00' }, /chave do treino/],
      [{ data: '2026-12-12', treino: 'race-r1', horario: '06:30' }, /largada/],
      [{ data: '2026-12-12', treino: 'plan-walk-2026-12-12', horario: '06:30' }, /rotina semanal/],
    ]
    for (const [args, message] of cases) {
      const { body } = await logTool('agendar_horario', args, api)
      expect(body.result.isError, JSON.stringify(args)).toBe(true)
      expect(body.result.content[0].text).toMatch(message)
    }
    expect(api.save).not.toHaveBeenCalled()
    expect(api.update).not.toHaveBeenCalled()
  })

  it('says what is missing when the database refuses the time', async () => {
    const api = backend(undefined, records())
    api.save.mockRejectedValueOnce(new RefusedWrite('row-level security'))
    const { body } = await logTool('agendar_horario', { data: '2026-12-10', treino: RUN, horario: '08:00' }, api)
    expect(body.result.content[0].text).toContain('falta aplicar no Supabase o SQL que deixa o Claude marcar horários de treino')
    expect(api.update).not.toHaveBeenCalled()
  })
})

describe('dates', () => {
  it('takes the day in Brasília, not in UTC', () => {
    expect(dayIn(new Date('2026-12-09T02:59:00Z'))).toBe('2026-12-08')
    expect(dayIn(new Date('2026-12-09T03:00:00Z'))).toBe('2026-12-09')
  })

  it('knows a real day', () => {
    expect(isDayKey('2028-02-29')).toBe(true)
    expect(isDayKey('2026-02-29')).toBe(false)
    expect(isDayKey('2026-12-8')).toBe(false)
    expect(isDayKey('2026-13-01')).toBe(false)
  })

  it('says the summary was built on another day when it was', () => {
    // Built at 00:10 of the 9th in Brasília (a device in another time zone), for the 8th.
    const text = aboutSummary({ day: '2026-12-08', text: '', builtAt: Date.parse('2026-12-09T03:10:00Z') }, '2026-12-08', '2026-12-09', new Date('2026-12-09T04:10:00Z'))
    expect(text).toMatch(/^Resumo de 08\/12\/2026, montado pelo app às 00:10 de 09\/12\/2026 \(horário de Brasília, há 1 h\)\./)
  })
})

describe('ler_alimentos and registrar_refeicao from the user’s foods', () => {
  // NOW is Tuesday, 8 December, 21:00 in Brasília.
  const WHEY = {
    id: 'f-whey',
    data: { name: 'Whey Growth', per100: { kcal: 400, protein: 80, carbs: 8, fat: 6 }, portions: [{ label: '1 scoop', grams: 30 }], source: 'openfoodfacts' },
  }
  const BAR = { id: 'f-bar', data: { name: 'Barra de proteína', per100: { kcal: 190, protein: 15, carbs: 20, fat: 6 }, unit: 'portion', source: 'health-connect' } }
  const MY_RICE = { id: 'f-rice', data: { name: 'Arroz da casa', per100: { kcal: 130, protein: 2.5, carbs: 28, fat: 1 }, basedOn: 'taco:3', source: 'custom' } }
  const BREAKFAST = {
    id: 'm-cafe',
    data: {
      name: 'Café de sempre',
      items: [
        { foodId: 'taco:53', name: 'Pão, trigo, francês', grams: 50, nutrients: { kcal: 150, protein: 4, carbs: 29.3, fat: 1.6 } },
        { foodId: 'f-whey', name: 'Whey Growth', grams: 30, portion: { label: '1 scoop', grams: 30 }, nutrients: { kcal: 120, protein: 24, carbs: 2.4, fat: 1.8 } },
      ],
    },
  }
  const records = () => ({
    foods: [WHEY, BAR, MY_RICE],
    savedMeals: [BREAKFAST],
    foodPrefs: [
      { id: 'f-whey', data: { favorite: 1, lastGrams: 45, lastUsedAt: 1, emoji: '🥤' } },
      { id: 'taco:488', data: { favorite: 0, lastGrams: 100, lastUsedAt: 2 } },
    ],
  })

  it('lists the saved meals, the favorites and the recent foods, with the ids to log them', async () => {
    const { body } = await logTool('ler_alimentos', {}, backend(undefined, records()))
    const text = body.result.content[0].text
    expect(text).toContain('Refeições salvas:\n- Café de sempre: refeicao_salva=m-cafe. 270 kcal: Pão, trigo, francês 50 g, Whey Growth 30 g')
    expect(text).toContain('Favoritos (★):\n- Whey Growth ★: alimento=f-whey. 400 kcal em 100 g (P 80, C 8, G 6). Porções: 1 scoop 30 g. Última vez: 45 g')
    expect(text).toContain('Usados há pouco:\n- Ovo, de galinha, inteiro, cozido/10minutos: alimento=taco:488.')
  })

  it('searches the user’s foods and TACO, without the TACO foods the user replaced', async () => {
    const { body } = await logTool('ler_alimentos', { busca: 'arroz cozido' }, backend(undefined, records()))
    const text = body.result.content[0].text
    expect(text).toContain('alimento=taco:1')
    expect(text).not.toContain('alimento=taco:3.')
    const { body: mine } = await logTool('ler_alimentos', { busca: 'arroz da casa' }, backend(undefined, records()))
    expect(mine.result.content[0].text).toContain('- Arroz da casa: alimento=f-rice. 130 kcal em 100 g')
    const { body: meal } = await logTool('ler_alimentos', { busca: 'cafe' }, backend(undefined, records()))
    expect(meal.result.content[0].text).toContain('refeicao_salva=m-cafe')
  })

  it('logs a saved meal as it is, by its id or its name, as the app does', async () => {
    for (const asked of ['m-cafe', 'café de sempre']) {
      const api = backend(undefined, records())
      const { body } = await logTool('registrar_refeicao', { refeicao_salva: asked, refeicao: 'cafe_da_manha', hora: '07:30' }, api)
      expect(body.result.isError).toBeUndefined()
      const added = api.add.mock.calls[0][1]
      expect(added.map((record) => record.data)).toEqual([
        expect.objectContaining({ foodId: 'taco:53', name: 'Pão, trigo, francês', grams: 50, meal: 'breakfast', nutrients: BREAKFAST.data.items[0].nutrients }),
        expect.objectContaining({ foodId: 'f-whey', grams: 30, portion: { label: '1 scoop', grams: 30 }, nutrients: BREAKFAST.data.items[1].nutrients }),
      ])
      // A saved meal doesn't change the foods' last amounts, as in the app.
      expect(api.save).not.toHaveBeenCalled()
    }
  })

  it('logs the user’s foods with their own values: grams, portions, or the amount of last time', async () => {
    const api = backend(undefined, records())
    const { body } = await logTool(
      'registrar_refeicao',
      {
        refeicao: 'lanche_da_tarde',
        itens: [
          { alimento: 'f-whey' },
          { alimento: 'f-whey', porcoes: 2 },
          { alimento: 'taco:53', gramas: 50 },
          { alimento: 'f-bar', porcoes: 1 },
          { nome: 'Banana', gramas: 100, proteina: 1.4, carboidratos: 23.8, gorduras: 0.1 },
        ],
      },
      api,
    )
    expect(body.result.isError).toBeUndefined()
    const [last, twoScoops, bread, bar, banana] = api.add.mock.calls[0][1].map((record) => record.data)
    expect(last).toMatchObject({ foodId: 'f-whey', name: 'Whey Growth', grams: 45, portion: { label: '1 scoop', grams: 30 }, nutrients: { kcal: 180, protein: 36 } })
    expect(twoScoops).toMatchObject({ grams: 60, nutrients: { kcal: 240 } })
    expect(bread).toMatchObject({ foodId: 'taco:53', name: 'Pão, trigo, francês', grams: 50, nutrients: { kcal: 150, protein: 4 } })
    expect((bread.nutrients as { fiber: number }).fiber).toBeCloseTo(1.15)
    expect(bar).toMatchObject({ foodId: 'f-bar', grams: 1, unit: 'portion', nutrients: { kcal: 190 } })
    expect(banana).toMatchObject({ foodId: 'quick', name: 'Banana', grams: 100 })
    expect(body.result.content[0].text).toContain('- Barra de proteína: 1 porção, 190 kcal')
    // The foods remember the amount, keeping their other preferences.
    const saved = api.save.mock.calls.map(([, record]) => record)
    expect(saved).toEqual(
      expect.arrayContaining([
        { collection: 'foodPrefs', id: 'f-whey', data: { favorite: 1, lastGrams: 60, lastUsedAt: NOW.getTime(), emoji: '🥤' } },
        { collection: 'foodPrefs', id: 'taco:53', data: { favorite: 0, lastGrams: 50, lastUsedAt: NOW.getTime() } },
        { collection: 'foodPrefs', id: 'f-bar', data: { favorite: 0, lastGrams: 1, lastUsedAt: NOW.getTime() } },
      ]),
    )
    expect(saved).toHaveLength(3)
  })

  it('still logs when the last amounts can’t be saved yet, and says what is missing', async () => {
    const api = backend(undefined, records())
    api.save.mockRejectedValue(new RefusedWrite('42501'))
    const { body } = await logTool('registrar_refeicao', { itens: [{ alimento: 'taco:53', gramas: 50 }] }, api)
    expect(body.result.isError).toBeUndefined()
    expect(api.add).toHaveBeenCalledTimes(1)
    expect(body.result.content[0].text).toContain('falta aplicar no Supabase o SQL')
  })

  it('refuses what doesn’t fit the user’s foods', async () => {
    const cases: [unknown, string][] = [
      [{ itens: [{ alimento: 'taco:999999' }] }, 'Não há alimento taco:999999 no app'],
      [{ itens: [{ alimento: 'taco:3' }] }, 'Não há alimento taco:3 no app'],
      [{ refeicao_salva: 'almoço de domingo' }, 'Não há refeição salva "almoço de domingo"'],
      [{ itens: [{ alimento: 'taco:53', porcoes: 2 }] }, 'não tem porção no app'],
      [{ itens: [{ alimento: 'f-bar', gramas: 40 }] }, 'é medido em porções'],
      [{ itens: [{ alimento: 'f-whey', gramas: 30, porcoes: 1 }] }, 'não os dois'],
      [{ itens: [{ nome: 'Banana', porcoes: 1 }] }, 'Porções só valem com um alimento do app'],
      [{}, 'ou uma refeicao_salva'],
    ]
    for (const [args, message] of cases) {
      const api = backend(undefined, records())
      const { body } = await logTool('registrar_refeicao', args, api)
      expect(body.result.isError, message).toBe(true)
      expect(body.result.content[0].text).toContain(message)
      expect(api.add).not.toHaveBeenCalled()
    }
  })

  it('reads nothing from the app for a meal Claude estimated', async () => {
    const api = backend(undefined, records())
    await logTool('registrar_refeicao', { itens: [RICE] }, api)
    expect(api.records).not.toHaveBeenCalled()
  })
})
