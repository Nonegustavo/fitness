// The watch app's two calls (relogio/ in this repository, a Connect IQ app for the Forerunner 265): the
// gym workout of the day, ready to follow on the watch, and the workout done there, saved as a normal
// session. The watch reaches the internet only through the Garmin Connect app on the phone, and can't
// sign in, so it carries a key of its own: only its SHA-256 lives in the function's secrets
// (RELOGIO_CHAVE_SHA256), with the owner's user id (RELOGIO_USUARIO). The function reads the records
// it needs and writes only sessions whose id starts with "relogio-", the watch's own.
//
// The set values follow the app's own rules (src/features/training): last time's same set, else the
// template's target (checkedValues), and the next load when it's time to go up (loadSuggestion). The
// test checks these copies against the app's.
import { dayIn, isDayKey, shiftDay } from './dates.ts'
import { DEFAULT_EXERCISES } from './defaults.ts'

// ---------------------------------------------------------------- the app's types, as stored

type Equipment = 'barbell' | 'dumbbell' | 'machine' | 'cable' | 'smith' | 'bodyweight' | 'kettlebell' | 'band' | 'other'
type ExerciseType = 'weight_reps' | 'reps' | 'time'
type SetKind = 'warmup' | 'normal'

interface Target {
  reps?: number
  repsMax?: number
  weightKg?: number
  durationSec?: number
}

interface PlannedSet extends Target {
  kind: SetKind
}

interface TemplateExercise {
  key: string
  exerciseId: string
  restSec: number
  warmupRestSec?: number
  notes?: string
  sets: PlannedSet[]
  supersetWithNext?: boolean
}

interface Template {
  id: string
  name: string
  order: number
  archived?: 0 | 1
  exercises: TemplateExercise[]
}

interface PerformedSet {
  key: string
  kind: SetKind
  target?: Target
  weightKg?: number
  reps?: number
  durationSec?: number
  done: boolean
  completedAt?: number
  rir?: number
}

interface SessionExercise {
  key: string
  exerciseId: string
  restSec: number
  warmupRestSec?: number
  notes?: string
  sets: PerformedSet[]
  supersetWithNext?: boolean
}

export interface Session {
  id: string
  templateId?: string
  name: string
  date: string
  startedAt: number
  endedAt?: number
  exercises: SessionExercise[]
  effort?: number
}

interface Exercise {
  id: string
  name: string
  equipment: Equipment
  type: ExerciseType
  loadStepKg?: number
}

interface Plan {
  id: string
  date: string
  templateId?: string
  time?: string
  kind?: 'gym' | 'walk'
}

// ---------------------------------------------------------------- the app's rules (copies)

/** src/features/training/stats.ts LOAD_STEP */
export const LOAD_STEP: Record<Equipment, number> = {
  barbell: 2.5,
  smith: 2.5,
  dumbbell: 2,
  machine: 5,
  cable: 2.5,
  kettlebell: 4,
  other: 2.5,
  bodyweight: 0,
  band: 0,
}

/** src/features/training/training.ts DEFAULT_WARMUP_REST_SEC */
export const DEFAULT_WARMUP_REST_SEC = 60

/** src/features/training/stats.ts lastPerformance */
export function lastPerformance(sessions: Session[], exerciseId: string, before: number): SessionExercise | undefined {
  let found: { session: Session; exercise: SessionExercise } | undefined
  for (const session of sessions) {
    if (!session.endedAt || session.startedAt >= before) continue
    if (found && session.startedAt <= found.session.startedAt) continue
    const exercise = session.exercises.find((e) => e.exerciseId === exerciseId && e.sets.some((set) => set.done))
    if (exercise) found = { session, exercise }
  }
  return found?.exercise
}

/** src/features/training/setValues.ts previousSets */
export function previousSets(sets: { kind: SetKind }[], last: SessionExercise | undefined): (PerformedSet | undefined)[] {
  const done: Record<SetKind, PerformedSet[]> = { warmup: [], normal: [] }
  for (const set of last?.sets ?? []) if (set.done) done[set.kind].push(set)
  const seen = { warmup: 0, normal: 0 }
  return sets.map((set) => done[set.kind][seen[set.kind]++])
}

/** src/features/training/setValues.ts checkedValues, for a set with nothing typed yet */
export function checkedValues(target: Target, previous: PerformedSet | undefined, type: ExerciseType): Target {
  return {
    weightKg: type === 'weight_reps' ? (previous?.weightKg ?? target.weightKg) : undefined,
    reps: type === 'time' ? undefined : (previous?.reps ?? target.reps),
    durationSec: type === 'time' ? (previous?.durationSec ?? target.durationSec) : undefined,
  }
}

/** src/features/training/stats.ts epley */
const epley = (weightKg: number, reps: number): number => (reps <= 1 ? weightKg : weightKg * (1 + reps / 30))

/** src/features/training/stats.ts loadStepOf */
export const loadStepOf = (exercise: { equipment: Equipment; loadStepKg?: number }): number =>
  exercise.loadStepKg && exercise.loadStepKg > 0 ? exercise.loadStepKg : LOAD_STEP[exercise.equipment]

/** src/features/training/stats.ts MIN_REPS_AT_NEXT_LOAD */
const MIN_REPS_AT_NEXT_LOAD = 6

/** src/features/training/stats.ts repsAtLoad */
const repsAtLoad = (e1rm: number, weightKg: number): number => (e1rm / weightKg - 1) * 30

/** src/features/training/stats.ts loadSuggestion (without the reason) */
export function suggestNext(
  last: PerformedSet[],
  exercise: { equipment: Equipment; loadStepKg?: number },
): { weightKg: number; reps: number } | undefined {
  const working = last.filter((set) => set.done && set.kind === 'normal')
  const step = loadStepOf(exercise)
  if (working.length === 0 || step === 0) return undefined
  const heaviest = Math.max(...working.map((set) => set.weightKg ?? 0))
  if (heaviest <= 0) return undefined
  const finalRir = working.at(-1)?.rir
  if (finalRir !== undefined && finalRir <= 1) return undefined
  const weightKg = heaviest + step
  const estimates = working.map((set) => (set.weightKg && set.reps ? epley(set.weightKg, set.reps) : 0))
  const bottoms = working.flatMap((set) => (set.target?.reps ? [set.target.reps] : []))
  const floor = bottoms.length > 0 ? Math.min(...bottoms) : MIN_REPS_AT_NEXT_LOAD
  const strong = estimates.every((e1rm) => repsAtLoad(e1rm, weightKg) >= floor - 1e-9)
  const easy = working.every((set) => set.rir !== undefined && set.rir >= 3)
  if (!strong && !easy) return undefined
  return { weightKg, reps: Math.max(1, Math.floor(repsAtLoad(Math.max(...estimates), weightKg) + 1e-9) + 1) }
}

/** src/features/training/stats.ts nextTemplate */
export function nextTemplate(templates: Template[], sessions: Session[]): Template | undefined {
  const ordered = templates.filter((template) => !template.archived).sort((a, b) => a.order - b.order)
  let last: Session | undefined
  for (const session of sessions) {
    if (!session.endedAt || !ordered.some((t) => t.id === session.templateId)) continue
    if (!last || session.startedAt > last.startedAt) last = session
  }
  if (!last) return ordered[0]
  const index = ordered.findIndex((template) => template.id === last.templateId)
  return ordered[(index + 1) % ordered.length]
}

// ---------------------------------------------------------------- the workout for the watch

/** A set as the watch shows it: what the template asks (alvo) and the values to start from. */
export interface WatchSet {
  aq: boolean
  alvo: Target
  reps?: number
  peso?: number
  tempo?: number
  /** The estimated 1RM of the same set last time (kg, one decimal): working sets with a load only. */
  ant?: number
}

export interface WatchExercise {
  k: string
  id: string
  nome: string
  /** "peso" (load × reps), "reps" or "tempo". */
  tipo: 'peso' | 'reps' | 'tempo'
  /** The load step of the −/+ buttons, kg. */
  passo: number
  descanso: number
  descansoAq: number
  biset: boolean
  /** The next load, when last time says it's time to go up. */
  sugestao?: number
  /** With it: the fewest reps at that load that beat last time's best estimated 1RM. */
  sugestaoReps?: number
  series: WatchSet[]
}

export interface WatchWorkout {
  dia: string
  /** How the template was picked: the one asked for, the day's plan, or the next in the rotation. */
  origem: 'escolhida' | 'agenda' | 'sequencia' | 'nenhuma'
  ficha?: { id: string; nome: string }
  fichas: { id: string; nome: string }[]
  exercicios: WatchExercise[]
}

const TYPES: Record<ExerciseType, WatchExercise['tipo']> = { weight_reps: 'peso', reps: 'reps', time: 'tempo' }

const clean = (target: Target): Target =>
  Object.fromEntries(Object.entries(target).filter(([, value]) => typeof value === 'number')) as Target

export interface WorkoutData {
  templates: Template[]
  plans: Plan[]
  sessions: Session[]
  exercises: Exercise[]
}

export function pickTemplate(day: string, data: WorkoutData, asked?: string): { template?: Template; origem: WatchWorkout['origem'] } {
  if (asked) {
    const template = data.templates.find((t) => t.id === asked)
    if (template) return { template, origem: 'escolhida' }
  }
  const planned = data.plans
    .filter((plan) => plan.date === day && plan.kind !== 'walk' && plan.templateId)
    .sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99'))
    .map((plan) => data.templates.find((t) => t.id === plan.templateId))
    .find((template) => template !== undefined)
  if (planned) return { template: planned, origem: 'agenda' }
  const next = nextTemplate(data.templates, data.sessions)
  return next ? { template: next, origem: 'sequencia' } : { origem: 'nenhuma' }
}

/** The day's workout as the watch follows it, `now` being when it starts. */
export function watchWorkout(day: string, data: WorkoutData, now: number, asked?: string): WatchWorkout {
  const { template, origem } = pickTemplate(day, data, asked)
  // The app's starting exercises first: a synced record (an edited one) replaces its entry.
  const exercises = new Map<string, Exercise>([...DEFAULT_EXERCISES, ...data.exercises].map((exercise) => [exercise.id, exercise]))
  const fichas = data.templates
    .filter((t) => !t.archived)
    .sort((a, b) => a.order - b.order)
    .map((t) => ({ id: t.id, nome: t.name }))
  const seen = new Set<string>()
  const exercicios = (template?.exercises ?? []).map((planned, i): WatchExercise => {
    const exercise = exercises.get(planned.exerciseId)
    const type = exercise?.type ?? 'weight_reps'
    const equipment = exercise?.equipment ?? 'other'
    const last = lastPerformance(data.sessions, planned.exerciseId, now)
    const previous = previousSets(planned.sets, last)
    // The template's own key, unless repeated (as the app's fromTemplate does).
    const key = seen.has(planned.key) ? `${planned.key}-${i}` : planned.key
    seen.add(planned.key)
    const sugestao = last && type === 'weight_reps' ? suggestNext(last.sets, { equipment, loadStepKg: exercise?.loadStepKg }) : undefined
    return {
      k: key,
      id: planned.exerciseId,
      nome: exercise?.name ?? 'Exercício',
      tipo: TYPES[type],
      passo: loadStepOf({ equipment, loadStepKg: exercise?.loadStepKg }) || 1,
      descanso: planned.restSec,
      descansoAq: planned.warmupRestSec ?? DEFAULT_WARMUP_REST_SEC,
      biset: planned.supersetWithNext === true,
      ...(sugestao !== undefined && { sugestao: sugestao.weightKg, sugestaoReps: sugestao.reps }),
      series: planned.sets.map(({ kind, ...target }, j) => {
        const values = checkedValues(target, previous[j], type)
        const before = previous[j]
        const ant =
          type === 'weight_reps' && kind === 'normal' && before?.weightKg && before.reps
            ? Math.round(epley(before.weightKg, before.reps) * 10) / 10
            : undefined
        return {
          aq: kind === 'warmup',
          alvo: clean(target),
          ...(values.reps !== undefined && { reps: values.reps }),
          ...(values.weightKg !== undefined && { peso: values.weightKg }),
          ...(values.durationSec !== undefined && { tempo: values.durationSec }),
          ...(ant !== undefined && { ant }),
        }
      }),
    }
  })
  return { dia: day, origem, ...(template && { ficha: { id: template.id, nome: template.name } }), fichas, exercicios }
}

// ---------------------------------------------------------------- the workout done on the watch

export class BadRequest extends Error {}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

function number(value: unknown, min: number, max: number, what: string): number | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw new BadRequest(`${what} inválido`)
  return value
}

function text(value: unknown, max: number, what: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) throw new BadRequest(`${what} inválido`)
  return value
}

export const WATCH_ID = /^relogio-[A-Za-z0-9-]{4,60}$/

/**
 * The session the watch sends, as the app stores it. The watch's times are seconds, the app's ms; the
 * day is Brasília's day of the start. Sets keep the template's target, so the app's progress and suggestions read them as usual.
 */
export function sessionFromWatch(body: unknown, now: number): Session {
  if (!isObject(body)) throw new BadRequest('Treino inválido')
  const id = text(body.id, 80, 'id')
  if (!WATCH_ID.test(id)) throw new BadRequest('id inválido')
  // The watch counts in seconds (its whole numbers are 32-bit): the app stores ms.
  const seconds = (value: unknown) => (typeof value === 'number' ? value * 1000 : value)
  const startedAt = number(seconds(body.inicio), now - 3 * 86_400_000, now + 3_600_000, 'inicio')
  const endedAt = number(seconds(body.fim), now - 3 * 86_400_000, now + 3_600_000, 'fim')
  if (startedAt === undefined || endedAt === undefined || endedAt < startedAt) throw new BadRequest('Horários inválidos')
  if (!Array.isArray(body.exercicios) || body.exercicios.length > 40) throw new BadRequest('Exercícios inválidos')
  const effort = number(body.esforco, 1, 10, 'esforco')
  const exercises = body.exercicios.map((raw, i): SessionExercise => {
    if (!isObject(raw) || !Array.isArray(raw.series) || raw.series.length > 30) throw new BadRequest(`Exercício ${i + 1} inválido`)
    const restSec = number(raw.descanso, 0, 3600, 'descanso') ?? 90
    const warmupRestSec = number(raw.descansoAq, 0, 3600, 'descansoAq')
    return {
      key: text(raw.k, 80, 'k'),
      exerciseId: text(raw.id, 80, 'id do exercício'),
      restSec,
      ...(warmupRestSec !== undefined && { warmupRestSec }),
      ...(raw.biset === true && { supersetWithNext: true }),
      sets: raw.series.map((set, j): PerformedSet => {
        if (!isObject(set)) throw new BadRequest(`Série ${j + 1} inválida`)
        const target = isObject(set.alvo)
          ? clean({
              reps: number(set.alvo.reps, 0, 1000, 'alvo'),
              repsMax: number(set.alvo.repsMax, 0, 1000, 'alvo'),
              weightKg: number(set.alvo.weightKg, 0, 1000, 'alvo'),
              durationSec: number(set.alvo.durationSec, 0, 36_000, 'alvo'),
            })
          : {}
        const done = set.feito === true
        const values = {
          weightKg: number(set.peso, 0, 1000, 'peso'),
          reps: number(set.reps, 0, 1000, 'reps'),
          durationSec: number(set.tempo, 0, 36_000, 'tempo'),
          completedAt: done ? number(seconds(set.em), startedAt - 60_000, endedAt + 60_000, 'em') : undefined,
          rir: done ? number(set.rir, 0, 10, 'rir') : undefined,
        }
        return {
          key: `${id}-${i}-${j}`,
          kind: set.aq === true ? 'warmup' : 'normal',
          ...(Object.keys(target).length > 0 && { target }),
          ...Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)),
          done,
        }
      }),
    }
  })
  const templateId = typeof body.fichaId === 'string' && body.fichaId.length <= 80 ? body.fichaId : undefined
  return {
    id,
    ...(templateId && { templateId }),
    name: typeof body.nome === 'string' && body.nome.length > 0 ? body.nome.slice(0, 80) : 'Treino do relógio',
    date: dayIn(new Date(startedAt)),
    startedAt,
    endedAt,
    exercises,
    ...(effort !== undefined && { effort: Math.round(effort) }),
  }
}

// ---------------------------------------------------------------- the calls

export interface Backend {
  /** The live records of a collection (`data` with the id), sessions only from `fromDay` on. */
  list(collection: string, fromDay?: string): Promise<Record<string, unknown>[]>
  /** Adds or replaces a record (`data` without the id). */
  put(collection: string, id: string, data: Record<string, unknown>, updatedAt: number): Promise<void>
}

export interface Config {
  /** SHA-256 of the watch's key, in hex. */
  keyHash: string
  now?: () => Date
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** How long back the sessions are read for last time's sets and the rotation. */
const HISTORY_DAYS = 180

/** POST { acao: "treino", dia, fichaId? } or { acao: "salvar", sessao }, with the key in X-Chave. */
export async function handle(req: Request, config: Config, backend: Backend): Promise<Response> {
  if (req.method !== 'POST') return json({ erro: 'Use POST' }, 405)
  const key = req.headers.get('x-chave') ?? ''
  if (!config.keyHash || !key || !sameText(await sha256(key), config.keyHash.toLowerCase())) return json({ erro: 'Chave inválida' }, 401)
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return json({ erro: 'Corpo inválido' }, 400)
  }
  if (!isObject(body)) return json({ erro: 'Corpo inválido' }, 400)
  const now = (config.now ?? (() => new Date()))()
  try {
    if (body.acao === 'treino') {
      const day = typeof body.dia === 'string' && isDayKey(body.dia) ? body.dia : dayIn(now)
      const [templates, plans, sessions, exercises] = await Promise.all([
        backend.list('workoutTemplates'),
        backend.list('workoutPlans', shiftDay(day, -1)),
        backend.list('workoutSessions', shiftDay(day, -HISTORY_DAYS)),
        backend.list('exercises'),
      ])
      const asked = typeof body.fichaId === 'string' ? body.fichaId : undefined
      const data = {
        templates: templates as unknown as Template[],
        plans: plans as unknown as Plan[],
        sessions: sessions as unknown as Session[],
        exercises: exercises as unknown as Exercise[],
      }
      return json(watchWorkout(day, data, now.getTime(), asked))
    }
    if (body.acao === 'salvar') {
      const session = sessionFromWatch(body.sessao, now.getTime())
      const { id, ...data } = session
      await backend.put('workoutSessions', id, data as unknown as Record<string, unknown>, now.getTime())
      return json({ ok: true, id })
    }
    return json({ erro: 'Ação desconhecida' }, 400)
  } catch (error) {
    if (error instanceof BadRequest) return json({ erro: error.message }, 400)
    console.error(error)
    return json({ erro: 'Falha no servidor' }, 500)
  }
}
