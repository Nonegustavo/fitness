import { describe, expect, it, vi } from 'vitest'
import { CHAT_INSTRUCTIONS, chatMessage } from '../../../src/features/analysis/chatPrompt.ts'
import { aboutSummary, configFor, dayIn, handle, isDayKey, PROTOCOL_VERSIONS, type Backend, type StoredSummary } from './mcp.ts'

const config = configFor('https://ref.supabase.co/')
const ENDPOINT = 'https://ref.supabase.co/functions/v1/mcp'
const TOKEN = 'token-do-claude'
// 21:00 in Brasília on 8 December (00:00 UTC on the 9th).
const NOW = new Date('2026-12-09T00:00:00Z')
const SUMMARY = 'Hoje é terça-feira, 8 de dezembro de 2026; agora são 20:30.\n\n## Metas\n- Água: 3 L por dia.'

/** A backend holding some summaries by day, and answering only TOKEN. */
function backend(summaries: StoredSummary[] = [{ day: '2026-12-08', text: SUMMARY, builtAt: Date.parse('2026-12-08T23:30:00Z') }]) {
  return {
    user: vi.fn(async (token: string) => (token === TOKEN ? { id: 'user-a' } : undefined)),
    summary: vi.fn(async (_token: string, day: string) =>
      summaries.filter((s) => s.day <= day).sort((a, b) => b.day.localeCompare(a.day))[0],
    ),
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

  it('lists the tool, read-only', async () => {
    const { body } = await call(rpc('tools/list', {}, 'a'))
    expect(body.id).toBe('a')
    expect(body.result.tools).toHaveLength(1)
    expect(body.result.tools[0]).toMatchObject({
      name: 'resumo_do_dia',
      inputSchema: { type: 'object', properties: { data: { type: 'string' }, incluir_instrucoes: { type: 'boolean' } } },
      annotations: { readOnlyHint: true, destructiveHint: false },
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

describe('dates', () => {
  it('takes the day in Brasília, not in UTC', () => {
    expect(dayIn(new Date('2026-12-09T02:59:00Z'))).toBe('2026-12-08')
    expect(dayIn(new Date('2026-12-09T03:00:00Z'))).toBe('2026-12-09')
  })

  it('knows a real day', () => {
    expect(isDayKey('2028-02-29')).toBe(true)
    expect(isDayKey('2026-02-29')).toBe(false)
    expect(isDayKey('2026-12-8')).toBe(false)
  })

  it('says the summary was built on another day when it was', () => {
    // Built at 00:10 of the 9th in Brasília (a device in another time zone), for the 8th.
    const text = aboutSummary({ day: '2026-12-08', text: '', builtAt: Date.parse('2026-12-09T03:10:00Z') }, '2026-12-08', '2026-12-09', new Date('2026-12-09T04:10:00Z'))
    expect(text).toMatch(/^Resumo de 08\/12\/2026, montado pelo app às 00:10 de 09\/12\/2026 \(horário de Brasília, há 1 h\)\./)
  })
})
