// The gym templates (fichas) Claude creates and edits (salvar_ficha) and the gym workouts it plans,
// changes and takes off a day (planejar_treino), as the app itself writes them (TemplateEditor.tsx and
// src/features/calendar/plans.ts): `workoutTemplates` and `workoutPlans` records.
//
// Two rules hold for every write here, in mcp.ts:
// - Nothing is saved in the first call. It answers with what would change and a code; only the same call
//   with that code saves. The code is made of the record as it was read and of the change, so it is worth
//   nothing once the record changed in the app or the change is another one.
// - A changed record is stamped one millisecond after the version it was read at, not now. The app keeps
//   the newest version of a record, and the server can't see an edit still waiting on a device: stamped
//   this way, any edit made there since that version is newer, and it stays.
//
// The coach's runs and the walks are never written, and of the finished workouts (`workoutSessions`) only
// what the user says of them (comments.ts).
// Pure, so the tests run it in Node.
import { dayText, isClock, isDayKey, shiftDay } from './dates.ts'
import type { ExerciseType, LibraryExercise } from './library.ts'
import { contentId } from './logging.ts'
import { byTime, weekday, type AgendaDay, type AgendaWorkout } from './schedule.ts'

export const TEMPLATES_COLLECTION = 'workoutTemplates'

/** The app's defaults (src/features/training/training.ts). */
export const DEFAULT_REST_SEC = 90
export const DEFAULT_WARMUP_REST_SEC = 60

export const MAX_EXERCISES = 30
export const MAX_SETS = 20
const MAX_REPS = 500
const MAX_KG = 1000
const MAX_DURATION_SEC = 4 * 3600
const MAX_REST_SEC = 1800
export const MAX_NAME = 80
export const MAX_NOTES = 500
/** How far ahead a workout may be planned. */
export const PLAN_DAYS_AHEAD = 90

type Data = Record<string, unknown>
type Library = Map<string, LibraryExercise>

const isObject = (value: unknown): value is Data => value !== null && typeof value === 'object' && !Array.isArray(value)

/** JSON with the keys in order: the database gives an object's keys back in its own order. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (isObject(value)) {
    const entries = Object.entries(value).filter(([, inner]) => inner !== undefined)
    return `{${entries
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, inner]) => `${JSON.stringify(key)}:${canonical(inner)}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/** The code of a previewed change: `base` is the version it starts from, or the id of a new record. */
export const changeCode = async (base: string | number, change: unknown): Promise<string> =>
  `${base}.${(await contentId([canonical({ base, change })])).slice(0, 8)}`

const CODE = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.[0-9a-f]{8}$/

/** The new record's id a code carries, when it is the code of a new one. */
export const idInCode = (code: string | undefined): string | undefined => CODE.exec(code ?? '')?.[1]

/** The `codigo` argument: undefined in a first call. */
export function parseCode(input: Data): { code?: string } | string {
  if (input.codigo === undefined || input.codigo === '') return {}
  return typeof input.codigo === 'string' ? { code: input.codigo.trim() } : 'O codigo vai como texto, como veio na prévia.'
}

// --- Templates --------------------------------------------------------------------------------------

export interface PlannedSet {
  kind: 'warmup' | 'normal'
  reps?: number
  repsMax?: number
  weightKg?: number
  durationSec?: number
}

export interface TemplateExercise {
  key: string
  exerciseId: string
  restSec: number
  warmupRestSec?: number
  notes?: string
  sets: PlannedSet[]
  supersetWithNext?: boolean
}

export const exercisesOf = (data: Data): TemplateExercise[] =>
  (Array.isArray(data.exercises) ? data.exercises : []).filter(
    (exercise): exercise is TemplateExercise => isObject(exercise) && typeof exercise.key === 'string' && Array.isArray(exercise.sets),
  )

export const templateName = (data: Data | undefined): string => (typeof data?.name === 'string' && data.name ? data.name : 'Ficha sem nome')

/** A number from `min` to `max`, whole unless it is a load; undefined when it isn't one. */
function numberIn(value: unknown, min: number, max: number, whole = true): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) return undefined
  if (whole) return Number.isInteger(value) ? value : undefined
  return Math.round(value * 100) / 100
}

const given = (value: unknown): boolean => value !== undefined && value !== null

/** A set as Claude sends it, as the app keeps it; or what is wrong with it. */
function setOf(raw: unknown, type: ExerciseType, where: string): PlannedSet | string {
  if (!isObject(raw)) return `${where}: cada série é um objeto, com reps ou duracao_s.`
  if (given(raw.aquecimento) && typeof raw.aquecimento !== 'boolean') return `${where}: aquecimento é true ou false.`
  const kind = raw.aquecimento === true ? 'warmup' : 'normal'
  if (type === 'time') {
    if (given(raw.reps) || given(raw.reps_max) || given(raw.carga_kg)) return `${where}: esse exercício é por tempo, só leva duracao_s.`
    const durationSec = numberIn(raw.duracao_s, 1, MAX_DURATION_SEC)
    return durationSec === undefined ? `${where}: falta duracao_s, em segundos inteiros.` : { kind, durationSec }
  }
  if (given(raw.duracao_s)) return `${where}: esse exercício é por repetições, não leva duracao_s.`
  const reps = numberIn(raw.reps, 1, MAX_REPS)
  if (reps === undefined) return `${where}: reps é um número inteiro, de 1 a ${MAX_REPS}.`
  const repsMax = given(raw.reps_max) ? numberIn(raw.reps_max, 1, MAX_REPS) : undefined
  if (given(raw.reps_max) && (repsMax === undefined || repsMax < reps)) return `${where}: reps_max é um inteiro igual ou maior que reps.`
  if (type === 'reps' && given(raw.carga_kg)) return `${where}: esse exercício não leva carga, só repetições.`
  const weightKg = given(raw.carga_kg) ? numberIn(raw.carga_kg, 0, MAX_KG, false) : undefined
  if (given(raw.carga_kg) && weightKg === undefined) return `${where}: carga_kg vai de 0 a ${MAX_KG} kg.`
  return { kind, reps, ...(repsMax !== undefined && repsMax > reps && { repsMax }), ...(weightKg !== undefined && { weightKg }) }
}

/**
 * The exercises asked, as the app keeps them. One with `chave` is the stored one with that key, keeping
 * whatever isn't said; one without is new. Or what is wrong.
 */
async function exercisesFrom(raw: unknown, templateId: string, stored: TemplateExercise[], library: Library): Promise<TemplateExercise[] | string> {
  if (!Array.isArray(raw)) return 'Em exercicios vai a lista inteira, na ordem da ficha.'
  if (raw.length > MAX_EXERCISES) return `Uma ficha leva até ${MAX_EXERCISES} exercícios.`
  const keyOf = (item: unknown) => (isObject(item) && typeof item.chave === 'string' ? item.chave : undefined)
  const used = new Set<string>()
  for (const item of raw) {
    const key = keyOf(item)
    if (key === undefined) continue
    if (used.has(key)) return `A chave ${key} aparece duas vezes: para repetir um exercício, mande a cópia sem chave.`
    used.add(key)
  }
  const result: TemplateExercise[] = []
  for (const [i, item] of raw.entries()) {
    const at = `Exercício ${i + 1}`
    if (!isObject(item)) return `${at}: vai como um objeto.`
    const key = keyOf(item)
    if (given(item.chave) && key === undefined) return `${at}: a chave vai como texto.`
    const index = key === undefined ? -1 : stored.findIndex((exercise) => exercise.key === key)
    const base = stored[index]
    if (key !== undefined && !base) return `${at}: não há exercício com a chave ${key} nessa ficha. Leia de novo com ler_fichas.`
    if (given(item.exercicio) && typeof item.exercicio !== 'string') return `${at}: exercicio é o id, como vem na ler_exercicios.`
    const exerciseId = (item.exercicio as string | undefined) ?? base?.exerciseId
    if (!exerciseId) return `${at}: falta exercicio, o id que a ler_exercicios mostra.`
    const info = library.get(exerciseId)
    const swapped = exerciseId !== base?.exerciseId
    if (!info && swapped) return `${at}: não há exercício ${exerciseId} no app. Procure com ler_exercicios; um exercício que não existe se cria no app.`
    const name = info?.name ?? 'Exercício apagado'

    let sets = swapped ? undefined : base.sets
    if (given(item.series)) {
      if (!Array.isArray(item.series) || item.series.length === 0 || item.series.length > MAX_SETS) return `${at} (${name}): series tem de 1 a ${MAX_SETS} séries.`
      sets = []
      for (const [j, rawSet] of item.series.entries()) {
        const set = setOf(rawSet, info?.type ?? 'weight_reps', `${at} (${name}), série ${j + 1}`)
        if (typeof set === 'string') return set
        sets.push(set)
      }
    }
    if (!sets) return `${at} (${name}): faltam as series${base ? ': ao trocar o exercício, as cargas do anterior não valem' : ''}.`

    const rests: { restSec?: number; warmupRestSec?: number } = {}
    for (const [field, target] of [
      ['descanso_s', 'restSec'],
      ['descanso_aquecimento_s', 'warmupRestSec'],
    ] as const) {
      if (!given(item[field])) continue
      rests[target] = numberIn(item[field], 0, MAX_REST_SEC)
      if (rests[target] === undefined) return `${at} (${name}): ${field} vai em segundos inteiros, de 0 a ${MAX_REST_SEC}.`
    }
    if (given(item.observacao) && (typeof item.observacao !== 'string' || item.observacao.length > MAX_NOTES)) {
      return `${at} (${name}): a observacao é um texto de até ${MAX_NOTES} caracteres.`
    }
    if (given(item.biset_com_proximo) && typeof item.biset_com_proximo !== 'boolean') return `${at} (${name}): biset_com_proximo é true ou false.`
    const notes = given(item.observacao) ? (item.observacao as string).trim() : swapped ? '' : (base.notes ?? '')
    // The app never leaves a link on the last exercise. One that isn't said stays only with the same
    // partner: with it gone or moved, the link would pair the exercise with whatever comes next.
    const samePartner = index >= 0 && index + 1 < stored.length && keyOf(raw[i + 1]) === stored[index + 1].key
    const linked = given(item.biset_com_proximo) ? item.biset_com_proximo === true : base?.supersetWithNext === true && samePartner
    // A new exercise's key comes from what it is, so the same call sent twice makes the same one.
    let newKey = key
    for (let copy = 0; newKey === undefined; copy++) {
      const candidate = await contentId(['templateExercise', templateId, exerciseId, copy])
      if (!used.has(candidate)) newKey = candidate
    }
    used.add(newKey)
    const { notes: _notes, supersetWithNext: _link, ...rest } = base ?? { restSec: DEFAULT_REST_SEC, warmupRestSec: DEFAULT_WARMUP_REST_SEC }
    result.push({
      ...rest,
      ...rests,
      key: newKey,
      exerciseId,
      sets,
      ...(notes && { notes }),
      ...(linked && i < raw.length - 1 && { supersetWithNext: true }),
    })
  }
  return result
}

/**
 * The template's row with what was asked, from the stored one or from nothing (then `order` is its place
 * at the end). What isn't said stays; a new one needs a name and exercises. Or what is wrong.
 */
export async function templateData(input: Data, id: string, stored: Data | undefined, order: number, library: Library): Promise<Data | string> {
  const { nome, observacoes } = input
  if (given(nome) && (typeof nome !== 'string' || !nome.trim() || nome.trim().length > MAX_NAME)) return `O nome é um texto de 1 a ${MAX_NAME} caracteres.`
  if (given(observacoes) && (typeof observacoes !== 'string' || observacoes.length > MAX_NOTES)) return `As observacoes são um texto de até ${MAX_NOTES} caracteres.`
  if (!stored && (!given(nome) || !given(input.exercicios))) return 'Uma ficha nova precisa de nome e exercicios. Para editar uma que existe, mande o id dela em "ficha".'
  if (stored && !given(nome) && !given(observacoes) && !given(input.exercicios)) return 'Diga o que muda na ficha: nome, observacoes ou exercicios.'
  const exercises = given(input.exercicios) ? await exercisesFrom(input.exercicios, id, stored ? exercisesOf(stored) : [], library) : undefined
  if (typeof exercises === 'string') return exercises
  if (exercises && exercises.length === 0) return 'A ficha precisa de pelo menos um exercício. Apagar uma ficha é no app.'
  const { notes: storedNotes, ...rest } = stored ?? { order, archived: 0, notes: undefined }
  const notes = given(observacoes) ? (observacoes as string).trim() : storedNotes
  return {
    ...rest,
    ...(given(nome) && { name: (nome as string).trim() }),
    ...(notes ? { notes } : {}),
    ...(exercises && { exercises }),
  }
}

// --- Templates as Claude reads them -----------------------------------------------------------------

const number = (value: number) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(value)

function setText(set: PlannedSet): string {
  if (set.durationSec !== undefined) return `${number(set.durationSec)} s`
  const reps = set.reps === undefined ? '? reps' : `${set.reps}${set.repsMax !== undefined && set.repsMax !== set.reps ? ` a ${set.repsMax}` : ''} reps`
  return `${reps}${set.weightKg !== undefined ? ` com ${number(set.weightKg)} kg` : ''}`
}

/** "aquecimento 10 reps com 16 kg; 2 séries de 10 reps com 28 kg; 1 série de 12 reps com 28 kg" */
export function setsText(sets: PlannedSet[]): string {
  const groups: { text: string; warmup: boolean; count: number }[] = []
  for (const set of sets) {
    const last = groups.at(-1)
    const text = setText(set)
    const warmup = set.kind === 'warmup'
    if (last && last.text === text && last.warmup === warmup) last.count++
    else groups.push({ text, warmup, count: 1 })
  }
  return (
    groups
      .map(({ text, warmup, count }) =>
        warmup ? `aquecimento ${count > 1 ? `${count} × ` : ''}${text}` : `${count} ${count === 1 ? 'série' : 'séries'} de ${text}`,
      )
      .join('; ') || 'sem séries'
  )
}

const exerciseName = (exercise: TemplateExercise, library: Library) => library.get(exercise.exerciseId)?.name ?? 'Exercício apagado'

/** Everything of an exercise but its name. */
const exerciseDetails = (exercise: TemplateExercise): string =>
  [
    `${setsText(exercise.sets)}; descanso ${exercise.restSec} s (aquecimento ${exercise.warmupRestSec ?? DEFAULT_WARMUP_REST_SEC} s)`,
    ...(exercise.supersetWithNext ? ['bi-set com o próximo'] : []),
    ...(exercise.notes ? [`obs.: ${exercise.notes}`] : []),
  ].join('; ')

/** The sets that count, which the warm-ups don't. */
export const workingSets = (exercises: TemplateExercise[]): number =>
  exercises.reduce((total, exercise) => total + exercise.sets.filter((set) => set.kind !== 'warmup').length, 0)

export function templateText(data: Data, library: Library, withIds: boolean): string[] {
  const exercises = exercisesOf(data)
  if (exercises.length === 0) return ['Sem exercícios.']
  return exercises.map(
    (exercise, i) =>
      `${i + 1}. ${exerciseName(exercise, library)}: ${exerciseDetails(exercise)}.${withIds ? ` [chave=${exercise.key} exercicio=${exercise.exerciseId}]` : ''}`,
  )
}

export function templateHead(id: string, data: Data): string {
  const exercises = exercisesOf(data)
  const counts = `${exercises.length} ${exercises.length === 1 ? 'exercício' : 'exercícios'}, ${workingSets(exercises)} séries fora o aquecimento`
  return `${templateName(data)}${data.archived === 1 ? ' (arquivada)' : ''}: ${counts}. ficha=${id}${data.notes ? `\nObservações: ${String(data.notes)}` : ''}`
}

/** What changes from the stored template to the new one, a line each. */
export function templateChanges(before: Data, after: Data, library: Library): string[] {
  const lines: string[] = []
  if (before.name !== after.name) lines.push(`Nome: "${templateName(before)}" vira "${templateName(after)}".`)
  if ((before.notes ?? '') !== (after.notes ?? '')) lines.push(`Observações: "${String(before.notes ?? '')}" vira "${String(after.notes ?? '')}".`)
  const old = exercisesOf(before)
  const next = exercisesOf(after)
  const oldByKey = new Map(old.map((exercise) => [exercise.key, exercise]))
  const nextKeys = new Set(next.map((exercise) => exercise.key))
  for (const exercise of old) if (!nextKeys.has(exercise.key)) lines.push(`Sai: ${exerciseName(exercise, library)} (${exerciseDetails(exercise)}).`)
  for (const exercise of next) {
    const was = oldByKey.get(exercise.key)
    if (!was) lines.push(`Entra: ${exerciseName(exercise, library)} (${exerciseDetails(exercise)}).`)
    else if (was.exerciseId !== exercise.exerciseId) {
      lines.push(`Troca: ${exerciseName(was, library)} (${exerciseDetails(was)}) por ${exerciseName(exercise, library)} (${exerciseDetails(exercise)}).`)
    } else if (canonical(was) !== canonical(exercise)) {
      lines.push(`Muda: ${exerciseName(exercise, library)}, de "${exerciseDetails(was)}" para "${exerciseDetails(exercise)}".`)
    }
  }
  const kept = old.filter((exercise) => nextKeys.has(exercise.key)).map((exercise) => exercise.key)
  if (next.filter((exercise) => oldByKey.has(exercise.key)).some((exercise, i) => exercise.key !== kept[i])) {
    lines.push(`Ordem nova: ${next.map((exercise) => exerciseName(exercise, library)).join(', ')}.`)
  }
  return lines
}

// --- Plans ------------------------------------------------------------------------------------------

export const dayName = (day: string): string => `${weekday(day)}, ${dayText(day)}`

export type PlanRequest =
  | { action: 'marcar'; date: string; templateId: string; time?: string }
  /** `time` "" takes the time off. */
  | { action: 'mudar'; planId: string; date?: string; templateId?: string; time?: string }
  | { action: 'tirar'; planId: string }

/** The arguments of planejar_treino, or what is wrong with them. */
export function parsePlan(input: Data, today: string): PlanRequest | string {
  const { acao, data: date, ficha, horario } = input
  if (acao !== 'marcar' && acao !== 'mudar' && acao !== 'tirar') return 'A acao é "marcar", "mudar" ou "tirar".'
  if (given(date)) {
    if (typeof date !== 'string' || !isDayKey(date)) return 'A data vai no formato AAAA-MM-DD, como 2026-12-28.'
    if (date < today) return `${dayText(date)} já passou: hoje é ${dayText(today)} no horário de Brasília. Só dá para planejar de hoje em diante.`
    if (date > shiftDay(today, PLAN_DAYS_AHEAD)) return `Só dá para planejar até ${PLAN_DAYS_AHEAD} dias à frente.`
  }
  if (given(ficha) && (typeof ficha !== 'string' || !ficha.trim())) return 'A ficha vai pelo id, como vem na ler_fichas (ficha=…).'
  if (given(horario) && (typeof horario !== 'string' || (horario !== '' && !isClock(horario)))) return 'O horário vai como HH:MM no horário de Brasília, como 12:30, ou "" para ficar sem hora.'
  const time = given(horario) ? (horario as string) : undefined
  const templateId = given(ficha) ? (ficha as string).trim() : undefined
  if (acao === 'marcar') {
    if (given(input.plano)) return 'Para marcar um treino novo não vai plano; para mexer num que existe, a acao é "mudar" ou "tirar".'
    if (!given(date) || !templateId) return 'Para marcar um treino, mande a data e a ficha.'
    return { action: acao, date: date as string, templateId, ...(time && { time }) }
  }
  // The agenda's key ("plan-<id>") or the record's own id.
  const planId = typeof input.plano === 'string' ? input.plano.trim().replace(/^plan-/, '') : ''
  if (!planId) return 'Mande em "plano" o treino planejado: a chave que a ler_agenda mostra (treino=plan-…).'
  if (acao === 'tirar') return { action: acao, planId }
  if (!given(date) && !templateId && time === undefined) return 'Diga o que muda no treino: data, ficha ou horario.'
  return { action: acao, planId, ...(given(date) && { date: date as string }), ...(templateId && { templateId }), ...(time !== undefined && { time }) }
}

/** A weekly walk's row has the id "walk-<day>"; a walk planned on its own, only the kind. */
export const isWalk = (id: string, data: Data): boolean => data.kind === 'walk' || id.startsWith('walk-')

/** The plan's row with what was asked, keeping the rest; a cleared time leaves it, as in the app's reschedule. */
export function changedPlan(stored: Data, request: Extract<PlanRequest, { action: 'mudar' }>): Data {
  const { time: storedTime, ...rest } = stored
  const time = request.time ?? storedTime
  return {
    ...rest,
    ...(request.date && { date: request.date }),
    ...(request.templateId && { templateId: request.templateId }),
    ...(time ? { time } : {}),
  }
}

export const planText = (data: Data, name: string): string =>
  `"${name}" em ${dayName(String(data.date))}${typeof data.time === 'string' ? ` às ${data.time}` : ', sem hora'}`

/** The published day without the workout, or with it as planned now, in the app's order. */
export function agendaWithPlan(day: AgendaDay, key: string, item: AgendaWorkout | undefined): AgendaWorkout[] {
  return [...day.items.filter((other) => other.key !== key), ...(item ? [item] : [])].sort((a, b) => byTime(a, b) || a.key.localeCompare(b.key))
}
