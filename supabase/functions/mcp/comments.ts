// What the user says about a workout after it (comentar_treino): the comment, how hard it felt and where
// it hurt, in the fields the app's own "Como foi?" fills (ActivityFeedback.tsx and SessionFeedback.tsx).
// A run or another activity from the watch keeps them in its `activities` row; a gym workout, in its
// `workoutSessions` one, also when the watch recorded it too (the app then shows only the workout's).
//
// - A field that is empty is filled at once, with the user's words. One that has something else is only
//   replaced after a preview, with its code, as the gym templates are (workouts.ts).
// - The row is stamped one millisecond after the version it was read at, so an edit still waiting on a
//   device stays. The app keeps the newest version of the whole row, so the comment may then be lost:
//   the same call again tells, and fills the fields that came out empty.
// - The database lets another app change nothing but these three fields of a workout
//   (supabase/migrations/20261229000000_oauth_comment_workouts.sql).
// Pure, so the tests run it in Node.
import { DISCOMFORT_AREAS } from '../../../src/features/training/discomfort.ts'
import { clock, dayIn, dayText, isDayKey } from './dates.ts'
import { canonical } from './workouts.ts'

export { DISCOMFORT_AREAS }

export const ACTIVITIES_COLLECTION = 'activities'
export const SESSIONS_COLLECTION = 'workoutSessions'
export type WorkoutCollection = typeof ACTIVITIES_COLLECTION | typeof SESSIONS_COLLECTION

/** What the app's own field takes. */
export const MAX_COMMENT = 2000

/** The kinds of workout the call may name instead of an id. */
export const WORKOUT_KINDS = { corrida: 'corrida', musculacao: 'musculação', outro: 'outra atividade' }
export type WorkoutKind = keyof typeof WORKOUT_KINDS

type Data = Record<string, unknown>

/** The three fields, as the app names them. */
export interface Feedback {
  notes?: string
  effort?: number
  discomfort?: string[]
}

export interface CommentRequest {
  /** A workout's id, or its day and kind. */
  id?: string
  day: string
  kind?: WorkoutKind
  feedback: Feedback
}

export interface Workout {
  collection: WorkoutCollection
  id: string
  data: Data
  updatedAt?: number
}

/** The arguments of comentar_treino, or what is wrong with them. */
export function parseComment(input: Data, now: Date): CommentRequest | string {
  const today = dayIn(now)
  const { treino, tipo, data = today, comentario, esforco, desconforto } = input
  if (treino !== undefined && (typeof treino !== 'string' || !treino.trim())) return 'O treino vai pelo id, como vem na ler_registros.'
  if (tipo !== undefined && (typeof tipo !== 'string' || !Object.prototype.hasOwnProperty.call(WORKOUT_KINDS, tipo))) {
    return `O tipo é um destes: ${Object.keys(WORKOUT_KINDS).join(', ')}.`
  }
  // Never guessed: the run of the day may not have arrived yet, and the comment would go to another workout.
  if (treino === undefined && tipo === undefined) return 'Diga de qual treino é: o tipo (corrida, musculacao ou outro) e o dia, ou o id em "treino".'
  if (typeof data !== 'string' || !isDayKey(data)) return 'A data vai no formato AAAA-MM-DD, como 2026-12-29.'
  if (data > today) return `${dayText(data)} ainda não chegou: hoje é ${dayText(today)} no horário de Brasília.`

  const feedback: Feedback = {}
  if (comentario !== undefined) {
    if (typeof comentario !== 'string' || !comentario.trim()) return 'O comentário vai como texto, com as palavras do usuário. Apagar um comentário é no app.'
    if (comentario.trim().length > MAX_COMMENT) return `O comentário vai até ${MAX_COMMENT} letras.`
    feedback.notes = comentario.trim()
  }
  if (esforco !== undefined) {
    if (typeof esforco !== 'number' || !Number.isInteger(esforco) || esforco < 1 || esforco > 10) return 'O esforço é um número inteiro, de 1 a 10.'
    feedback.effort = esforco
  }
  if (desconforto !== undefined) {
    const areas = Object.keys(DISCOMFORT_AREAS)
    if (!Array.isArray(desconforto) || desconforto.length === 0 || desconforto.some((area) => !areas.includes(area as string))) {
      return `O desconforto é uma lista com um ou mais destes lugares: ${areas.join(', ')}. Outro lugar vai no comentário, e desmarcar é no app.`
    }
    // The app's order, each once.
    feedback.discomfort = areas.filter((area) => desconforto.includes(area))
  }
  if (Object.keys(feedback).length === 0) return 'Diga o que gravar: comentario, esforco ou desconforto.'
  return { ...(treino !== undefined && { id: (treino as string).trim() }), day: data, ...(tipo !== undefined && { kind: tipo as WorkoutKind }), feedback }
}

// --- Which workout ----------------------------------------------------------------------------------

const isStrength = (data: Data): boolean => data.subSport === 'strengthTraining'

export const kindOf = ({ collection, data }: Pick<Workout, 'collection' | 'data'>): WorkoutKind =>
  collection === SESSIONS_COLLECTION || isStrength(data) ? 'musculacao' : data.sport === 'running' ? 'corrida' : 'outro'

const startOf = ({ collection, data }: Pick<Workout, 'collection' | 'data'>): number =>
  Number(collection === SESSIONS_COLLECTION ? data.startedAt : data.startTime)

/** Whether a finished workout and an activity are the same one, as the app tells (sameWorkout in activities.ts). */
export function sameWorkout(session: Data, activity: Data): boolean {
  if (typeof session.endedAt !== 'number') return false
  const [from, to] = [Number(session.startedAt), session.endedAt]
  const start = Number(activity.startTime)
  const end = start + Number(activity.elapsedSec) * 1000
  const shared = Math.min(to, end) - Math.max(from, start)
  return shared > 0 && shared >= Math.min(to - from, end - start) / 2
}

/** The day's workouts that take a comment: the finished ones, without the watch's copy of a gym workout. */
export function commentable(activities: Workout[], sessions: Workout[]): Workout[] {
  const finished = sessions.filter(({ data }) => typeof data.endedAt === 'number')
  const own = activities.filter(({ data }) => !sessions.some((session) => sameWorkout(session.data, data)))
  return [...own, ...finished].sort((a, b) => startOf(a) - startOf(b))
}

/** "Corrida Fartlek (29/12/2026, 08:13)" */
export function workoutText(workout: Workout): string {
  const { collection, data } = workout
  const kind = WORKOUT_KINDS[kindOf(workout)]
  const name = collection === SESSIONS_COLLECTION ? data.name : data.title
  const start = startOf(workout)
  const when = `${dayText(String(data.date))}${Number.isFinite(start) ? `, ${clock(start)}` : ''}`
  return `${typeof name === 'string' && name ? name : kind.charAt(0).toUpperCase() + kind.slice(1)} (${when})`
}

// --- What changes -----------------------------------------------------------------------------------

const areasText = (areas: string[]): string => areas.map((area) => DISCOMFORT_AREAS[area] ?? area).join(', ').toLowerCase()

/** The fields as the row has them; an empty comment or list is none. */
export function feedbackOf(data: Data): Feedback {
  return {
    ...(typeof data.notes === 'string' && data.notes.trim() && { notes: data.notes.trim() }),
    ...(typeof data.effort === 'number' && { effort: data.effort }),
    ...(Array.isArray(data.discomfort) && data.discomfort.length > 0 && { discomfort: data.discomfort.map(String) }),
  }
}

const TEXTS: { field: keyof Feedback; label: string; text: (feedback: Feedback) => string }[] = [
  { field: 'notes', label: 'Comentário', text: ({ notes }) => `"${notes}"` },
  { field: 'effort', label: 'Esforço', text: ({ effort }) => `${effort}/10` },
  { field: 'discomfort', label: 'Desconforto', text: ({ discomfort }) => areasText(discomfort!) },
]

const sameField = (a: Feedback, b: Feedback, field: keyof Feedback): boolean =>
  field === 'discomfort' ? canonical([...(a.discomfort ?? [])].sort()) === canonical([...(b.discomfort ?? [])].sort()) : a[field] === b[field]

export interface CommentChange {
  /** The row with the fields told, everything else as it was. */
  data: Data
  /** A line for each field that changes. */
  lines: string[]
  /** Whether something the user had there gives way. */
  replaces: boolean
}

/** What the call changes in the workout; undefined when it is like that already. */
export function commentChange(stored: Data, told: Feedback): CommentChange | undefined {
  const before = feedbackOf(stored)
  const changed = TEXTS.filter(({ field }) => told[field] !== undefined && !sameField(before, told, field))
  if (changed.length === 0) return undefined
  return {
    data: { ...stored, ...Object.fromEntries(changed.map(({ field }) => [field, told[field]])) },
    lines: changed.map(({ field, label, text }) => (before[field] === undefined ? `${label}: ${text(told)}` : `${label}: ${text(before)} → ${text(told)}`)),
    replaces: changed.some(({ field }) => before[field] !== undefined),
  }
}

/** The app's own list (weatherQueue.ts). */
const INDOOR = ['treadmill', 'indoorRunning', 'indoorCycling', 'indoorWalking', 'indoorRowing', 'spin', 'virtualActivity']

/** Whether the app has yet to add the weather to the activity (wantsWeather in weatherQueue.ts), which writes the row again. */
export const awaitsWeather = ({ collection, data }: Workout): boolean =>
  collection === ACTIVITIES_COLLECTION && data.hasTrack === true && !data.weather && !INDOOR.includes(String(data.subSport ?? ''))
