// The Claude connector's side of MCP: Streamable HTTP with plain JSON answers and no sessions, behind
// OAuth (Supabase Auth's OAuth 2.1 server). The Supabase calls come in as `Backend`, so the tests run
// all of this without Deno or the network. The summary is the text of the app's "Copiar resumo",
// which the app saves (src/features/analysis/daySummary.ts); the instructions are the app's own.
import { chatMessage } from '../../../src/features/analysis/chatPrompt.ts'

/** The newest MCP version first; an `initialize` asking for another one gets the first. */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

/** What Claude asks Supabase Auth for. Scopes don't limit the database (the RLS does): one it accepts. */
export const SCOPE = 'email'

const TIME_ZONE = 'America/Sao_Paulo'

export interface McpConfig {
  /** The connector's address, as added in Claude: https://<ref>.supabase.co/functions/v1/mcp */
  resource: string
  /** Supabase Auth's issuer: https://<ref>.supabase.co/auth/v1 */
  authorizationServer: string
}

export const configFor = (supabaseUrl: string): McpConfig => {
  const base = supabaseUrl.replace(/\/+$/, '')
  return { resource: `${base}/functions/v1/mcp`, authorizationServer: `${base}/auth/v1` }
}

export interface StoredSummary {
  /** The day it describes. */
  day: string
  text: string
  /** When the app built it (ms). */
  builtAt?: number
}

/** The project's API, called with the user's own token. */
export interface Backend {
  /** The user the token belongs to; undefined when Supabase Auth refuses it. Throws when Auth can't be reached. */
  user(token: string): Promise<{ id: string } | undefined>
  /** The newest summary of `day` or of a day before it; undefined when there's none. */
  summary(token: string, day: string): Promise<StoredSummary | undefined>
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, accept, mcp-protocol-version, mcp-session-id, last-event-id',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Expose-Headers': 'www-authenticate, mcp-session-id',
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', ...headers } })

const metadataUrl = (config: McpConfig) => `${config.resource}/.well-known/oauth-protected-resource`

/** RFC 9728: where Claude learns which authorization server signs it in. */
export const protectedResource = (config: McpConfig) => ({
  resource: config.resource,
  authorization_servers: [config.authorizationServer],
  scopes_supported: [SCOPE],
  bearer_methods_supported: ['header'],
  resource_name: 'Fitness',
})

/** The answer that starts the sign-in: Claude follows `resource_metadata` to the authorization server. */
function unauthorized(config: McpConfig, invalid: boolean): Response {
  const challenge = [
    ...(invalid ? ['error="invalid_token"', 'error_description="O acesso venceu ou foi revogado."'] : []),
    `resource_metadata="${metadataUrl(config)}"`,
    `scope="${SCOPE}"`,
  ]
  return json(
    { error: invalid ? 'invalid_token' : 'unauthorized', error_description: 'Entre com a sua conta do Fitness.' },
    401,
    { 'WWW-Authenticate': `Bearer ${challenge.join(', ')}` },
  )
}

const bearer = (req: Request): string | undefined => {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.get('Authorization') ?? '')
  return match?.[1]
}

// --- Dates, in Brasília's time -------------------------------------------------------------------

/** The day (AAAA-MM-DD) that `date` falls on in `timeZone`. */
export const dayIn = (date: Date, timeZone = TIME_ZONE): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)

export const isDayKey = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value

const dayText = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`

const clock = (ms: number) => new Intl.DateTimeFormat('pt-BR', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' }).format(ms)

function ago(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000))
  if (minutes < 1) return 'agora há pouco'
  if (minutes < 60) return `há ${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `há ${hours} h`
  return `há ${Math.round(hours / 24)} dias`
}

/**
 * What the summary is and how old, before it: its first line says "agora são…" as of when the app built
 * it, which isn't now any more when it is read later.
 */
export function aboutSummary(summary: StoredSummary, asked: string, today: string, now: Date): string {
  const built =
    summary.builtAt === undefined
      ? ''
      : `, montado pelo app às ${clock(summary.builtAt)}${dayIn(new Date(summary.builtAt)) === summary.day ? '' : ` de ${dayText(dayIn(new Date(summary.builtAt)))}`} (horário de Brasília, ${ago(now.getTime() - summary.builtAt)})`
  const lines: string[] = []
  if (summary.day === asked) lines.push(`Resumo de ${dayText(summary.day)}${built}.`)
  else {
    const why = asked === today ? `O app ainda não salvou o resumo de hoje (${dayText(asked)})` : `Não há resumo salvo de ${dayText(asked)}`
    lines.push(`${why}. Este é o último antes dessa data, de ${dayText(summary.day)}${built}.`)
  }
  lines.push(
    'O que foi registrado depois disso não está nele. O app salva o resumo sozinho quando está aberto, no celular ou no computador, com a sincronização ligada.',
  )
  return lines.join(' ')
}

// --- The tool --------------------------------------------------------------------------------------

export const SUMMARY_TOOL = {
  name: 'resumo_do_dia',
  title: 'Resumo do dia',
  description:
    'O resumo dos dados de saúde e treino do usuário no app Fitness: os últimos 14 dias de sono, recuperação, treinos (com o que ele disse de cada um), refeições, água, peso, hábitos e diário; as últimas semanas; corrida, musculação, corpo, energia, constância, metas e os treinos planejados. É o mesmo texto do botão "Copiar resumo" do app, salvo pelo próprio app; a primeira parte diz de quando ele é.',
  inputSchema: {
    type: 'object',
    properties: {
      data: {
        type: 'string',
        pattern: '^\\d{4}-\\d{2}-\\d{2}$',
        description: 'O dia, no formato AAAA-MM-DD. Sem ela, hoje no horário de Brasília. Sem resumo salvo nesse dia, vem o último antes dele.',
      },
      incluir_instrucoes: {
        type: 'boolean',
        default: false,
        description:
          'Traz antes do resumo as instruções de análise do app: o papel de treinador, o que cruzar e o formato da resposta. Use quando o usuário pedir a análise do dia sem dizer como quer a resposta.',
      },
    },
    additionalProperties: false,
  },
  annotations: { title: 'Resumo do dia', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}

interface ToolResult {
  content: { type: 'text'; text: string }[]
  isError?: boolean
}

const toolError = (text: string): ToolResult => ({ content: [{ type: 'text', text }], isError: true })

export async function readSummary(args: unknown, token: string, backend: Backend, now: Date): Promise<ToolResult> {
  const input = (args ?? {}) as Record<string, unknown>
  const today = dayIn(now)
  const asked = input.data ?? today
  if (typeof asked !== 'string' || !isDayKey(asked)) return toolError('A data vai no formato AAAA-MM-DD, como 2026-12-08.')
  if (asked > today) return toolError(`${dayText(asked)} ainda não chegou: hoje é ${dayText(today)} no horário de Brasília.`)
  const withInstructions = input.incluir_instrucoes ?? false
  if (typeof withInstructions !== 'boolean') return toolError('incluir_instrucoes é true ou false.')

  let summary: StoredSummary | undefined
  try {
    summary = await backend.summary(token, asked)
  } catch (error) {
    console.error('mcp: summary read failed', error instanceof Error ? error.message : error)
    return toolError('Não foi possível ler o resumo no servidor do app. Tente de novo em instantes.')
  }
  if (!summary) {
    return toolError(
      `O app ainda não salvou nenhum resumo até ${dayText(asked)}. Ele salva sozinho quando está aberto, no celular ou no computador, com a sincronização ligada.`,
    )
  }
  return {
    content: [
      { type: 'text', text: aboutSummary(summary, asked, today, now) },
      // Exactly what the button copies.
      { type: 'text', text: chatMessage(summary.text, withInstructions) },
    ],
  }
}

// --- JSON-RPC --------------------------------------------------------------------------------------

type Id = string | number | null

interface Message {
  jsonrpc?: unknown
  id?: unknown
  method?: unknown
  params?: unknown
}

const rpcError = (id: Id, code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } })
const rpcResult = (id: Id, result: unknown) => ({ jsonrpc: '2.0', id, result })

const INSTRUCTIONS =
  'Dados do app Fitness, o app pessoal de saúde e treino do usuário. Para falar do dia dele, do sono, dos treinos, da alimentação, do corpo ou dos hábitos, leia antes o resumo com resumo_do_dia.'

/** One message's answer; undefined for a notification or a response, which get none. */
async function answer(message: Message, token: string, backend: Backend, now: Date): Promise<object | undefined> {
  const isRequest = typeof message.id === 'string' || typeof message.id === 'number'
  if (message.jsonrpc !== '2.0' || (typeof message.method !== 'string' && !isRequest)) {
    return rpcError(isRequest ? (message.id as Id) : null, -32600, 'Invalid Request')
  }
  if (typeof message.method !== 'string') return undefined // a response to the server: none are asked
  if (!isRequest) return undefined // notifications/initialized, notifications/cancelled…
  const id = message.id as Id
  const params = (message.params ?? {}) as Record<string, unknown>
  switch (message.method) {
    case 'initialize': {
      const asked = params.protocolVersion
      return rpcResult(id, {
        protocolVersion: typeof asked === 'string' && PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'fitness', title: 'Fitness', version: '1.0.0' },
        instructions: INSTRUCTIONS,
      })
    }
    case 'ping':
      return rpcResult(id, {})
    case 'tools/list':
      return rpcResult(id, { tools: [SUMMARY_TOOL] })
    case 'tools/call': {
      if (params.name !== SUMMARY_TOOL.name) return rpcError(id, -32602, `Unknown tool: ${String(params.name)}`)
      return rpcResult(id, await readSummary(params.arguments, token, backend, now))
    }
    // Not offered (only tools are), but some clients ask anyway: an empty list costs nothing.
    case 'resources/list':
      return rpcResult(id, { resources: [] })
    case 'resources/templates/list':
      return rpcResult(id, { resourceTemplates: [] })
    case 'prompts/list':
      return rpcResult(id, { prompts: [] })
    default:
      return rpcError(id, -32601, `Method not found: ${message.method}`)
  }
}

/** The function's whole HTTP side: the resource metadata, the sign-in check and the MCP endpoint. */
export async function handle(req: Request, config: McpConfig, backend: Backend, now: () => Date = () => new Date()): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  const { pathname } = new URL(req.url)
  if (pathname.includes('/.well-known/oauth-protected-resource')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return json({ error: 'Use GET.' }, 405, { Allow: 'GET, OPTIONS' })
    return json(protectedResource(config))
  }

  const token = bearer(req)
  if (!token) return unauthorized(config, false)
  let user: { id: string } | undefined
  try {
    user = await backend.user(token)
  } catch (error) {
    console.error('mcp: auth check failed', error instanceof Error ? error.message : error)
    return json({ error: 'Não foi possível conferir o login no Supabase.' }, 503)
  }
  if (!user) return unauthorized(config, true)

  // No server-to-client stream and no sessions: only POST.
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405, { Allow: 'POST, OPTIONS' })
  const version = req.headers.get('MCP-Protocol-Version')
  if (version && !PROTOCOL_VERSIONS.includes(version)) return json(rpcError(null, -32600, `Unsupported MCP-Protocol-Version: ${version}`), 400)

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return json(rpcError(null, -32700, 'Parse error'), 400)
  }
  const at = now()
  if (Array.isArray(body)) {
    // Batches (2025-03-26): one answer per request, in order.
    if (body.length === 0) return json(rpcError(null, -32600, 'Invalid Request'), 400)
    const answers = (await Promise.all(body.map((message) => answer(message as Message, token, backend, at)))).filter((a) => a !== undefined)
    return answers.length > 0 ? json(answers) : new Response(null, { status: 202, headers: CORS })
  }
  if (typeof body !== 'object' || body === null) return json(rpcError(null, -32600, 'Invalid Request'), 400)
  const result = await answer(body as Message, token, backend, at)
  return result ? json(result) : new Response(null, { status: 202, headers: CORS })
}
