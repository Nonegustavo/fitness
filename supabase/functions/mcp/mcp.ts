// The Claude connector's side of MCP: Streamable HTTP with plain JSON answers and no sessions, behind
// OAuth (Supabase Auth's OAuth 2.1 server). The Supabase calls come in as `Backend`, so the tests run
// all of this without Deno or the network. The summary is the text of the app's "Copiar resumo",
// which the app saves (src/features/analysis/daySummary.ts); the instructions are the app's own.
// Claude also reads the records as the app keeps them, with a guide to each table (guide.ts), and logs
// meals and water, as new records only (logging.ts), from its own estimates or from the user's foods and
// saved meals (foods.ts), saves the day's analysis it writes (analysis.ts), and reads the agenda of
// workouts and sets their times (schedule.ts).
import { chatMessage } from '../../../src/features/analysis/chatPrompt.ts'
import {
  ANALYSIS_COLLECTION,
  analysisMessage,
  analysisRecord,
  MAX_ANALYSIS_CHARS,
  MAX_ANALYSIS_DAYS_BACK,
  parseAnalysis,
  type SavedRecord,
} from './analysis.ts'
import { clock, dayIn, dayText, isDayKey, shiftDay } from './dates.ts'
import {
  amountText,
  catalogOf,
  foodLine,
  matches,
  mealLine,
  normalize,
  nutrientsFor,
  savedMealOf,
  searchFoods,
  usualAmount,
  type CatalogFood,
  type FoodPrefData,
  type SavedMeal,
} from './foods.ts'
import { GUIDE, GUIDE_INTRO, TABLES } from './guide.ts'
import {
  AGENDA_COLLECTION,
  AGENDA_DAYS_AHEAD,
  agendaDay,
  agendaPeriod,
  agendaText,
  agendaWithTime,
  DEFAULT_DAYS,
  eventTimeData,
  EVENT_TIMES_COLLECTION,
  parseSchedule,
  planData,
  scheduleMessage,
  targetOf,
  type AgendaDay,
} from './schedule.ts'
import {
  isFoodRef,
  MAX_DAYS_BACK,
  MAX_GRAMS,
  MAX_ITEMS,
  MAX_PORTIONS,
  MAX_WATER_ML,
  MEALS,
  mealMessage,
  type MealEntry,
  type MealItem,
  type MealRequest,
  mealRecords,
  parseMeal,
  parseWater,
  waterMessage,
  waterRecord,
  type NewRecord,
} from './logging.ts'

export { dayIn, isDayKey } from './dates.ts'
export type { NewRecord } from './logging.ts'
export type { SavedRecord } from './analysis.ts'

/** The newest MCP version first; an `initialize` asking for another one gets the first. */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

/** What Claude asks Supabase Auth for. Scopes don't limit the database (the RLS does): one it accepts. */
export const SCOPE = 'email'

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

/** Some records of one collection, as ler_registros asks for them. */
export interface RecordQuery {
  collection: string
  /** Where the day is, which orders the records and limits them to `from`–`to`: the `date` field, or the id. */
  day: 'date' | 'id'
  from?: string
  to?: string
  /** One record, by its id. */
  id?: string
  offset: number
  limit: number
  /** Whether to count them all too. */
  count: boolean
}

/** A record as the server keeps it: its id and the app's row without the sync fields. */
export interface StoredRecord {
  id: string
  data: Record<string, unknown>
  /** When it was last changed (ms), when the backend reads it. */
  updatedAt?: number
}

/** The project's API, called with the user's own token. */
export interface Backend {
  /** The user the token belongs to; undefined when Supabase Auth refuses it. Throws when Auth can't be reached. */
  user(token: string): Promise<{ id: string } | undefined>
  /** The newest summary of `day` or of a day before it; undefined when there's none. */
  summary(token: string, day: string): Promise<StoredSummary | undefined>
  /** The records asked, not deleted, by day and then by id; `total` counts them all when asked. */
  records(token: string, query: RecordQuery): Promise<{ rows: StoredRecord[]; total?: number }>
  /** Whether the token reads any record besides the summaries: false until the SQL that opens them is applied. */
  readsRecords(token: string): Promise<boolean>
  /**
   * Adds records as new ones of the user, stamped `updatedAt`, all or none. False when they were there
   * already (the same ids: the same call sent twice). Throws RefusedWrite when the database's rules
   * don't let the token write them.
   */
  add(token: string, records: NewRecord[], updatedAt: number): Promise<boolean>
  /**
   * Saves a record of the user, stamped `updatedAt`, in place of the one with its id (as the app's push
   * does). Throws RefusedWrite when the database's rules don't let the token write it.
   */
  save(token: string, record: SavedRecord, updatedAt: number): Promise<void>
  /**
   * Changes a record of the user that exists and isn't deleted, stamped `updatedAt`, unless it was
   * changed at that time or later. False when nothing changed: no such record, a newer change, or the
   * database's rules hid it from the token. Throws RefusedWrite when the rules refuse the new row.
   */
  update(token: string, record: SavedRecord, updatedAt: number): Promise<boolean>
}

/** The database refused a write by its rules: the migration that lets Claude log isn't applied yet. */
export class RefusedWrite extends Error {}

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

// --- How old the summary is ------------------------------------------------------------------------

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

// --- Reading the records ---------------------------------------------------------------------------

/** The most text one answer brings: a month of meals takes two or three. */
export const PAGE_CHARS = 50_000
/** Rows asked of the database at a time while an answer fills up. */
const CHUNK = 100

/** The instants the app keeps in ms. */
const INSTANTS = new Set(['time', 'start', 'end', 'startTime', 'startedAt', 'endedAt', 'completedAt', 'lastUsedAt', 'createdAt', 'builtAt'])

/**
 * A record's values as Claude reads them: the instants as day and time in Brasília ("2026-12-08 12:40"),
 * the numbers to 3 decimals (the app's sums leave tails like 42.300000000000004), and the GPS route
 * only when asked for.
 */
export function tidy(value: unknown, withTrack = false, key = ''): unknown {
  if (typeof value === 'number') {
    if (INSTANTS.has(key) && value >= 1e12 && value < 4.1e12) return `${dayIn(new Date(value))} ${clock(value)}`
    return Number.isInteger(value) ? value : Math.round(value * 1000) / 1000
  }
  if (Array.isArray(value)) return value.map((item) => tidy(item, withTrack, key))
  if (value !== null && typeof value === 'object') {
    const tidied: Record<string, unknown> = {}
    for (const [name, inner] of Object.entries(value)) {
      if (name !== 'track') tidied[name] = tidy(inner, withTrack, name)
      else if (withTrack) tidied[name] = inner
    }
    return tidied
  }
  return value
}

const DAY_PATTERN = '^\\d{4}-\\d{2}-\\d{2}$'

export const READ_TOOL = {
  name: 'ler_registros',
  title: 'Ler registros',
  description: `Lê os registros do app Fitness como ele os guarda, de uma tabela e de um período: para números exatos, outros períodos e o que o resumo do dia não traz. A primeira resposta de cada tabela traz o guia dela (o que é cada campo e em que unidade): leia-o antes de usar os números. Respostas longas vêm em partes. Para analisar o dia, comece pelo resumo_do_dia. As tabelas: ${TABLES.map((table) => `${table} (${GUIDE[table].label})`).join(', ')}.`,
  inputSchema: {
    type: 'object',
    properties: {
      tabela: { type: 'string', enum: TABLES },
      de: {
        type: 'string',
        pattern: DAY_PATTERN,
        description: 'O primeiro dia, AAAA-MM-DD. Sem de e ate, vêm os dias mais recentes (a resposta diz quais), ou a tabela toda nas que não têm dia.',
      },
      ate: { type: 'string', pattern: DAY_PATTERN, description: 'O último dia, AAAA-MM-DD.' },
      id: { type: 'string', description: 'Um registro só, pelo id. Em activityStreams, o id da atividade (obrigatório).' },
      trajeto: { type: 'boolean', default: false, description: 'Em activityStreams, traz também o trajeto (GPS).' },
      pular: { type: 'integer', minimum: 0, default: 0, description: 'Quantos registros pular, para continuar de onde a resposta anterior parou.' },
    },
    required: ['tabela'],
    additionalProperties: false,
  },
  annotations: { title: 'Ler registros', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}

interface Period {
  from?: string
  to?: string
}

/** The days to read: the ones asked, or the table's most recent ones; undefined for the whole table. */
function periodOf(input: Record<string, unknown>, today: string, recent: number | undefined): Period | undefined | string {
  const { de, ate } = input
  for (const value of [de, ate]) {
    if (value !== undefined && (typeof value !== 'string' || !isDayKey(value))) return 'As datas vão no formato AAAA-MM-DD, como 2026-12-08.'
  }
  const from = de as string | undefined
  const to = ate as string | undefined
  if (from !== undefined && to !== undefined && from > to) return `O período começa (de, ${dayText(from)}) depois de acabar (ate, ${dayText(to)}).`
  if (from !== undefined || to !== undefined) return { from: from ?? (to !== undefined && recent !== undefined ? shiftDay(to, 1 - recent) : undefined), to }
  return recent === undefined ? undefined : { from: shiftDay(today, 1 - recent), to: today }
}

function periodText({ from, to }: Period): string {
  if (from !== undefined && to !== undefined) return from === to ? `, de ${dayText(from)}` : `, de ${dayText(from)} a ${dayText(to)}`
  if (from !== undefined) return `, de ${dayText(from)} em diante`
  return to !== undefined ? `, até ${dayText(to)}` : ''
}

export async function readRecords(args: unknown, token: string, backend: Backend, now: Date): Promise<ToolResult> {
  const input = (args ?? {}) as Record<string, unknown>
  const table = input.tabela
  if (typeof table !== 'string' || !Object.prototype.hasOwnProperty.call(GUIDE, table)) {
    return toolError(`A tabela é uma destas: ${TABLES.join(', ')}.`)
  }
  const guide = GUIDE[table]
  const skip = input.pular ?? 0
  if (typeof skip !== 'number' || !Number.isInteger(skip) || skip < 0) return toolError('pular é um número inteiro, de 0 para cima.')
  const id = input.id
  if (id !== undefined && (typeof id !== 'string' || id.trim() === '')) return toolError('O id vai como texto, como vem nos registros.')
  const withTrack = input.trajeto ?? false
  if (typeof withTrack !== 'boolean') return toolError('trajeto é true ou false.')
  if (guide.day === 'activity' && id === undefined) {
    return toolError('Em activityStreams, mande o id da atividade (o id em activities): os pontos vêm de uma atividade por vez.')
  }
  const dated = guide.day === 'date' || guide.day === 'id'
  const period = dated && id === undefined ? periodOf(input, dayIn(now), guide.recent) : undefined
  if (typeof period === 'string') return toolError(period)

  // Whole records until the answer is full; one bigger than that comes alone.
  const lines: string[] = []
  let size = 0
  let total: number | undefined
  let full = false
  try {
    for (let offset = skip; !full; offset += CHUNK) {
      const page = await backend.records(token, {
        collection: table,
        day: guide.day === 'date' ? 'date' : 'id',
        ...period,
        ...(id !== undefined && { id }),
        offset,
        limit: CHUNK,
        count: offset === skip,
      })
      if (offset === skip) total = page.total
      for (const row of page.rows) {
        const line = JSON.stringify({ id: row.id, ...(tidy(row.data, withTrack) as object) })
        if (lines.length > 0 && size + line.length > PAGE_CHARS) {
          full = true
          break
        }
        lines.push(line)
        size += line.length + 1
      }
      if (page.rows.length < CHUNK) break
    }
  } catch (error) {
    console.error('mcp: records read failed', error instanceof Error ? error.message : error)
    return toolError('Não foi possível ler os registros no servidor do app. Tente de novo em instantes.')
  }

  // Nothing at all may be the database's rules: before the SQL that opens the records, only the summaries show.
  if (lines.length === 0 && skip === 0 && table !== 'daySummaries' && !(await backend.readsRecords(token).catch(() => true))) {
    return toolError(
      'O servidor do app ainda não deixa o Claude ler os registros: falta aplicar no Supabase o SQL do conector (veja "Conector do Claude" no README do app).',
    )
  }

  const where = `${table} (${guide.label})${id !== undefined ? `, id ${id}` : period ? periodText(period) : ''}`
  const found =
    lines.length === 0
      ? skip > 0
        ? 'nada depois desses'
        : 'nenhum registro'
      : `registros ${skip + 1} a ${skip + lines.length}${total !== undefined ? ` de ${total}` : ''}`
  const lead = [`${where}: ${found}.`]
  if (full) {
    // The period in full, so the next page is of the same days even if the call comes after midnight.
    const next = [`tabela=${table}`, ...(period?.from ? [`de=${period.from}`] : []), ...(period?.to ? [`ate=${period.to}`] : [])]
    lead.push(`Para continuar, chame de novo com ${next.join(', ')} e pular=${skip + lines.length}.`)
  }
  if (!dated && (input.de !== undefined || input.ate !== undefined)) lead.push('Esta tabela não tem dia: vieram os registros sem filtro de data.')
  if (skip === 0) lead.push('', GUIDE_INTRO, '', `Guia de ${table}:`, guide.text)
  return {
    content: [{ type: 'text', text: lead.join('\n') }, ...(lines.length > 0 ? [{ type: 'text' as const, text: lines.join('\n') }] : [])],
  }
}

// --- The logging tools -----------------------------------------------------------------------------

const dayArg = (what: string) => ({
  type: 'string',
  pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  description: `O dia ${what}, no formato AAAA-MM-DD. Sem ela, hoje no horário de Brasília. Vale até ${MAX_DAYS_BACK} dias atrás.`,
})

const timeArg = (fallback: string) => ({
  type: 'string',
  pattern: '^([01]\\d|2[0-3]):[0-5]\\d$',
  description: `A hora, HH:MM no horário de Brasília. ${fallback}`,
})

const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }

export const MEAL_TOOL = {
  name: 'registrar_refeicao',
  title: 'Registrar refeição',
  description:
    'Registra no app Fitness o que o usuário comeu. Quando for algo que ele já tem no app (uma refeição salva, um favorito, um alimento dele ou da tabela TACO), procure antes com ler_alimentos e mande o id: em "refeicao_salva" para uma refeição salva inteira, ou em "alimento" para cada alimento, com gramas ou porções (sem quantidade, vai a da última vez, ou uma porção, ou 100 g). Os valores vêm do app, como se ele registrasse lá. Para o que não estiver no app, mande nome, gramas, calorias e macros que você estimar, como o "Registro rápido" do app, estimando as porções como são no Brasil (a tabela TACO é uma boa referência). Dá para misturar os dois. Depois, conte o que foi registrado, com as quantidades. Corrigir ou apagar é no app.',
  inputSchema: {
    type: 'object',
    properties: {
      refeicao_salva: {
        type: 'string',
        minLength: 1,
        description: 'Uma refeição salva no app, inteira, como está lá: o id que a ler_alimentos mostra (refeicao_salva=…), ou o nome dela.',
      },
      itens: {
        type: 'array',
        maxItems: MAX_ITEMS,
        description:
          'Um por alimento. Um alimento do app vai só com "alimento" e, se ele disse, gramas ou porcoes. Um estimado vai com nome, gramas e os macros, com o nome como deve aparecer no app: "Arroz branco cozido", "Feijão carioca", "Peito de frango grelhado".',
        items: {
          type: 'object',
          properties: {
            alimento: { type: 'string', minLength: 1, description: 'O id de um alimento do app, como a ler_alimentos mostra (alimento=…): "taco:3" ou o id de um alimento dele.' },
            porcoes: {
              type: 'number',
              exclusiveMinimum: 0,
              maximum: MAX_PORTIONS,
              description: 'Só com "alimento": quantas porções (a primeira porção do alimento, ou a dele quando é medido em porções).',
            },
            nome: { type: 'string', minLength: 1, maxLength: 80, description: 'O nome, para um alimento estimado.' },
            gramas: { type: 'number', exclusiveMinimum: 0, maximum: MAX_GRAMS, description: 'Quanto foi comido, em gramas (ml, nas bebidas).' },
            kcal: { type: 'number', minimum: 0, description: 'As calorias dessa quantidade, para um alimento estimado. Sem ela, vêm dos macros.' },
            proteina: { type: 'number', minimum: 0, description: 'Gramas de proteína nessa quantidade, para um alimento estimado.' },
            carboidratos: { type: 'number', minimum: 0, description: 'Gramas de carboidratos nessa quantidade, para um alimento estimado.' },
            gorduras: { type: 'number', minimum: 0, description: 'Gramas de gorduras nessa quantidade, para um alimento estimado.' },
            fibras: { type: 'number', minimum: 0, description: 'Gramas de fibras nessa quantidade, quando souber.' },
          },
          additionalProperties: false,
        },
      },
      refeicao: {
        type: 'string',
        enum: Object.keys(MEALS),
        description:
          'A refeição no app. Sem ela, a da hora: café da manhã até 9h30, lanche da manhã até 11h30, almoço até 15h, lanche da tarde até 18h30, jantar até 22h e, depois, ceia.',
      },
      data: dayArg('em que comeu'),
      hora: timeArg('Sem ela: hoje, a hora de costume da refeição, se já passou, ou agora; noutro dia, a hora de costume da refeição.'),
    },
    additionalProperties: false,
  },
  annotations: { title: 'Registrar refeição', ...WRITES },
}

export const FOODS_TOOL = {
  name: 'ler_alimentos',
  title: 'Ler alimentos e refeições salvas',
  description:
    'Os alimentos do usuário no app Fitness, para registrar com os valores de lá: sem busca, as refeições salvas, os favoritos (★) e os alimentos usados há pouco; com busca, as refeições salvas, os alimentos dele e os da tabela TACO com esse nome, os favoritos e os já usados primeiro. Cada um vem com o id que a registrar_refeicao usa, os valores e a quantidade da última vez.',
  inputSchema: {
    type: 'object',
    properties: {
      busca: { type: 'string', maxLength: 80, description: 'Parte do nome: "pão", "whey", "café da manhã".' },
    },
    additionalProperties: false,
  },
  annotations: { title: 'Ler alimentos e refeições salvas', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}

export const WATER_TOOL = {
  name: 'registrar_agua',
  title: 'Registrar água',
  description:
    'Registra no app Fitness a água que o usuário bebeu, em ml. Use quando ele disser que bebeu água e quiser registrar; vários copos ditos de uma vez vão somados numa chamada só. Depois, conte o que foi registrado. Corrigir ou apagar é no app.',
  inputSchema: {
    type: 'object',
    properties: {
      ml: { type: 'number', exclusiveMinimum: 0, maximum: MAX_WATER_ML, description: 'Quanto bebeu, em ml. Um copo costuma ter de 200 a 300 ml.' },
      data: dayArg('em que bebeu'),
      hora: timeArg('Sem ela: agora, se for hoje; noutro dia, 12:00.'),
    },
    required: ['ml'],
    additionalProperties: false,
  },
  annotations: { title: 'Registrar água', ...WRITES },
}

/** Adds the records: whether they are new (false: there already), or the tool error to give Claude. */
async function add(records: NewRecord[], token: string, backend: Backend, now: Date, when: { date: string; clock: string }) {
  try {
    return await backend.add(token, records, now.getTime())
  } catch (error) {
    console.error('mcp: write failed', error instanceof Error ? error.message : error)
    if (error instanceof RefusedWrite) {
      return toolError(
        'O servidor do app não deixou registrar: falta aplicar no Supabase o SQL que deixa o Claude registrar refeições e água (veja "Conector do Claude" no README do app).',
      )
    }
    return toolError(
      `Não foi possível registrar no servidor do app. Tente de novo em instantes com a data ${when.date} e a hora ${when.clock}: o que já tiver sido gravado não se repete.`,
    )
  }
}

/** Every record of a collection that isn't deleted, page by page. */
async function allRecords(token: string, backend: Backend, collection: string): Promise<StoredRecord[]> {
  const rows: StoredRecord[] = []
  for (let offset = 0; offset < 20 * FOOD_PAGE; offset += FOOD_PAGE) {
    const page = await backend.records(token, { collection, day: 'id', offset, limit: FOOD_PAGE, count: false })
    rows.push(...page.rows)
    if (page.rows.length < FOOD_PAGE) break
  }
  return rows
}

const FOOD_PAGE = 1000

/** What the user has in the app to log from: the catalog, each food's preferences and the saved meals. */
interface UserFoods {
  catalog: CatalogFood[]
  prefs: Map<string, FoodPrefData>
  meals: SavedMeal[]
}

async function userFoods(token: string, backend: Backend, which: { foods: boolean; meals: boolean }): Promise<UserFoods> {
  const [foods, prefs, meals] = await Promise.all([
    which.foods ? allRecords(token, backend, 'foods') : [],
    which.foods ? allRecords(token, backend, 'foodPrefs') : [],
    which.meals ? allRecords(token, backend, 'savedMeals') : [],
  ])
  return {
    catalog: catalogOf(foods),
    prefs: new Map(prefs.map((pref) => [pref.id, pref.data as FoodPrefData])),
    meals: meals
      .map(({ id, data }) => savedMealOf(id, data))
      .filter((meal): meal is SavedMeal => meal !== undefined)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
  }
}

/** A saved meal by its id, or by its name when no id matches and one name does. */
function findMeal(meals: SavedMeal[], asked: string): SavedMeal | undefined {
  const byId = meals.find((meal) => meal.id === asked)
  if (byId) return byId
  const named = meals.filter((meal) => normalize(meal.name) === normalize(asked))
  return named.length === 1 ? named[0] : undefined
}

/** The request's items, with the saved meal's and the user's foods' values filled in, or what is wrong. */
function resolveMeal(request: MealRequest, foods: UserFoods): MealEntry | string {
  const items: MealItem[] = []
  if (request.savedMeal !== undefined) {
    const meal = findMeal(foods.meals, request.savedMeal)
    if (!meal) return `Não há refeição salva "${request.savedMeal}" no app. Veja as refeições salvas com ler_alimentos.`
    items.push(...meal.items.map((item) => ({ ...item })))
  }
  for (const item of request.items) {
    if (!isFoodRef(item)) {
      items.push(item)
      continue
    }
    const food = foods.catalog.find((candidate) => candidate.id === item.foodId)
    if (!food) return `Não há alimento ${item.foodId} no app. Procure o id com ler_alimentos.`
    let grams: number
    let portion = food.unit === 'portion' ? undefined : food.portions[0]
    if (item.portions !== undefined) {
      if (food.unit === 'portion') grams = item.portions
      else if (portion) grams = Math.round(item.portions * portion.grams * 10) / 10
      else return `${food.name} não tem porção no app: mande a quantidade em gramas.`
    } else if (item.grams !== undefined) {
      if (food.unit === 'portion') return `${food.name} é medido em porções no app: mande porcoes.`
      grams = item.grams
    } else {
      const usual = usualAmount(food, foods.prefs.get(food.id)?.lastGrams)
      grams = usual.grams
      portion = usual.portion
    }
    if (food.unit !== 'portion' && grams > MAX_GRAMS) return `${amountText(grams)} de ${food.name} é demais: no máximo ${MAX_GRAMS} g.`
    items.push({
      name: food.name,
      grams,
      nutrients: nutrientsFor(food, grams),
      foodId: food.id,
      ...(food.unit === 'portion' && { unit: 'portion' as const }),
      ...(portion && { portion }),
    })
  }
  if (items.length > MAX_ITEMS) return `No máximo ${MAX_ITEMS} alimentos por registro, com os da refeição salva.`
  return { date: request.date, clock: request.clock, time: request.time, meal: request.meal, items }
}

/**
 * Remembers the amount of each food taken from the app, as logging it there does (logFood's updatePref):
 * the next time, the food comes with it. The other preferences (favorite, emoji, photo) stay.
 */
async function rememberAmounts(request: MealRequest, entry: MealEntry, foods: UserFoods, token: string, backend: Backend, now: Date): Promise<boolean> {
  const asked = new Set(request.items.filter(isFoodRef).map((item) => item.foodId))
  const last = new Map<string, number>()
  for (const item of entry.items) if (item.foodId !== undefined && asked.has(item.foodId)) last.set(item.foodId, item.grams)
  try {
    for (const [foodId, grams] of last) {
      const current = foods.prefs.get(foodId) ?? {}
      await backend.save(token, { collection: 'foodPrefs', id: foodId, data: { favorite: 0, ...current, lastGrams: grams, lastUsedAt: now.getTime() } }, now.getTime())
    }
    return true
  } catch (error) {
    console.error('mcp: food prefs failed', error instanceof Error ? error.message : error)
    return false
  }
}

export async function logMeal(args: unknown, token: string, backend: Backend, now: Date): Promise<ToolResult> {
  const request = parseMeal(args, now)
  if (typeof request === 'string') return toolError(request)
  const needs = { foods: request.items.some(isFoodRef), meals: request.savedMeal !== undefined }
  let foods: UserFoods = { catalog: [], prefs: new Map(), meals: [] }
  if (needs.foods || needs.meals) {
    try {
      foods = await userFoods(token, backend, needs)
    } catch (error) {
      console.error('mcp: reading foods failed', error instanceof Error ? error.message : error)
      return toolError('Não foi possível ler os alimentos do app agora. Tente de novo em instantes.')
    }
  }
  const entry = resolveMeal(request, foods)
  if (typeof entry === 'string') return toolError(entry)
  const fresh = await add(await mealRecords(entry), token, backend, now, entry)
  if (typeof fresh !== 'boolean') return fresh
  const notes: string[] = []
  if (fresh && needs.foods && !(await rememberAmounts(request, entry, foods, token, backend, now))) {
    notes.push('A quantidade não ficou guardada como "última vez" nos alimentos: falta aplicar no Supabase o SQL que deixa o Claude fazer isso (veja "Conector do Claude" no README do app). O registro em si está feito.')
  }
  return { content: [{ type: 'text', text: mealMessage(entry, now, fresh, notes) }] }
}

/** How many foods a search lists, and how many recent ones the list without a search adds. */
const FOODS_FOUND = 25
const FOODS_RECENT = 15

export async function readFoods(args: unknown, token: string, backend: Backend): Promise<ToolResult> {
  const input = (args ?? {}) as Record<string, unknown>
  if (input.busca !== undefined && typeof input.busca !== 'string') return toolError('A busca é um texto, parte do nome.')
  const query = typeof input.busca === 'string' ? input.busca.trim() : ''
  let foods: UserFoods
  try {
    foods = await userFoods(token, backend, { foods: true, meals: true })
  } catch (error) {
    console.error('mcp: reading foods failed', error instanceof Error ? error.message : error)
    return toolError('Não foi possível ler os alimentos do app agora. Tente de novo em instantes.')
  }
  const byId = new Map(foods.catalog.map((food) => [food.id, food]))
  const lines: string[] = []
  const section = (title: string, items: string[], empty: string) => lines.push('', title, ...(items.length > 0 ? items : [empty]))
  if (query) {
    const words = normalize(query).split(' ').filter(Boolean)
    if (words.length === 0) return toolError('A busca precisa de letras ou números.')
    const meals = foods.meals.filter((meal) => matches(meal.name, words))
    const found = searchFoods(foods.catalog, query, foods.prefs, FOODS_FOUND)
    lines.push(`Alimentos do app com "${query}".`)
    section('Refeições salvas:', meals.map(mealLine), 'nenhuma.')
    section('Alimentos (★ favorito):', found.map((food) => foodLine(food, foods.prefs.get(food.id))), 'nenhum. Para registrar assim mesmo, estime os valores.')
  } else {
    const favorites = [...foods.prefs.entries()]
      .filter(([id, pref]) => pref.favorite && byId.has(id))
      .map(([id]) => byId.get(id) as CatalogFood)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    const recent = [...foods.prefs.entries()]
      .filter(([id, pref]) => !pref.favorite && typeof pref.lastUsedAt === 'number' && byId.has(id))
      .sort((a, b) => (b[1].lastUsedAt as number) - (a[1].lastUsedAt as number))
      .slice(0, FOODS_RECENT)
      .map(([id]) => byId.get(id) as CatalogFood)
    lines.push('Os alimentos do usuário no app. Para outros, busque pelo nome.')
    section('Refeições salvas:', foods.meals.map(mealLine), 'nenhuma.')
    section('Favoritos (★):', favorites.map((food) => foodLine(food, foods.prefs.get(food.id))), 'nenhum.')
    section('Usados há pouco:', recent.map((food) => foodLine(food, foods.prefs.get(food.id))), 'nenhum.')
  }
  lines.push(
    '',
    'Para registrar, use registrar_refeicao com refeicao_salva=<id> ou itens com alimento=<id> e gramas ou porcoes. Os valores vêm do app; sem quantidade, vai a da última vez.',
  )
  return { content: [{ type: 'text', text: lines.join('\n') }] }
}

export async function logWater(args: unknown, token: string, backend: Backend, now: Date): Promise<ToolResult> {
  const entry = parseWater(args, now)
  if (typeof entry === 'string') return toolError(entry)
  const fresh = await add([await waterRecord(entry)], token, backend, now, entry)
  return typeof fresh === 'boolean' ? { content: [{ type: 'text', text: waterMessage(entry, now, fresh) }] } : fresh
}

// --- Saving the day's analysis ----------------------------------------------------------------------

export const ANALYSIS_TOOL = {
  name: 'registrar_analise',
  title: 'Salvar análise do dia',
  description:
    'Salva no app Fitness a análise do dia que você escreveu, para o usuário ler no app, em Análise do dia. Uma por dia: salvar de novo no mesmo dia troca a anterior. Use quando o usuário pedir para guardar a análise no app, ou quando uma rotina dele pedir. Escreva em português, em texto simples: parágrafos separados por uma linha em branco e listas com "- " no começo da linha; **negrito** vale, títulos com # e tabelas não.',
  inputSchema: {
    type: 'object',
    properties: {
      texto: { type: 'string', minLength: 1, maxLength: MAX_ANALYSIS_CHARS, description: 'A análise, como o usuário vai ler no app.' },
      data: {
        type: 'string',
        pattern: '^\\d{4}-\\d{2}-\\d{2}$',
        description: `O dia analisado, no formato AAAA-MM-DD. Sem ela, hoje no horário de Brasília. Vale até ${MAX_ANALYSIS_DAYS_BACK} dias atrás.`,
      },
    },
    required: ['texto'],
    additionalProperties: false,
  },
  // Saving again replaces the day's analysis: the same call twice leaves the same one.
  annotations: { title: 'Salvar análise do dia', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
}

export async function saveAnalysis(args: unknown, token: string, backend: Backend, now: Date): Promise<ToolResult> {
  const entry = parseAnalysis(args, now)
  if (typeof entry === 'string') return toolError(entry)
  // Whether there is one already, only to say it was replaced: a failed read doesn't stop the save.
  const replaced = await backend
    .records(token, { collection: ANALYSIS_COLLECTION, day: 'id', id: entry.date, offset: 0, limit: 1, count: false })
    .then(({ rows }) => rows.length > 0)
    .catch(() => false)
  try {
    await backend.save(token, analysisRecord(entry, now), now.getTime())
  } catch (error) {
    console.error('mcp: analysis save failed', error instanceof Error ? error.message : error)
    if (error instanceof RefusedWrite) {
      return toolError(
        'O servidor do app não deixou salvar: falta aplicar no Supabase o SQL que deixa o Claude salvar a análise do dia (veja "Conector do Claude" no README do app).',
      )
    }
    return toolError('Não foi possível salvar no servidor do app. Tente de novo em instantes: salvar de novo não duplica a análise.')
  }
  return { content: [{ type: 'text', text: analysisMessage(entry, now, replaced) }] }
}

// --- The agenda and the workouts' times --------------------------------------------------------------

export const AGENDA_TOOL = {
  name: 'ler_agenda',
  title: 'Ler agenda de treinos',
  description: `A agenda de treinos do app Fitness, dia a dia: as corridas do treinador (do calendário do Garmin), a musculação e as caminhadas planejadas, as provas e o que já foi feito, com a hora de cada um e a chave que a agendar_horario usa. É a agenda que o app publica quando é aberto (da semana passada até ${AGENDA_DAYS_AHEAD} dias à frente); a resposta diz de quando ela é.`,
  inputSchema: {
    type: 'object',
    properties: {
      de: { type: 'string', pattern: DAY_PATTERN, description: 'O primeiro dia, AAAA-MM-DD. Sem ela, hoje no horário de Brasília.' },
      ate: { type: 'string', pattern: DAY_PATTERN, description: `O último dia, AAAA-MM-DD. Sem ela, ${DEFAULT_DAYS} dias a partir do primeiro.` },
    },
    additionalProperties: false,
  },
  annotations: { title: 'Ler agenda de treinos', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}

/** The published days from `from` to `to`, by day. */
async function agendaDays(token: string, backend: Backend, from: string, to: string): Promise<AgendaDay[]> {
  const { rows } = await backend.records(token, { collection: AGENDA_COLLECTION, day: 'id', from, to, offset: 0, limit: 100, count: false })
  return rows.flatMap((row) => {
    const day = agendaDay(row.id, row.data)
    return day ? [day] : []
  })
}

export async function readAgenda(args: unknown, token: string, backend: Backend, now: Date): Promise<ToolResult> {
  const period = agendaPeriod(args, now)
  if (typeof period === 'string') return toolError(period)
  try {
    return { content: [{ type: 'text', text: agendaText(await agendaDays(token, backend, period.from, period.to), period, now) }] }
  } catch (error) {
    console.error('mcp: agenda read failed', error instanceof Error ? error.message : error)
    return toolError('Não foi possível ler a agenda no servidor do app. Tente de novo em instantes.')
  }
}

export const SCHEDULE_TOOL = {
  name: 'agendar_horario',
  title: 'Marcar horário de treino',
  description:
    'Marca, muda ou tira no app Fitness a hora de um treino planejado da agenda: uma corrida do treinador, uma musculação ou uma caminhada, de hoje em diante. Leia antes a agenda com ler_agenda, que dá a chave de cada treino, e use quando o usuário pedir para marcar ou mudar o horário de um treino, ou quando uma rotina dele pedir. O dia do treino não muda (a corrida vem do treinador; a musculação troca de dia no app). Depois, conte o que foi marcado.',
  inputSchema: {
    type: 'object',
    properties: {
      data: { type: 'string', pattern: DAY_PATTERN, description: 'O dia do treino, AAAA-MM-DD, como na agenda.' },
      treino: { type: 'string', minLength: 1, description: 'A chave do treino, como vem na ler_agenda depois de "treino=".' },
      horario: {
        type: 'string',
        pattern: '^(([01]\\d|2[0-3]):[0-5]\\d)?$',
        description: 'A hora de começar, HH:MM no horário de Brasília, como 07:30. "" tira o horário.',
      },
    },
    required: ['data', 'treino', 'horario'],
    additionalProperties: false,
  },
  // Setting the same time twice leaves the same time; it replaces the time the workout had.
  annotations: { title: 'Marcar horário de treino', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
}

const REFUSED_SCHEDULE =
  'O servidor do app não deixou marcar o horário: falta aplicar no Supabase o SQL que deixa o Claude marcar horários de treino (veja "Conector do Claude" no README do app).'

export async function setWorkoutTime(args: unknown, token: string, backend: Backend, now: Date): Promise<ToolResult> {
  const entry = parseSchedule(args, now)
  if (typeof entry === 'string') return toolError(entry)
  const at = now.getTime()
  try {
    const [day] = await agendaDays(token, backend, entry.date, entry.date)
    if (!day) {
      return toolError(
        `A agenda de ${dayText(entry.date)} não está no servidor: o app a publica quando é aberto. Peça ao usuário para abrir o app e tente de novo.`,
      )
    }
    const item = day.items.find((workout) => workout.key === entry.key)
    if (!item) {
      const keys = day.items.map((workout) => `${workout.title} (treino=${workout.key})`).join('; ')
      return toolError(
        `Não há esse treino na agenda de ${dayText(entry.date)}. ${keys ? `Os treinos do dia: ${keys}.` : 'O dia não tem treinos.'} Leia a agenda de novo com ler_agenda.`,
      )
    }
    const target = targetOf(item)
    if (typeof target === 'string') return toolError(target)

    const [stored] = (
      await backend.records(token, { collection: target.collection, day: 'id', id: target.id, offset: 0, limit: 1, count: false })
    ).rows
    if (target.collection === EVENT_TIMES_COLLECTION) {
      await backend.save(token, { collection: EVENT_TIMES_COLLECTION, id: target.id, data: eventTimeData(entry, stored?.data) }, at)
    } else {
      if (!stored || stored.data.date !== entry.date) {
        return toolError(
          target.id.startsWith('walk-')
            ? 'Essa é uma caminhada da rotina semanal: o horário dela muda no app, na agenda.'
            : 'Esse treino não está mais planejado nesse dia no app (pode ter sido mudado ou apagado). Leia a agenda de novo depois que o app for aberto.',
        )
      }
      const changed = await backend.update(token, { collection: target.collection, id: target.id, data: planData(entry, stored.data) }, at)
      if (!changed) {
        // The row was there a moment ago: either a newer change from the app, or the rules hid it from the token.
        return toolError(
          stored.updatedAt !== undefined && stored.updatedAt >= at
            ? 'O treino acabou de mudar no app. Leia a agenda de novo e tente outra vez.'
            : REFUSED_SCHEDULE,
        )
      }
    }
    // The published day too, so NoneTask and the next read show it; the app publishes its own later.
    const agenda = { date: day.date, items: agendaWithTime(day, entry), ...(day.builtAt !== undefined && { builtAt: day.builtAt }) }
    const agendaUpdated = await backend.update(token, { collection: AGENDA_COLLECTION, id: day.date, data: agenda }, at).catch((error) => {
      console.error('mcp: agenda update failed', error instanceof Error ? error.message : error)
      return false
    })
    return { content: [{ type: 'text', text: scheduleMessage(item, entry, now, agendaUpdated) }] }
  } catch (error) {
    console.error('mcp: schedule failed', error instanceof Error ? error.message : error)
    if (error instanceof RefusedWrite) return toolError(REFUSED_SCHEDULE)
    return toolError('Não foi possível marcar o horário no servidor do app. Tente de novo em instantes: marcar de novo não duplica nada.')
  }
}

const TOOLS = [SUMMARY_TOOL, READ_TOOL, FOODS_TOOL, MEAL_TOOL, WATER_TOOL, ANALYSIS_TOOL, AGENDA_TOOL, SCHEDULE_TOOL]

const RUNS: Record<string, (args: unknown, token: string, backend: Backend, now: Date) => Promise<ToolResult>> = {
  [SUMMARY_TOOL.name]: readSummary,
  [READ_TOOL.name]: readRecords,
  [FOODS_TOOL.name]: (args, token, backend) => readFoods(args, token, backend),
  [MEAL_TOOL.name]: logMeal,
  [WATER_TOOL.name]: logWater,
  [ANALYSIS_TOOL.name]: saveAnalysis,
  [AGENDA_TOOL.name]: readAgenda,
  [SCHEDULE_TOOL.name]: setWorkoutTime,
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
  'Dados do app Fitness, o app pessoal de saúde e treino do usuário. Para falar do dia dele, do sono, dos treinos, da alimentação, do corpo ou dos hábitos, leia antes o resumo com resumo_do_dia. Para números exatos, outros períodos ou o que o resumo não traz, leia os registros com ler_registros. Quando ele contar o que comeu ou bebeu e quiser registrar, use registrar_refeicao e registrar_agua; se for uma refeição salva, um favorito ou um alimento que ele já tem no app, procure antes com ler_alimentos e registre pelo id, com os valores do app. Para guardar no app a análise do dia que você escreveu, use registrar_analise. Para ver a agenda de treinos, use ler_agenda; para marcar ou mudar a hora de um treino planejado, agendar_horario.'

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
        serverInfo: { name: 'fitness', title: 'Fitness', version: '1.5.0' },
        instructions: INSTRUCTIONS,
      })
    }
    case 'ping':
      return rpcResult(id, {})
    case 'tools/list':
      return rpcResult(id, { tools: TOOLS })
    case 'tools/call': {
      const run = typeof params.name === 'string' && Object.prototype.hasOwnProperty.call(RUNS, params.name) ? RUNS[params.name] : undefined
      if (!run) return rpcError(id, -32602, `Unknown tool: ${String(params.name)}`)
      return rpcResult(id, await run(params.arguments, token, backend, now))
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
