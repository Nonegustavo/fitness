// What the user marked on the Kindle's panel (the painel-kindle project), written as the apps themselves
// write it: a task of NoneTask, a habit or a glass of water of NoneFit, and a new line on a page of
// NoneTask. A mark says how something was left, and when: hearing it twice changes nothing, and what was
// changed in the app after it stays.
import { dayIn, isClock, isDayKey } from '../mcp/dates.ts'
import { goalOf, type Habit } from '../phonebox/habits.ts'
import { fallsOn, type Bullet, type HolidaySettings } from '../phonebox/tasks.ts'

export type Mark =
  | { tipo: 'tarefa'; id: string; feito: boolean; em: number }
  /** `valor`: how much of it there was before it was marked, to give back. */
  | { tipo: 'habito'; id: string; dia: string; feito: boolean; valor?: number; em: number }
  | { tipo: 'agua'; id: string; ml: number; hora: number; desfeito: boolean; em: number }
  /** A new line, on the page of the day it was written. `marcas`: its signifiers, "*", "!" and the user's own. */
  | { tipo: 'linha'; id: string; como: keyof typeof BULLETS; texto: string; hora?: string; marcas?: string[]; em: number }

const BULLETS = { tarefa: 'task', evento: 'event', nota: 'note' } as const

/** Where a record is. */
export interface Place {
  table: 'records' | 'task_records'
  collection: string
  id: string
}

/** A record, as both tables keep it. */
export interface Row {
  data: Record<string, unknown>
  updated_at: number
  deleted: boolean
}

export interface Store {
  read(place: Place): Promise<Row | undefined>
  /** Writes a record where `before` was, or nothing was. False when it isn't so any more: then nothing is written. */
  write(place: Place, row: Row, before: Row | undefined): Promise<boolean>
  /** Where a new bullet goes on a day's page of NoneTask: after the last one at its top level. */
  nextOrder(day: string): Promise<number>
}

// ---------------------------------------------------------------- what comes in

/** The app's own limit for one log of water (src/features/water/water.ts). */
export const MAX_WATER_ML = 5000
/** The panel sends up to 50 at a time, and gives up on the ones nobody took in 3 days. */
const MAX_MARKS = 100
const OLDEST_MS = 7 * 86_400_000
/** The limit of what is written on NoneTask from outside (its nonetask-mcp function). */
const MAX_TEXT = 300
const MAX_SIGNIFIERS = 10

const isId = (value: unknown): value is string => typeof value === 'string' && /^\S{1,200}$/.test(value)
const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)
const isAmount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0
/** An emoji takes several units. */
const isSymbol = (value: unknown): value is string => typeof value === 'string' && /^\S{1,20}$/.test(value)

/** One that waited long for the internet is written all the same, on its own day. */
function lineFrom({ id, como, texto, hora, marcas, em }: Record<string, unknown>, now: number): Mark | undefined {
  const text = typeof texto === 'string' ? texto.replace(/\s+/g, ' ').trim() : ''
  if (!isUuid(id) || typeof como !== 'string' || !Object.hasOwn(BULLETS, como) || !text || text.length > MAX_TEXT || !isAmount(em)) return undefined
  const signifiers = Array.isArray(marcas) ? [...new Set(marcas.filter(isSymbol))].slice(0, MAX_SIGNIFIERS) : []
  return {
    tipo: 'linha',
    id,
    como: como as keyof typeof BULLETS,
    texto: text,
    ...(typeof hora === 'string' && isClock(hora) && { hora }),
    ...(signifiers.length && { marcas: signifiers }),
    em: Math.min(Math.round(em), now),
  }
}

function markFrom(from: unknown, now: number): Mark | undefined {
  const mark = (from ?? {}) as Record<string, unknown>
  const { tipo, id, dia, feito, valor, ml, hora, desfeito, em } = mark
  if (tipo === 'linha') return lineFrom(mark, now)
  /** A clock that is ahead doesn't write in the future. */
  const moment = (value: unknown) => (isAmount(value) && value > now - OLDEST_MS ? Math.min(Math.round(value), now) : undefined)
  const at = moment(em)
  if (at === undefined) return undefined
  if (tipo === 'agua') {
    const time = moment(hora)
    if (!isUuid(id) || !isAmount(ml) || ml === 0 || ml > MAX_WATER_ML || time === undefined || typeof desfeito !== 'boolean') return undefined
    return { tipo, id, ml, hora: time, desfeito, em: at }
  }
  if (!isId(id) || typeof feito !== 'boolean') return undefined
  if (tipo === 'tarefa') return { tipo, id, feito, em: at }
  if (tipo !== 'habito' || typeof dia !== 'string' || !isDayKey(dia) || dia > dayIn(new Date(now))) return undefined
  return { tipo, id, dia, feito, ...(isAmount(valor) && { valor }), em: at }
}

/** The marks of a call ({"marcas": […]}), without the ones that make no sense; undefined when it isn't one. */
export function marksFrom(body: unknown, now: number): Mark[] | undefined {
  const { marcas } = (body ?? {}) as { marcas?: unknown }
  if (!Array.isArray(marcas) || marcas.length > MAX_MARKS) return undefined
  return marcas.flatMap((each) => markFrom(each, now) ?? [])
}

/** The bullets' own signs, and what they become: NoneTask's RESERVED (src/features/journal/marks.ts). */
const SIGNS = new Set(['.', '•', 'o', 'O', '○', '◦', '⊗', '-', '–', '—', 'x', 'X', '×', '>', '<'])

/** The signifiers the user created that a line may start with, as NoneTask itself reads them: not a letter nor a number, which begin the text. */
export const ownSignifiers = (signifiers: { symbol: string }[] = []): string[] =>
  signifiers.map(({ symbol }) => symbol).filter((symbol) => isSymbol(symbol) && symbol !== '*' && symbol !== '!' && !SIGNS.has(symbol) && !/[\p{L}\p{N}]/u.test(symbol))

// ---------------------------------------------------------------- the rules

/** The clocks of the devices aren't quite the same. */
const CLOCKS_MS = 30_000

const changedLater = (row: Row, em: number): boolean => row.updated_at > em + CLOCKS_MS

/** A record after a mark: from when it was marked, and always newer than what it replaces, or the devices wouldn't take it. */
const changed = (before: Row | undefined, em: number, data: Row['data'], deleted = false): Row => ({
  data,
  updated_at: before ? Math.max(em, before.updated_at + 1) : em,
  deleted,
})

const bullet = (id: string): Place => ({ table: 'task_records', collection: 'entries', id })

/** What a copy of a repeating bullet takes from it (NoneTask's repeatCopy). */
const COPIED = ['type', 'text', 'priority', 'inspiration', 'marks', 'time', 'note', 'offCalendar', 'remindBefore'] as const
const isNothing = (value: unknown): boolean => value === undefined || value === null || value === false || value === '' || (Array.isArray(value) && value.length === 0)

/**
 * A repeating task's copy that no device has written yet: they do it when the app opens on the day. The
 * marked one is written here whole, and wins over the blank ones they still write.
 */
async function doneCopy(id: string, em: number, store: Store): Promise<Row | undefined> {
  const [, source, day = ''] = /^(.+)~(\d{4}-\d{2}-\d{2})$/.exec(id) ?? []
  if (!source || !isDayKey(day)) return undefined
  const [series, settings] = await Promise.all([store.read(bullet(source)), store.read({ table: 'task_records', collection: 'settings', id: 'settings' })])
  const first = series?.data as Partial<Bullet> | undefined
  if (!first?.repeat || (series?.deleted && !first.repeat.keepsGoing)) return undefined
  if (!fallsOn(first, day, (settings?.data.holidays as Partial<HolidaySettings> | null) ?? undefined)) return undefined
  const { look } = first.repeat
  const says: Record<string, unknown> = look ? { ...first, priority: undefined, inspiration: undefined, marks: undefined, time: undefined, ...look } : { ...first }
  if (says.type !== 'task') return undefined
  return changed(undefined, em, {
    ...Object.fromEntries(COPIED.filter((key) => !isNothing(says[key])).map((key) => [key, says[key]])),
    log: 'daily',
    date: day,
    status: 'done',
    closedAt: em,
    order: await store.nextOrder(day),
    migrationCount: 0,
    seriesId: source,
  })
}

/** Done ↔ open, and nothing else: one that was dropped, or moved to another page, stays so. */
async function taskAfter({ id, feito, em }: Extract<Mark, { tipo: 'tarefa' }>, before: Row | undefined, store: Store): Promise<Row | undefined> {
  if (!before) return feito ? doneCopy(id, em, store) : undefined
  const { closedAt: _closedAt, ...data } = before.data
  if (before.deleted || data.type !== 'task' || data.status !== (feito ? 'open' : 'done') || changedLater(before, em)) return undefined
  return changed(before, em, { ...data, status: feito ? 'done' : 'open', ...(feito && { closedAt: em }) })
}

/** As the app's setHabitValue: logging a value takes back a skip of the day. */
async function habitAfter({ id, dia, feito, valor = 0, em }: Extract<Mark, { tipo: 'habito' }>, before: Row | undefined, store: Store): Promise<Row | undefined> {
  if (before && changedLater(before, em)) return undefined
  const habit = await store.read({ table: 'records', collection: 'habits', id })
  if (!habit || habit.deleted) return undefined
  const goal = goalOf(habit.data as unknown as Habit)
  const log = before?.deleted ? undefined : before?.data
  const had = Number(log?.value) || 0
  if ((log?.skipped !== 1 && had >= goal) === feito) return undefined
  return changed(before, em, { habitId: id, date: dia, value: feito ? Math.max(goal, had) : valor < goal ? valor : 0 })
}

function glassAfter({ ml, hora, desfeito, em }: Extract<Mark, { tipo: 'agua' }>, before: Row | undefined): Row | undefined {
  // Taken back before it got here, it is written as deleted: if it comes later, it is known.
  if (!before) return changed(undefined, em, { date: dayIn(new Date(hora)), time: hora, ml }, desfeito)
  // One already here only goes away: taken out in the app, it doesn't come back.
  return desfeito && !before.deleted ? changed(before, em, before.data, true) : undefined
}

/** As NoneTask's addEntry: open, at the end of the page. Once there it is the app's, also if it was changed or deleted. */
async function lineAfter({ como, texto, hora, marcas = [], em }: Extract<Mark, { tipo: 'linha' }>, before: Row | undefined, store: Store): Promise<Row | undefined> {
  if (before) return undefined
  const date = dayIn(new Date(em))
  const own = marcas.filter((each) => each !== '*' && each !== '!')
  return changed(undefined, em, {
    type: BULLETS[como],
    text: texto,
    ...(marcas.includes('*') && { priority: true }),
    ...(marcas.includes('!') && { inspiration: true }),
    ...(own.length && { marks: own }),
    ...(hora && { time: hora }),
    log: 'daily',
    date,
    status: 'open',
    order: await store.nextOrder(date),
    migrationCount: 0,
  })
}

const placeOf = (mark: Mark): Place =>
  mark.tipo === 'tarefa' || mark.tipo === 'linha'
    ? bullet(mark.id)
    : mark.tipo === 'habito'
      ? { table: 'records', collection: 'habitLogs', id: `${mark.id}:${mark.dia}` }
      : { table: 'records', collection: 'waterLogs', id: mark.id }

function after(mark: Mark, before: Row | undefined, store: Store): Promise<Row | undefined> | Row | undefined {
  if (mark.tipo === 'tarefa') return taskAfter(mark, before, store)
  if (mark.tipo === 'habito') return habitAfter(mark, before, store)
  return mark.tipo === 'agua' ? glassAfter(mark, before) : lineAfter(mark, before, store)
}

const TRIES = 3

/** Writes a mark, if it still changes anything. A device can write the same record at the same moment: then it looks again. */
export async function take(mark: Mark, store: Store): Promise<void> {
  const place = placeOf(mark)
  for (let left = TRIES; left > 0; left--) {
    const before = await store.read(place)
    const row = await after(mark, before, store)
    if (!row || (await store.write(place, row, before))) return
  }
  throw new Error(`${place.table}/${place.collection}: it changed at every try`)
}
