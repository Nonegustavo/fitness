// The user's day for the desk panel (phonebox/ in this repository, an old phone running PhoneBox): the next
// workout, the water, the habits and what is open on today's page of NoneTask, as short texts ready to show.
// It only reads. The panel can't sign in, so the bridge on the computer has a key of its own, and the function
// keeps only its SHA-256.
import { dayIn, shiftDay } from '../mcp/dates.ts'
import { habitsOfDay, type Habit, type HabitLog, type HabitsOfDay } from './habits.ts'
import { tasksOfDay, withRepeats, type Bullet, type HolidaySettings, type TasksOfDay } from './tasks.ts'

/** One workout of a day, as NoneFit publishes its calendar for NoneTask (src/features/calendar/share.ts). */
export interface Workout {
  kind: string
  title: string
  status: 'planned' | 'done' | 'missed' | 'active'
  /** "07:00", when it has a time. */
  time?: string
}

/** What the summary is made of, as read from the tables. */
export interface DayData {
  /** NoneFit's calendar from the day on, a row per day, in order. */
  agenda: { id: string; items: Workout[] }[]
  /** The day's drinks. */
  water: { ml: number }[]
  waterGoalMl?: number
  habits: Habit[]
  /** The logs of the day's week. */
  habitLogs: HabitLog[]
  /** NoneTask's bullets on the day's page. */
  page: Bullet[]
  /** The ids of the copies of repeating bullets written for the day, the deleted ones too. */
  copies: string[]
  /** NoneTask's bullets that repeat. */
  repeating: Bullet[]
  holidays?: Partial<HolidaySettings>
  /** What NoneTask can have before a bullet's sign, by its Ajustes. */
  signifiers?: { symbol: string }[]
}

export interface Summary {
  /** The day it speaks of (AAAA-MM-DD): the panel doesn't show yesterday's as today's. */
  dia: string
  treino: {
    proximo?: { tipo: string; titulo: string; quando: string; hoje: boolean }
    /** What was done today. */
    feitos: { tipo: string; titulo: string }[]
  }
  agua: { ml: number; metaMl: number; texto: string; meta: string }
  habitos: HabitsOfDay
  tarefas: TasksOfDay
}

// ---------------------------------------------------------------- the summary

/** The app's own (src/db/schema.ts), for settings that don't say. */
export const WATER_GOAL_ML = 3000

/** How far ahead the next workout is looked for: what NoneFit publishes. */
export const AHEAD_DAYS = 28

const litres = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })

/** "750 ml", "1,25 L". */
export const formatMl = (ml: number): string => (ml >= 1000 ? `${litres.format(ml / 1000)} L` : `${Math.round(ml)} ml`)

/** A workout's name for tight spots: without the kind its icon already shows. */
export function shortTitle({ kind, title }: Pick<Workout, 'kind' | 'title'>): string {
  const short = kind === 'run' ? title.replace(/^corrida\b\s*[-–:]?\s*/i, '') : title
  return short ? short.charAt(0).toUpperCase() + short.slice(1) : title
}

const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']

/** "Hoje, 18:30", "Amanhã", "Segunda, 07:00", "Segunda, 04/01". */
function when(date: string, today: string, time?: string): string {
  const weekday = WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()]
  const day =
    date === today
      ? 'Hoje'
      : date === shiftDay(today, 1)
        ? 'Amanhã'
        : date < shiftDay(today, 7)
          ? weekday
          : `${weekday}, ${date.slice(8, 10)}/${date.slice(5, 7)}`
  return time ? `${day}, ${time}` : day
}

function workouts(today: string, agenda: DayData['agenda']): Summary['treino'] {
  const items = agenda
    .filter(({ id }) => id >= today)
    .flatMap(({ id, items }) => (Array.isArray(items) ? items : []).map((item) => ({ ...item, date: id })))
    .filter((item) => item.kind !== 'rest')
  const next = items.find((item) => item.status === 'active') ?? items.find((item) => item.status === 'planned')
  return {
    ...(next && {
      proximo: {
        tipo: next.kind,
        titulo: shortTitle(next),
        quando: next.status === 'active' ? 'Em andamento' : when(next.date, today, next.time),
        hoje: next.date === today,
      },
    }),
    feitos: items.filter((item) => item.date === today && item.status === 'done').map((item) => ({ tipo: item.kind, titulo: shortTitle(item) })),
  }
}

/** `marking`: with what a panel needs to mark the habits and the tasks, and not only show them. */
export function summary(today: string, data: DayData, marking = false): Summary {
  const ml = data.water.reduce((sum, drink) => sum + (Number(drink.ml) || 0), 0)
  const goal = data.waterGoalMl && data.waterGoalMl > 0 ? data.waterGoalMl : WATER_GOAL_ML
  return {
    dia: today,
    treino: workouts(today, data.agenda),
    agua: { ml, metaMl: goal, texto: formatMl(ml), meta: formatMl(goal) },
    habitos: habitsOfDay(today, data.habits, data.habitLogs, marking),
    tarefas: tasksOfDay(withRepeats(today, data.page, data.repeating, data.copies, data.holidays), marking),
  }
}

// ---------------------------------------------------------------- the call

/** Reads what the summary of a day needs. */
export type Reader = (day: string) => Promise<DayData>

export interface Config {
  /** SHA-256 of the bridge's key, in hex. */
  keyHash: string
  now?: () => Date
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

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

/** Whether the call brings, in X-Chave, the key with this SHA-256. A secret left empty opens nothing. */
export async function hasKey(req: Request, hash: string): Promise<boolean> {
  const key = req.headers.get('x-chave') ?? ''
  const keyHash = hash.trim().toLowerCase()
  return !!keyHash && !!key && sameText(await sha256(key), keyHash)
}

/** GET, with the key in X-Chave: today's summary. */
export async function handle(req: Request, config: Config, read: Reader): Promise<Response> {
  if (req.method !== 'GET') return json({ erro: 'Use GET' }, 405)
  if (!(await hasKey(req, config.keyHash))) return json({ erro: 'Chave inválida' }, 401)
  const today = dayIn((config.now ?? (() => new Date()))())
  try {
    return json(summary(today, await read(today)))
  } catch (error) {
    console.error(error)
    return json({ erro: 'Não deu para ler os dados agora' }, 500)
  }
}
