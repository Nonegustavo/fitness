// The Claude connector's side of MCP: Streamable HTTP with plain JSON answers and no sessions, behind
// OAuth (Supabase Auth's OAuth 2.1 server). The Supabase calls come in as `Backend`, so the tests run
// all of this without Deno or the network. The summary is the text of the app's "Copiar resumo",
// which the app saves (src/features/analysis/daySummary.ts); the instructions are the app's own.
// Claude also reads the records as the app keeps them, with a guide to each table (guide.ts), and logs
// meals and water, as new records only (logging.ts), from its own estimates or from the user's foods and
// saved meals (foods.ts), saves the day's analysis it writes (analysis.ts), reads the agenda of
// workouts and sets their times (schedule.ts), and creates and edits the gym templates and plans the gym
// workouts, each change shown before it is saved (workouts.ts), and writes down what the user says of a
// workout after it (comments.ts).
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
import {
  ACTIVITIES_COLLECTION,
  awaitsWeather,
  commentable,
  commentChange,
  DISCOMFORT_AREAS,
  kindOf,
  MAX_COMMENT,
  parseComment,
  sameWorkout,
  SESSIONS_COLLECTION,
  WORKOUT_KINDS,
  workoutText,
  type CommentRequest,
  type Workout,
  type WorkoutCollection,
} from './comments.ts'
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
import { EQUIPMENT, libraryOf, LOAD_STEP, MUSCLES, type LibraryExercise } from './library.ts'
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
  PLANS_COLLECTION,
  planData,
  scheduleMessage,
  targetOf,
  type AgendaDay,
} from './schedule.ts'
import {
  agendaWithPlan,
  canonical,
  changeCode,
  changedPlan,
  DEFAULT_REST_SEC,
  DEFAULT_WARMUP_REST_SEC,
  exercisesOf,
  idInCode,
  isWalk,
  MAX_EXERCISES,
  MAX_NAME,
  MAX_NOTES,
  MAX_SETS,
  parseCode,
  parsePlan,
  PLAN_DAYS_AHEAD,
  planText,
  templateChanges,
  templateData,
  templateHead,
  templateName,
  templateText,
  TEMPLATES_COLLECTION,
} from './workouts.ts'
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
  /**
   * Changes a record of the user (or marks it deleted) only while it is still at the version read, `was`
   * (its updatedAt), and stamps it a millisecond later. So an edit still waiting on a device, which the
   * server can't see, is newer than this one and stays, as the app's sync keeps the newest. False when
   * nothing changed: another version is there, or the database's rules hid it. Throws RefusedWrite when
   * the rules refuse the new row.
   */
  change(token: string, record: SavedRecord, was: number, deleted?: boolean): Promise<boolean>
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
    'Marca, muda ou tira no app Fitness a hora de um treino planejado da agenda: uma corrida do treinador, uma musculação ou uma caminhada, de hoje em diante. Leia antes a agenda com ler_agenda, que dá a chave de cada treino, e use quando o usuário pedir para marcar ou mudar o horário de um treino, ou quando uma rotina dele pedir. O dia do treino não muda (a corrida vem do treinador; a musculação troca de dia pela planejar_treino). Depois, conte o que foi marcado.',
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

/** Changes a record as it was read (Backend.change): nothing when it did, or the tool error to give Claude. */
async function changeRecord(
  record: SavedRecord,
  stored: StoredRecord,
  token: string,
  backend: Backend,
  messages: { changed: string; refused: string },
  deleted = false,
): Promise<ToolResult | undefined> {
  if (stored.updatedAt === undefined) throw new Error(`${record.collection} ${record.id} came without its updated_at`)
  if (await backend.change(token, record, stored.updatedAt, deleted)) return undefined
  // The row was there a moment ago: either the app changed it since, or the rules hid it from the token.
  const now = await oneRecord(token, backend, record.collection, record.id)
  return toolError(now?.updatedAt === stored.updatedAt ? messages.refused : messages.changed)
}

const oneRecord = async (token: string, backend: Backend, collection: string, id: string): Promise<StoredRecord | undefined> =>
  (await backend.records(token, { collection, day: 'id', id, offset: 0, limit: 1, count: false })).rows[0]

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
      const problem = await changeRecord({ collection: PLANS_COLLECTION, id: target.id, data: planData(entry, stored.data) }, stored, token, backend, {
        changed: 'O treino acabou de mudar no app. Leia a agenda de novo e tente outra vez.',
        refused: REFUSED_SCHEDULE,
      })
      if (problem) return problem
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

// --- The gym templates and the planned gym workouts ---------------------------------------------------

/** How the two saving tools work, in their descriptions: the user sees every change before it is saved. */
const PREVIEW_FIRST =
  'Funciona em duas chamadas. A primeira, sem "codigo", não salva nada: devolve a prévia do que muda e um codigo. Mostre essa mudança ao usuário, com as palavras dele e os números, e espere ele aprovar. Só depois do sim dele a essa prévia, chame de novo com os mesmos dados e o codigo. Nunca mande o codigo sem o usuário ter visto e aprovado a prévia, nem numa rotina sem ele presente; se ele pedir outra coisa, faça uma prévia nova.'

const CODE_ARG = {
  type: 'string',
  description: 'Só na segunda chamada, depois de o usuário aprovar: o codigo que veio na prévia. Os outros dados vão iguais aos da prévia.',
}

export const TEMPLATES_TOOL = {
  name: 'ler_fichas',
  title: 'Ler fichas de musculação',
  description:
    'As fichas de musculação do usuário no app Fitness, com o nome de cada exercício, as séries, as cargas e os descansos, e os ids que a salvar_ficha e a planejar_treino usam. Sem ficha, vêm as ativas inteiras e o nome das arquivadas; com ficha, só aquela. Leia sempre a ficha antes de editá-la.',
  inputSchema: {
    type: 'object',
    properties: { ficha: { type: 'string', minLength: 1, description: 'O id de uma ficha, para ler só ela (também as arquivadas).' } },
    additionalProperties: false,
  },
  annotations: { title: 'Ler fichas de musculação', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}

export const EXERCISES_TOOL = {
  name: 'ler_exercicios',
  title: 'Ler exercícios de musculação',
  description:
    'Os exercícios de musculação que o usuário tem no app Fitness (os que vêm com o app e os que ele criou), com o id que a salvar_ficha usa, o grupo muscular e como as séries são anotadas. Vêm também o equipamento e, quando ele informou, o passo da carga. Use para achar o exercício certo antes de montar uma ficha. Um exercício que não está aqui se cria com a salvar_exercicio.',
  inputSchema: {
    type: 'object',
    properties: {
      busca: { type: 'string', maxLength: 80, description: 'Parte do nome: "elevação lateral", "supino".' },
      grupo: { type: 'string', enum: Object.keys(MUSCLES), description: 'Só um grupo muscular: shoulders (ombros), chest (peito), back (costas)…' },
    },
    additionalProperties: false,
  },
  annotations: { title: 'Ler exercícios de musculação', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}

export const SAVE_TEMPLATE_TOOL = {
  name: 'salvar_ficha',
  title: 'Criar ou editar ficha',
  description: `Cria uma ficha de musculação no app Fitness, ou edita uma que existe: nome, observações, exercícios, séries, cargas e descansos. Use quando o usuário pedir. ${PREVIEW_FIRST} Leia antes a ficha com ler_fichas e ache os exercícios com ler_exercicios. Os treinos já feitos não mudam. Uma ficha nova entra no fim do rodízio das fichas ativas. Na hora do treino, o app sugere a carga da última vez que ele fez o exercício; a carga da ficha vale como alvo e para um exercício que ele ainda não fez. Arquivar e apagar fichas é no app.`,
  inputSchema: {
    type: 'object',
    properties: {
      ficha: { type: 'string', minLength: 1, description: 'O id da ficha a editar, como na ler_fichas (ficha=…). Sem ele, cria uma ficha nova.' },
      nome: { type: 'string', minLength: 1, maxLength: MAX_NAME, description: 'O nome. Obrigatório numa ficha nova; na edição, só se mudar.' },
      observacoes: { type: 'string', maxLength: MAX_NOTES, description: 'As observações da ficha. Na edição, só se mudarem; "" apaga.' },
      exercicios: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_EXERCISES,
        description:
          'A lista inteira de exercícios, na ordem. Na edição, só se ela mudar: um exercício que já está na ficha vai com a chave dele, e o que não for dito nele fica como está; quem fica fora da lista sai da ficha.',
        items: {
          type: 'object',
          properties: {
            chave: { type: 'string', minLength: 1, description: 'A chave do exercício que já está na ficha, como na ler_fichas (chave=…). Sem ela, é um exercício novo.' },
            exercicio: { type: 'string', minLength: 1, description: 'O id do exercício, como na ler_exercicios. Com chave, só para trocar por outro (aí mande também as series).' },
            series: {
              type: 'array',
              minItems: 1,
              maxItems: MAX_SETS,
              description: 'Todas as séries do exercício, uma por item, com as de aquecimento primeiro. Obrigatório num exercício novo.',
              items: {
                type: 'object',
                properties: {
                  aquecimento: { type: 'boolean', default: false, description: 'true numa série de aquecimento, que não conta no volume.' },
                  reps: { type: 'integer', minimum: 1, description: 'As repetições.' },
                  reps_max: { type: 'integer', minimum: 1, description: 'Para uma faixa, como 8 a 12: aqui vai o 12.' },
                  carga_kg: { type: 'number', minimum: 0, description: 'A carga em kg, nos exercícios com carga.' },
                  duracao_s: { type: 'integer', minimum: 1, description: 'Nos exercícios por tempo, os segundos, no lugar das repetições.' },
                },
                additionalProperties: false,
              },
            },
            descanso_s: { type: 'integer', minimum: 0, description: `O descanso depois de cada série, em segundos. Num exercício novo, sem ele, ${DEFAULT_REST_SEC}.` },
            descanso_aquecimento_s: { type: 'integer', minimum: 0, description: `O descanso depois do aquecimento, em segundos. Num exercício novo, sem ele, ${DEFAULT_WARMUP_REST_SEC}.` },
            observacao: { type: 'string', maxLength: MAX_NOTES, description: 'Uma observação do exercício, como "pegada fechada". "" apaga.' },
            biset_com_proximo: { type: 'boolean', description: 'true para alternar com o exercício seguinte, em bi-set.' },
          },
          additionalProperties: false,
        },
      },
      codigo: CODE_ARG,
    },
    additionalProperties: false,
  },
  annotations: { title: 'Criar ou editar ficha', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
}

const MAX_STEP_KG = 50

export const SAVE_EXERCISE_TOOL = {
  name: 'salvar_exercicio',
  title: 'Criar ou editar exercício',
  description: `Cria um exercício de musculação no app Fitness, ou edita um que existe: nome, grupo muscular, equipamento, observações e o passo da carga (de quanto em quanto a carga sobe nele, que é o que a sugestão de subir a carga e os botões de carga usam). Use quando o usuário pedir. ${PREVIEW_FIRST} Ache antes o exercício com ler_exercicios, para não criar um que já existe. Os treinos já feitos e as fichas não mudam. O piso de repetições da sugestão de carga não fica aqui: é o começo da faixa de cada série na ficha (reps na salvar_ficha). Apagar um exercício, trocar as fotos dele e mudar como ele é anotado são no app.`,
  inputSchema: {
    type: 'object',
    properties: {
      exercicio: { type: 'string', minLength: 1, description: 'O id do exercício a editar, como na ler_exercicios (exercicio=…). Sem ele, cria um exercício novo.' },
      nome: { type: 'string', minLength: 1, maxLength: MAX_NAME, description: 'O nome. Obrigatório num exercício novo; na edição, só se mudar.' },
      grupo: { type: 'string', enum: Object.keys(MUSCLES), description: 'O grupo muscular: chest (peito), back (costas), shoulders (ombros)… Obrigatório num exercício novo.' },
      equipamento: {
        type: 'string',
        enum: Object.keys(EQUIPMENT),
        description: 'barbell (barra), dumbbell (halteres), machine (máquina), cable (polia), smith, bodyweight (peso do corpo), kettlebell, band (elástico) ou other. Obrigatório num exercício novo.',
      },
      tipo: {
        type: 'string',
        enum: ['weight_reps', 'reps', 'time'],
        description: 'Só num exercício novo, como as séries são anotadas: weight_reps (carga e repetições, o comum), reps (só repetições) ou time (por tempo).',
      },
      passo_carga_kg: {
        type: 'number',
        minimum: 0,
        maximum: MAX_STEP_KG,
        description: 'De quanto em quanto a carga sobe neste exercício, em kg (5 numa máquina de placas de 5 kg). Só nos exercícios com carga. 0 volta ao comum do equipamento.',
      },
      observacoes: { type: 'string', maxLength: MAX_NOTES, description: 'As observações do exercício. Na edição, só se mudarem; "" apaga.' },
      codigo: CODE_ARG,
    },
    additionalProperties: false,
  },
  annotations: { title: 'Criar ou editar exercício', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
}

export const PLAN_TOOL = {
  name: 'planejar_treino',
  title: 'Planejar treino de musculação',
  description: `Marca um treino de musculação num dia do app Fitness, muda um que está planejado (o dia, a ficha ou a hora) ou o tira do dia, de hoje até ${PLAN_DAYS_AHEAD} dias à frente. Use quando o usuário pedir. ${PREVIEW_FIRST} Leia antes a agenda com ler_agenda e as fichas com ler_fichas. Só vale para musculação: as corridas vêm do treinador, as caminhadas mudam no app, e um treino já feito fica como está. Para mudar só a hora, também serve a agendar_horario.`,
  inputSchema: {
    type: 'object',
    properties: {
      acao: { type: 'string', enum: ['marcar', 'mudar', 'tirar'], description: 'marcar: um treino novo. mudar: outro dia, outra ficha ou outra hora. tirar: sai do dia.' },
      plano: { type: 'string', minLength: 1, description: 'Em mudar e tirar: o treino planejado, a chave que a ler_agenda mostra (treino=plan-…).' },
      data: { type: 'string', pattern: DAY_PATTERN, description: 'O dia, AAAA-MM-DD. Em marcar, o dia do treino; em mudar, o dia novo.' },
      ficha: { type: 'string', minLength: 1, description: 'O id da ficha, como na ler_fichas (ficha=…). Em mudar, só para trocar de ficha.' },
      horario: {
        type: 'string',
        pattern: '^(([01]\\d|2[0-3]):[0-5]\\d)?$',
        description: 'A hora, HH:MM no horário de Brasília. Sem ela, em marcar fica sem hora e em mudar fica como está; "" tira a hora.',
      },
      codigo: CODE_ARG,
    },
    required: ['acao'],
    additionalProperties: false,
  },
  annotations: { title: 'Planejar treino de musculação', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
}

const REFUSED_EXERCISES =
  'O servidor do app não deixou salvar: falta aplicar no Supabase o SQL que deixa o Claude criar e editar exercícios (veja "Conector do Claude" no README do app).'

const REFUSED_WORKOUTS =
  'O servidor do app não deixou salvar: falta aplicar no Supabase o SQL que deixa o Claude editar fichas e planejar treinos (veja "Conector do Claude" no README do app).'

/** After a save: when it shows, and whose edit stays when he had one waiting on a device. */
const SYNC_NOTE = 'Chega aos aparelhos na próxima sincronização (com o app aberto, em até 1 minuto).'
const PHONE_WINS =
  'Se ele tiver mexido nisso num aparelho antes de sincronizar, fica a edição dele, e esta mudança não entra.'

const ok = (...lines: string[]): ToolResult => ({ content: [{ type: 'text', text: lines.join('\n') }] })

/** The preview, and why the code given isn't its own when one was given. */
const preview = (code: string, wrong: boolean, lines: string[]): ToolResult => ({
  content: [
    {
      type: 'text',
      text: [
        wrong
          ? 'NADA FOI SALVO: o codigo não é desta mudança. Ou os dados desta chamada não são os da prévia, ou isso mudou no app depois dela. Mostre esta prévia nova ao usuário e espere ele aprovar.'
          : 'PRÉVIA: nada foi salvo ainda. Mostre ao usuário e espere ele aprovar.',
        '',
        ...lines,
        '',
        `Depois do sim dele, chame de novo com os mesmos dados e codigo=${code}`,
      ].join('\n'),
    },
  ],
  ...(wrong && { isError: true }),
})

const libraryFor = async (token: string, backend: Backend): Promise<Map<string, LibraryExercise>> =>
  libraryOf(await allRecords(token, backend, 'exercises'))

const byOrder = (a: StoredRecord, b: StoredRecord) => Number(a.data.order ?? 0) - Number(b.data.order ?? 0)

/** Runs a tool of the gym workouts, turning a failure of the database into what Claude can say. */
async function workoutTool(what: string, run: () => Promise<ToolResult>, refused = REFUSED_WORKOUTS): Promise<ToolResult> {
  try {
    return await run()
  } catch (error) {
    console.error(`mcp: ${what} failed`, error instanceof Error ? error.message : error)
    if (error instanceof RefusedWrite) return toolError(refused)
    return toolError('Não foi possível falar com o servidor do app. Tente de novo em instantes, com os mesmos dados: nada se duplica.')
  }
}

export const readTemplates = (args: unknown, token: string, backend: Backend): Promise<ToolResult> =>
  workoutTool('templates read', async () => {
    const { ficha } = (args ?? {}) as Record<string, unknown>
    if (ficha !== undefined && (typeof ficha !== 'string' || !ficha.trim())) return toolError('A ficha vai pelo id, como vem na lista (ficha=…).')
    const [rows, library] = await Promise.all([allRecords(token, backend, TEMPLATES_COLLECTION), libraryFor(token, backend)])
    rows.sort(byOrder)
    if (ficha !== undefined) {
      const row = rows.find(({ id }) => id === (ficha as string).trim())
      if (!row) return toolError(`Não há ficha ${ficha} no app. Veja as fichas chamando sem ficha.`)
      return ok(templateHead(row.id, row.data), ...templateText(row.data, library, true))
    }
    const active = rows.filter(({ data }) => data.archived !== 1)
    const archived = rows.filter(({ data }) => data.archived === 1)
    return ok(
      active.length > 0 ? 'Fichas ativas, na ordem do rodízio:' : 'Nenhuma ficha ativa.',
      ...active.flatMap(({ id, data }) => ['', templateHead(id, data), ...templateText(data, library, true)]),
      ...(archived.length > 0 ? ['', `Arquivadas: ${archived.map(({ id, data }) => `${templateName(data)} (ficha=${id})`).join('; ')}.`] : []),
    )
  })

const EXERCISE_TYPES = { weight_reps: 'carga e repetições', reps: 'só repetições', time: 'por tempo' }

export const readExercises = (args: unknown, token: string, backend: Backend): Promise<ToolResult> =>
  workoutTool('exercises read', async () => {
    const { busca, grupo } = (args ?? {}) as Record<string, unknown>
    if (busca !== undefined && typeof busca !== 'string') return toolError('A busca é um texto, parte do nome.')
    if (grupo !== undefined && (typeof grupo !== 'string' || !Object.prototype.hasOwnProperty.call(MUSCLES, grupo))) {
      return toolError(`O grupo é um destes: ${Object.keys(MUSCLES).join(', ')}.`)
    }
    const words = normalize(busca ?? '').split(' ').filter(Boolean)
    const found = [...(await libraryFor(token, backend)).values()]
      .filter((exercise) => (grupo === undefined || exercise.muscle === grupo) && (words.length === 0 || matches(exercise.name, words)))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    if (found.length === 0) return ok('Nenhum exercício assim no app. Tente outro nome; um exercício novo se cria no app.')
    return ok(
      `${found.length} ${found.length === 1 ? 'exercício' : 'exercícios'}:`,
      ...found.map((exercise) => `- ${exerciseText(exercise)}. exercicio=${exercise.id}`),
    )
  })

const kg = (value: number) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(value)

/** An exercise in a line: "Supino na máquina (Peito, Máquina, carga e repetições; passo da carga 5 kg)". */
function exerciseText({ name, muscle, equipment, type, loadStepKg, notes }: Omit<LibraryExercise, 'id'>): string {
  const step = type === 'weight_reps' && loadStepKg ? `; passo da carga ${kg(loadStepKg)} kg` : ''
  const group = (MUSCLES as Record<string, string>)[muscle] ?? 'sem grupo'
  return `${name} (${group}, ${EQUIPMENT[equipment] ?? 'sem equipamento'}, ${EXERCISE_TYPES[type]}${step}${notes ? `; obs.: ${notes}` : ''})`
}

const has = (map: object, key: unknown): key is string => typeof key === 'string' && Object.prototype.hasOwnProperty.call(map, key)

/** The exercise's record with what the call tells put over `base` (what is stored, or nothing), or what is wrong. */
function exerciseData(input: Record<string, unknown>, base: Record<string, unknown> | undefined): Record<string, unknown> | string {
  const { nome, grupo, equipamento, tipo, passo_carga_kg: passo, observacoes } = input
  const data: Record<string, unknown> = { ...base }
  if (base && [nome, grupo, equipamento, passo, observacoes].every((value) => value === undefined)) {
    return 'Diga o que muda no exercício: nome, grupo, equipamento, passo_carga_kg ou observacoes.'
  }
  if (nome !== undefined) {
    if (typeof nome !== 'string' || !nome.trim() || nome.trim().length > MAX_NAME) return `O nome é um texto de até ${MAX_NAME} letras.`
    data.name = nome.trim()
  } else if (!base) return 'Falta o nome do exercício novo.'
  if (grupo !== undefined) {
    if (!has(MUSCLES, grupo)) return `O grupo é um destes: ${Object.keys(MUSCLES).join(', ')}.`
    data.muscle = grupo
  } else if (!base) return `Falta o grupo muscular do exercício novo: ${Object.keys(MUSCLES).join(', ')}.`
  if (equipamento !== undefined) {
    if (!has(EQUIPMENT, equipamento)) return `O equipamento é um destes: ${Object.keys(EQUIPMENT).join(', ')}.`
    data.equipment = equipamento
  } else if (!base) return `Falta o equipamento do exercício novo: ${Object.keys(EQUIPMENT).join(', ')}.`
  if (tipo !== undefined) {
    if (!has(EXERCISE_TYPES, tipo)) return 'O tipo é weight_reps (carga e repetições), reps (só repetições) ou time (por tempo).'
    if (base && tipo !== (base.type ?? 'weight_reps')) return 'Como o exercício é anotado muda no app, no cadastro dele: as fichas e os treinos feitos dependem disso.'
    data.type = tipo
  } else if (!base) data.type = 'weight_reps'
  if (observacoes !== undefined) {
    if (typeof observacoes !== 'string' || observacoes.length > MAX_NOTES) return `As observações são um texto de até ${MAX_NOTES} letras.`
    if (observacoes.trim()) data.notes = observacoes.trim()
    else delete data.notes
  }
  if (passo !== undefined) {
    if (typeof passo !== 'number' || !Number.isFinite(passo) || passo < 0 || passo > MAX_STEP_KG) return `O passo_carga_kg vai em kg, de 0 a ${MAX_STEP_KG}.`
    if (passo > 0 && data.type !== 'weight_reps') return 'Esse exercício não leva carga: o passo da carga só vale nos de carga e repetições.'
    if (passo > 0) data.loadStepKg = passo
    else delete data.loadStepKg
  }
  return data
}

const asExercise = (data: Record<string, unknown>): LibraryExercise => libraryOf([{ id: '', data }]).get('')!

/** The step the app takes for an exercise: its own, or its equipment's. */
const stepText = ({ type, equipment, loadStepKg }: LibraryExercise): string =>
  type !== 'weight_reps'
    ? 'não leva carga'
    : loadStepKg
      ? `${kg(loadStepKg)} kg`
      : LOAD_STEP[equipment]
        ? `${kg(LOAD_STEP[equipment])} kg (o comum do equipamento)`
        : 'nenhum'

function exerciseChanges(before: LibraryExercise, after: LibraryExercise): string[] {
  const group = (muscle: string) => (MUSCLES as Record<string, string>)[muscle] ?? 'sem grupo'
  const pairs: [string, string, string][] = [
    ['Nome', before.name, after.name],
    ['Grupo', group(before.muscle), group(after.muscle)],
    ['Equipamento', EQUIPMENT[before.equipment] ?? 'nenhum', EQUIPMENT[after.equipment] ?? 'nenhum'],
    ['Passo da carga', stepText(before), stepText(after)],
    ['Observações', before.notes ?? 'nenhuma', after.notes ?? 'nenhuma'],
  ]
  return pairs.filter(([, was, is]) => was !== is).map(([what, was, is]) => `${what}: ${was} → ${is}`)
}

const EXERCISES_COLLECTION = 'exercises' as const

export const saveExercise = (args: unknown, token: string, backend: Backend, now: Date): Promise<ToolResult> =>
  workoutTool(
    'exercise save',
    async () => {
      const input = (args ?? {}) as Record<string, unknown>
      const parsed = parseCode(input)
      if (typeof parsed === 'string') return toolError(parsed)
      if (input.exercicio !== undefined && (typeof input.exercicio !== 'string' || !input.exercicio.trim())) {
        return toolError('O exercício vai pelo id, como vem na ler_exercicios (exercicio=…).')
      }
      const rows = await allRecords(token, backend, EXERCISES_COLLECTION)
      const library = libraryOf(rows)

      if (input.exercicio === undefined) {
        const id = idInCode(parsed.code) ?? crypto.randomUUID()
        const data = exerciseData(input, undefined)
        if (typeof data === 'string') return toolError(data)
        const exercise = asExercise(data)
        if (rows.some((row) => row.id === id)) return ok(`O exercício "${exercise.name}" já estava salvo por esta mesma chamada; nada se repetiu. exercicio=${id}`)
        const code = await changeCode(id, data)
        if (parsed.code !== code) {
          const same = [...library.values()].find(({ name }) => normalize(name) === normalize(exercise.name))
          return preview(code, parsed.code !== undefined, [
            'Exercício novo:',
            exerciseText(exercise),
            `Passo da carga: ${stepText(exercise)}.`,
            ...(same ? [`Já há um exercício com esse nome (exercicio=${same.id}).`] : []),
          ])
        }
        if (!(await backend.add(token, [{ collection: EXERCISES_COLLECTION, id, data }], now.getTime()))) {
          return toolError('Esse exercício já foi criado e depois apagado no app. Para criar outro, faça uma prévia nova.')
        }
        return ok('Exercício criado no app.', `${exerciseText(exercise)}. exercicio=${id}`, SYNC_NOTE)
      }

      const id = input.exercicio.trim()
      const known = library.get(id)
      if (!known) return toolError(`Não há exercício ${id} no app (pode ter sido apagado). Ache o exercício com ler_exercicios.`)
      // One of the app's own, never edited, has no record on the server: the edit is its first.
      const stored = rows.find((row) => row.id === id)
      const base = stored?.data ?? { name: known.name, muscle: known.muscle, equipment: known.equipment, type: known.type }
      const data = exerciseData(input, base)
      if (typeof data === 'string') return toolError(data)
      if (canonical(data) === canonical(base)) return ok(`O exercício "${known.name}" já está assim no app; não há nada a salvar.`)
      const exercise = asExercise(data)
      const changes = exerciseChanges(asExercise(base), exercise)
      const code = await changeCode(stored?.updatedAt ?? 0, { id, data })
      if (parsed.code !== code) {
        return preview(code, parsed.code !== undefined, [`Mudanças no exercício "${known.name}":`, ...changes.map((line) => `- ${line}`), '', 'Como ele fica:', exerciseText(exercise)])
      }
      const changed = 'Nada foi salvo: o exercício acabou de mudar no app. Leia de novo com ler_exercicios e faça outra prévia.'
      if (!stored) {
        if (!(await backend.add(token, [{ collection: EXERCISES_COLLECTION, id, data }], now.getTime()))) return toolError(changed)
      } else {
        const problem = await changeRecord({ collection: EXERCISES_COLLECTION, id, data }, stored, token, backend, { changed, refused: REFUSED_EXERCISES })
        if (problem) return problem
      }
      return ok(`Exercício "${exercise.name}" salvo no app.`, ...changes.map((line) => `- ${line}`), SYNC_NOTE, PHONE_WINS)
    },
    REFUSED_EXERCISES,
  )

export const saveTemplate = (args: unknown, token: string, backend: Backend, now: Date): Promise<ToolResult> =>
  workoutTool('template save', async () => {
    const input = (args ?? {}) as Record<string, unknown>
    const parsed = parseCode(input)
    if (typeof parsed === 'string') return toolError(parsed)
    if (input.ficha !== undefined && (typeof input.ficha !== 'string' || !input.ficha.trim())) return toolError('A ficha vai pelo id, como vem na ler_fichas (ficha=…).')
    const [rows, library] = await Promise.all([allRecords(token, backend, TEMPLATES_COLLECTION), libraryFor(token, backend)])

    if (input.ficha === undefined) {
      const id = idInCode(parsed.code) ?? crypto.randomUUID()
      // The end of the list, as the app puts a new one.
      const order = rows.length > 0 ? Math.max(...rows.map(({ data }) => Number(data.order ?? 0))) + 1 : 0
      const data = await templateData(input, id, undefined, order, library)
      if (typeof data === 'string') return toolError(data)
      if (rows.some((row) => row.id === id)) return ok(`A ficha "${templateName(data)}" já estava salva por esta mesma chamada; nada se repetiu. ficha=${id}`)
      const { order: _order, ...content } = data
      const code = await changeCode(id, content)
      const text = [templateHead(id, data), ...templateText(data, library, false)]
      if (parsed.code !== code) {
        const same = rows.find((row) => row.data.archived !== 1 && normalize(templateName(row.data)) === normalize(templateName(data)))
        return preview(code, parsed.code !== undefined, [
          'Ficha nova:',
          ...text,
          'Ela entra no fim do rodízio das fichas ativas.',
          ...(same ? [`Já há uma ficha ativa com esse nome (ficha=${same.id}).`] : []),
        ])
      }
      if (!(await backend.add(token, [{ collection: TEMPLATES_COLLECTION, id, data }], now.getTime()))) {
        return toolError('Essa ficha já foi criada e depois apagada no app. Para criar outra, faça uma prévia nova.')
      }
      return ok('Ficha criada no app.', ...text, SYNC_NOTE)
    }

    const id = input.ficha.trim()
    const stored = rows.find((row) => row.id === id)
    if (!stored) return toolError(`Não há ficha ${id} no app (pode ter sido apagada). Veja as fichas com ler_fichas.`)
    const data = await templateData(input, id, stored.data, 0, library)
    if (typeof data === 'string') return toolError(data)
    if (canonical(data) === canonical(stored.data)) return ok(`A ficha "${templateName(data)}" já está assim no app; não há nada a salvar.`)
    const code = await changeCode(stored.updatedAt ?? 0, { id, data })
    const changes = templateChanges(stored.data, data, library)
    if (parsed.code !== code) {
      return preview(code, parsed.code !== undefined, [
        `Mudanças na ficha "${templateName(stored.data)}":`,
        ...changes.map((line) => `- ${line}`),
        '',
        'Como ela fica:',
        templateHead(id, data),
        ...templateText(data, library, false),
      ])
    }
    const problem = await changeRecord({ collection: TEMPLATES_COLLECTION, id, data }, stored, token, backend, {
      changed: 'Nada foi salvo: a ficha acabou de mudar no app. Leia de novo com ler_fichas e faça outra prévia.',
      refused: REFUSED_WORKOUTS,
    })
    return problem ?? ok(`Ficha "${templateName(data)}" salva no app.`, ...changes.map((line) => `- ${line}`), SYNC_NOTE, PHONE_WINS)
  })

export const planWorkout = (args: unknown, token: string, backend: Backend, now: Date): Promise<ToolResult> =>
  workoutTool('workout plan', async () => {
    const input = (args ?? {}) as Record<string, unknown>
    const today = dayIn(now)
    const parsed = parseCode(input)
    if (typeof parsed === 'string') return toolError(parsed)
    const request = parsePlan(input, today)
    if (typeof request === 'string') return toolError(request)

    const stored = request.action === 'marcar' ? undefined : await oneRecord(token, backend, PLANS_COLLECTION, request.planId)
    if (request.action !== 'marcar') {
      if (!stored) return toolError('Esse treino não está planejado no app (pode ter sido tirado do dia). Leia a agenda de novo com ler_agenda.')
      if (isWalk(stored.id, stored.data)) return toolError('Essa é uma caminhada: ela muda no app, na agenda. Aqui só a musculação.')
      if (String(stored.data.date) < today) return toolError(`Esse treino é de ${dayText(String(stored.data.date))}, que já passou: ele fica como está.`)
    }

    const id = stored?.id ?? idInCode(parsed.code) ?? crypto.randomUUID()
    const data =
      request.action === 'marcar'
        ? { date: request.date, templateId: request.templateId, ...(request.time && { time: request.time }) }
        : request.action === 'mudar'
          ? changedPlan(stored!.data, request)
          : stored!.data
    const day = String(data.date)
    const oldDay = String(stored?.data.date ?? day)
    const [first, last] = oldDay < day ? [oldDay, day] : [day, oldDay]
    const [templates, plans, sessions, agenda] = await Promise.all([
      allRecords(token, backend, TEMPLATES_COLLECTION),
      backend.records(token, { collection: PLANS_COLLECTION, day: 'date', from: day, to: day, offset: 0, limit: 100, count: false }),
      backend.records(token, { collection: 'workoutSessions', day: 'date', from: first, to: last, offset: 0, limit: 200, count: false }),
      agendaDays(token, backend, first, last),
    ])
    const nameOf = (templateId: unknown) => {
      const template = templates.find((row) => row.id === templateId)
      return template ? templateName(template.data) : 'Ficha apagada'
    }

    // Done, or in progress: a workout of that template on that day, as the app matches them, or the
    // watch's own activity, which only the published agenda tells.
    const done = (plan: Record<string, unknown>) => sessions.rows.some((row) => row.data.date === plan.date && row.data.templateId === plan.templateId)
    const status = agenda.find((found) => found.date === oldDay)?.items.find((item) => item.key === `plan-${id}`)?.status
    if (stored && (done(stored.data) || status === 'done' || status === 'active')) {
      return toolError('Esse treino já foi feito (ou está em andamento): ele fica como está.')
    }
    if (request.action !== 'tirar') {
      const template = templates.find((row) => row.id === data.templateId)
      if (!template) return toolError(`Não há ficha ${String(data.templateId)} no app. Veja as fichas com ler_fichas.`)
      if (exercisesOf(template.data).length === 0) return toolError(`A ficha "${templateName(template.data)}" está sem exercícios. Escolha outra, ou preencha essa com salvar_ficha.`)
      if (request.action === 'marcar' && plans.rows.some((row) => row.id === id)) return ok(`O treino ${planText(data, nameOf(data.templateId))} já estava marcado por esta mesma chamada; nada se repetiu.`)
      if (done(data)) return toolError(`O treino "${nameOf(data.templateId)}" já foi feito em ${dayText(day)}.`)
      if (plans.rows.some((row) => row.id !== id && !isWalk(row.id, row.data) && row.data.templateId === data.templateId)) {
        return toolError(`"${nameOf(data.templateId)}" já está planejado em ${dayText(day)}. Para mudar a hora dele, use mudar ou agendar_horario.`)
      }
    }
    if (request.action === 'mudar' && canonical(data) === canonical(stored!.data)) {
      return ok(`O treino já está assim no app: ${planText(data, nameOf(data.templateId))}. Não há nada a salvar.`)
    }

    const others = plans.rows.filter((row) => row.id !== id)
    const change = { action: request.action, id, data, others: others.map((row) => [row.id, row.updatedAt]) }
    const code = await changeCode(request.action === 'marcar' ? id : (stored!.updatedAt ?? 0), change)
    const planned = planText(data, nameOf(data.templateId))
    const what =
      request.action === 'marcar'
        ? `Marcar ${planned}.`
        : request.action === 'tirar'
          ? `Tirar da agenda ${planned}.`
          : `Mudar ${planText(stored!.data, nameOf(stored!.data.templateId))} para ${planned}.`
    if (parsed.code !== code) {
      const items = agenda.find((found) => found.date === day)?.items.filter((item) => item.key !== `plan-${id}` && item.kind !== 'rest') ?? []
      // A plan the app hasn't published yet is missing from the agenda.
      const missing = others.filter((row) => !isWalk(row.id, row.data) && !items.some((item) => item.key === `plan-${row.id}`))
      const also = [
        ...items.map((item) => `${item.title}${item.time ? ` às ${item.time}` : ''}`),
        ...missing.map((row) => `${nameOf(row.data.templateId)}${typeof row.data.time === 'string' ? ` às ${row.data.time}` : ''}`),
      ]
      return preview(code, parsed.code !== undefined, [what, ...(request.action !== 'tirar' && also.length > 0 ? [`Nesse dia também há: ${also.join('; ')}.`] : [])])
    }

    if (request.action === 'marcar') {
      if (!(await backend.add(token, [{ collection: PLANS_COLLECTION, id, data }], now.getTime()))) {
        return toolError('Esse treino já foi marcado e depois tirado no app. Para marcar de novo, faça uma prévia nova.')
      }
    } else {
      const messages = {
        changed: 'Nada foi salvo: o treino acabou de mudar no app. Leia a agenda de novo e faça outra prévia.',
        refused: REFUSED_WORKOUTS,
      }
      const problem = await changeRecord({ collection: PLANS_COLLECTION, id, data }, stored!, token, backend, messages, request.action === 'tirar')
      if (problem) return problem
    }

    // The published days too, so NoneTask and the next read show it; the app publishes its own later.
    const key = `plan-${id}`
    const time = 'time' in data && typeof data.time === 'string' ? data.time : undefined
    const item = { key, kind: 'gym', title: nameOf(data.templateId), status: 'planned', ...(time && { time }) }
    const published = await Promise.all(
      [...new Set([oldDay, day])].map(async (date) => {
        const found = agenda.find((one) => one.date === date)
        if (!found) return false
        const items = agendaWithPlan(found, key, date === day && request.action !== 'tirar' ? item : undefined)
        const record = { date, items, ...(found.builtAt !== undefined && { builtAt: found.builtAt }) }
        return backend.update(token, { collection: AGENDA_COLLECTION, id: date, data: record }, now.getTime()).catch((error) => {
          console.error('mcp: agenda update failed', error instanceof Error ? error.message : error)
          return false
        })
      }),
    )
    const result = request.action === 'marcar' ? `Treino marcado no app: ${planned}.` : request.action === 'tirar' ? `Treino tirado da agenda do app: ${planned}.` : `Treino mudado no app: ${planned}.`
    return ok(
      result,
      SYNC_NOTE,
      ...(request.action === 'marcar' ? [] : [PHONE_WINS]),
      ...(published.every(Boolean) ? [] : ['A agenda da ler_agenda e do NoneTask mostra a mudança quando o app for aberto.']),
    )
  })

// --- What the user says of a workout ----------------------------------------------------------------

export const COMMENT_TOOL = {
  name: 'comentar_treino',
  title: 'Comentar treino',
  description:
    'Grava no app Fitness o que o usuário conta de um treino que já fez, uma corrida, uma musculação ou outra atividade: o comentário, o esforço (1 a 10) e onde doeu, nos campos do "Como foi?" do app. Use quando ele contar como foi o treino e quiser registrar. O comentário vai com as palavras dele, sem resumir nem acrescentar nada; mande só o que ele disse, e não deduza o esforço nem a dor. Diga o treino pelo tipo e o dia, ou pelo id. Campos vazios são gravados na hora. Se algum já tiver outra coisa, nada é salvo: vem uma prévia da troca e um codigo; mostre a troca ao usuário e só depois do sim dele chame de novo com os mesmos dados e o codigo. Para juntar ao comentário que já existe, mande o texto inteiro. Chamar de novo com os mesmos dados serve para conferir: se já estiver gravado, nada muda; se uma edição feita no celular tiver tomado o lugar, os campos vazios são gravados outra vez. Isso não manda nada ao treinador nem muda os números do treino; apagar um comentário é no app.',
  inputSchema: {
    type: 'object',
    properties: {
      tipo: { type: 'string', enum: Object.keys(WORKOUT_KINDS), description: 'Qual treino do dia: corrida, musculacao ou outro (caminhada, pedal…). Obrigatório sem "treino".' },
      data: { type: 'string', pattern: DAY_PATTERN, description: 'O dia do treino, AAAA-MM-DD. Sem ela, hoje no horário de Brasília.' },
      treino: {
        type: 'string',
        minLength: 1,
        description: 'O id do treino, como na ler_registros (em activities ou workoutSessions), quando houver mais de um do mesmo tipo no dia.',
      },
      comentario: { type: 'string', minLength: 1, maxLength: MAX_COMMENT, description: 'O comentário inteiro, com as palavras do usuário.' },
      esforco: { type: 'integer', minimum: 1, maximum: 10, description: 'O esforço que ele deu, de 1 (muito leve) a 10 (no limite).' },
      desconforto: {
        type: 'array',
        minItems: 1,
        items: { type: 'string', enum: Object.keys(DISCOMFORT_AREAS) },
        description: `Onde ele disse que doeu ou incomodou: ${Object.entries(DISCOMFORT_AREAS)
          .map(([area, label]) => `${area} (${label.toLowerCase()})`)
          .join(', ')}. Só cansaço não é desconforto, e um lugar que não está na lista vai no comentário.`,
      },
      codigo: { type: 'string', description: 'Só quando a chamada anterior devolveu uma prévia, depois de o usuário aprovar: o codigo dela.' },
    },
    additionalProperties: false,
  },
  annotations: { title: 'Comentar treino', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
}

const REFUSED_COMMENT =
  'O servidor do app não deixou gravar: falta aplicar no Supabase o SQL que deixa o Claude comentar os treinos (veja "Conector do Claude" no README do app).'

/** The workout the call is about, or why there isn't one. */
async function workoutToComment(request: CommentRequest, token: string, backend: Backend): Promise<Workout | string> {
  const ofDay = async (collection: WorkoutCollection, from: string, to: string): Promise<Workout[]> =>
    (await backend.records(token, { collection, day: 'date', from, to, offset: 0, limit: 100, count: false })).rows.map((row) => ({ ...row, collection }))

  if (request.id !== undefined) {
    const session = await oneRecord(token, backend, SESSIONS_COLLECTION, request.id)
    if (session) {
      if (typeof session.data.endedAt !== 'number') return 'Esse treino ainda está em andamento no app: comente depois de terminar.'
      return { ...session, collection: SESSIONS_COLLECTION }
    }
    const activity = await oneRecord(token, backend, ACTIVITIES_COLLECTION, request.id)
    if (!activity) return `Não há treino ${request.id} no app. Veja os treinos com ler_registros (activities e workoutSessions).`
    // The watch's copy of a gym workout: the app shows, and takes, the comment on the workout.
    const day = String(activity.data.date)
    const same = (await ofDay(SESSIONS_COLLECTION, shiftDay(day, -1), day)).find(({ data }) => sameWorkout(data, activity.data))
    return same ?? { ...activity, collection: ACTIVITIES_COLLECTION }
  }

  const [activities, sessions] = await Promise.all([
    ofDay(ACTIVITIES_COLLECTION, request.day, request.day),
    ofDay(SESSIONS_COLLECTION, shiftDay(request.day, -1), request.day),
  ])
  const found = commentable(activities, sessions).filter((workout) => workout.data.date === request.day && kindOf(workout) === request.kind)
  if (found.length === 1) return found[0]
  const kind = WORKOUT_KINDS[request.kind!]
  if (found.length > 1) {
    return [`Há mais de um treino do tipo ${kind} em ${dayText(request.day)}. Diga qual em "treino":`, ...found.map((workout) => `- ${workoutText(workout)}. treino=${workout.id}`)].join('\n')
  }
  return `Não há treino terminado do tipo ${kind} em ${dayText(request.day)} no servidor. Se ele acabou de treinar, falta o app buscar o treino: peça para abrir o app e tente de novo.`
}

export const commentWorkout = (args: unknown, token: string, backend: Backend, now: Date): Promise<ToolResult> =>
  workoutTool(
    'workout comment',
    async () => {
      const input = (args ?? {}) as Record<string, unknown>
      const parsed = parseCode(input)
      if (typeof parsed === 'string') return toolError(parsed)
      const request = parseComment(input, now)
      if (typeof request === 'string') return toolError(request)
      const workout = await workoutToComment(request, token, backend)
      if (typeof workout === 'string') return toolError(workout)

      const { collection, id } = workout
      const name = `${workoutText(workout)}. treino=${id}`
      const change = commentChange(workout.data, request.feedback)
      if (!change) return ok('Já está gravado assim no app; nada mudou.', name)
      const { data, lines, replaces } = change
      if (replaces) {
        const code = await changeCode(workout.updatedAt ?? 0, { id, data })
        if (parsed.code !== code) return preview(code, parsed.code !== undefined, ['Troca no que já estava gravado:', name, ...lines.map((line) => `- ${line}`)])
      }
      const problem = await changeRecord({ collection, id, data }, workout, token, backend, {
        changed: 'Nada foi gravado: o treino acabou de mudar no app. Chame de novo com os mesmos dados, sem codigo.',
        refused: REFUSED_COMMENT,
      })
      if (problem) return problem
      return ok(
        'Gravado no app.',
        name,
        ...lines.map((line) => `- ${line}`),
        SYNC_NOTE,
        PHONE_WINS,
        ...(awaitsWeather(workout)
          ? ['O app ainda vai pôr o clima nesta atividade, e isso pode tirar o que foi gravado agora: confira daqui a pouco, chamando de novo com os mesmos dados.']
          : []),
      )
    },
    REFUSED_COMMENT,
  )

const TOOLS = [SUMMARY_TOOL, READ_TOOL, FOODS_TOOL, MEAL_TOOL, WATER_TOOL, ANALYSIS_TOOL, AGENDA_TOOL, SCHEDULE_TOOL, TEMPLATES_TOOL, EXERCISES_TOOL, SAVE_TEMPLATE_TOOL, SAVE_EXERCISE_TOOL, PLAN_TOOL, COMMENT_TOOL]

const RUNS: Record<string, (args: unknown, token: string, backend: Backend, now: Date) => Promise<ToolResult>> = {
  [SUMMARY_TOOL.name]: readSummary,
  [READ_TOOL.name]: readRecords,
  [FOODS_TOOL.name]: (args, token, backend) => readFoods(args, token, backend),
  [MEAL_TOOL.name]: logMeal,
  [WATER_TOOL.name]: logWater,
  [ANALYSIS_TOOL.name]: saveAnalysis,
  [AGENDA_TOOL.name]: readAgenda,
  [SCHEDULE_TOOL.name]: setWorkoutTime,
  [TEMPLATES_TOOL.name]: (args, token, backend) => readTemplates(args, token, backend),
  [EXERCISES_TOOL.name]: (args, token, backend) => readExercises(args, token, backend),
  [SAVE_TEMPLATE_TOOL.name]: saveTemplate,
  [SAVE_EXERCISE_TOOL.name]: saveExercise,
  [PLAN_TOOL.name]: planWorkout,
  [COMMENT_TOOL.name]: commentWorkout,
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
  'Dados do app Fitness, o app pessoal de saúde e treino do usuário. Para falar do dia dele, do sono, dos treinos, da alimentação, do corpo ou dos hábitos, leia antes o resumo com resumo_do_dia. Para números exatos, outros períodos ou o que o resumo não traz, leia os registros com ler_registros. Quando ele contar o que comeu ou bebeu e quiser registrar, use registrar_refeicao e registrar_agua; se for uma refeição salva, um favorito ou um alimento que ele já tem no app, procure antes com ler_alimentos e registre pelo id, com os valores do app. Para guardar no app a análise do dia que você escreveu, use registrar_analise. Para ver a agenda de treinos, use ler_agenda; para marcar ou mudar a hora de um treino planejado, agendar_horario. Para criar ou editar uma ficha de musculação, leia com ler_fichas e ler_exercicios e use salvar_ficha; para criar um exercício ou mudar o cadastro de um (o passo da carga, o equipamento, o nome), salvar_exercicio; para marcar, mudar de dia ou tirar um treino de musculação, planejar_treino. Essas três mostram primeiro uma prévia, e só salvam com o codigo dela, depois que o usuário aprovar. Quando ele contar como foi um treino que já fez e quiser registrar (o comentário, o esforço, onde doeu), use comentar_treino, com as palavras dele.'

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
        serverInfo: { name: 'fitness', title: 'Fitness', version: '1.8.0' },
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
