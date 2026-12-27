// A day's page of NoneTask (the user's bullet journal, github.com/Nonegustavo/nonetask), by its own rules:
// the order of the bullets, and the copies of the repeating ones. Those copies are written on the devices,
// when the app opens on the day, so until then the server only has the bullet they repeat.
import { shiftDay } from '../mcp/dates.ts'

export interface Repeat {
  every: 'day' | 'weekdays' | 'week' | 'month' | 'year'
  /** For 'week': the weekdays, 0 (Sunday) to 6. */
  days?: number[]
  from: string
  until?: string
  /** A day off (weekend or holiday) moves to the next workday, or to the one before. */
  shift?: 'next' | 'previous'
  /** The first bullet was deleted alone: the series goes on without it. */
  keepsGoing?: true
  /** What the copies say when it isn't what the first bullet says. */
  look?: Partial<Bullet>
}

export interface Bullet {
  id: string
  type: 'task' | 'event' | 'note'
  text: string
  log?: string
  date?: string
  status: 'open' | 'done' | 'migrated' | 'scheduled' | 'cancelled'
  priority?: boolean
  inspiration?: boolean
  marks?: string[]
  time?: string
  parentId?: string
  order?: number
  repeat?: Repeat | null
  /** Left out of the dots of the calendar. */
  offCalendar?: boolean
  updatedAt?: number
  deleted?: boolean
}

/** Which days count as holidays, besides the national ones (NoneTask's Ajustes). */
export interface HolidaySettings {
  carnaval: boolean
  state: boolean
  cities: string[]
  own: { date: string }[]
}

export type Sign = 'tarefa' | 'feita' | 'migrada' | 'agendada' | 'cancelada' | 'evento' | 'evento-feito' | 'nota'

export interface TaskLine {
  sinal: Sign
  /** The signifiers before the sign: *, ! and the user's own. */
  marcas?: string
  texto: string
  hora?: string
  /** How deep it hangs under another bullet, 0 to 3. */
  nivel: number
  /** Which one it is, for a panel that marks them (`marking`). */
  id?: string
}

export interface TasksOfDay {
  /** The day's tasks still open, and the ones done. */
  abertas: number
  feitas: number
  /** What is still open on the page, in its order. With `marking`, what is done too. */
  linhas: TaskLine[]
}

// ---------------------------------------------------------------- holidays

const pad = (n: number) => String(n).padStart(2, '0')

/** Easter Sunday (the Gregorian computation): Carnaval, Sexta-feira Santa and Corpus Christi move with it. */
function easter(year: number): string {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  return `${year}-${pad(month)}-${pad(((h + l - 7 * m + 114) % 31) + 1)}`
}

const NATIONAL = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25']
const CITY_DAYS: Record<string, string[]> = { gravatai: ['08-02'], 'porto-alegre': ['02-02'] }

/** Whether a day is a holiday that counts, with the settings NoneTask starts from where they aren't stored. */
export function isHoliday(day: string, settings: Partial<HolidaySettings> = {}): boolean {
  const { carnaval = true, state = true, cities = ['gravatai'], own = [] } = settings
  const monthDay = day.slice(5)
  if (NATIONAL.includes(monthDay)) return true
  if (state && monthDay === '09-20') return true
  if (cities.some((city) => CITY_DAYS[city]?.includes(monthDay))) return true
  // A holiday of one's own: every year on a day ("MM-DD"), or once ("AAAA-MM-DD").
  if (own.some(({ date }) => date === day || date === monthDay)) return true
  const sunday = easter(Number(day.slice(0, 4)))
  if (day === shiftDay(sunday, -2)) return true
  if (carnaval && (day === shiftDay(sunday, -48) || day === shiftDay(sunday, -47))) return true
  return cities.length > 0 && day === shiftDay(sunday, 60)
}

const weekday = (day: string): number => new Date(`${day}T12:00:00Z`).getUTCDay()

/** Monday to Friday and no holiday that counts. */
const isWorkday = (day: string, settings?: Partial<HolidaySettings>): boolean =>
  weekday(day) !== 0 && weekday(day) !== 6 && !isHoliday(day, settings)

// ---------------------------------------------------------------- repeating bullets

/** The day `day` of a month, or its last day when the month is shorter (31 → 28 in February). */
function dayOfMonth(month: string, day: number): string {
  const [year, number] = month.split('-').map(Number)
  return `${month}-${pad(Math.min(day, new Date(Date.UTC(year, number, 0)).getUTCDate()))}`
}

/** Whether a day is one the rule names, before any shift off a weekend or holiday. */
function ruleNames(repeat: Repeat, first: string, day: string, settings?: Partial<HolidaySettings>): boolean {
  const sameMonthDay = dayOfMonth(day.slice(0, 7), Number(first.slice(8, 10))) === day
  switch (repeat.every) {
    case 'day':
      return true
    case 'weekdays':
      return isWorkday(day, settings)
    case 'week':
      return (repeat.days?.length ? repeat.days : [weekday(first)]).includes(weekday(day))
    case 'month':
      return sameMonthDay
    case 'year':
      return first.slice(5, 7) === day.slice(5, 7) && sameMonthDay
    default:
      return false
  }
}

/** How far a day off can push a repetition. */
const SHIFT_REACH = 12

/** Whether a repeating bullet has a copy on `day` (its own day has the bullet itself). */
export function fallsOn({ date, repeat }: Pick<Bullet, 'date' | 'repeat'>, day: string, settings?: Partial<HolidaySettings>): boolean {
  if (!repeat || !date || day <= date || day < repeat.from) return false
  if (repeat.until && day > repeat.until) return false
  if (!repeat.shift || repeat.every === 'day' || repeat.every === 'weekdays') return ruleNames(repeat, date, day, settings)
  if (!isWorkday(day, settings)) return false
  // The named days that land here: this one, or the days off next to it.
  const step = repeat.shift === 'previous' ? 1 : -1
  for (let i = 0; i <= SHIFT_REACH; i++) {
    const named = shiftDay(day, step * i)
    if (i > 0 && isWorkday(named, settings)) break
    if (named > date && ruleNames(repeat, date, named, settings)) return true
  }
  return false
}

/** The id of a repeating bullet's copy on a day, the same on every device. */
export const copyId = (id: string, day: string): string => `${id}~${day}`

/**
 * The page with the copies of the repeating bullets that no device has written yet, at its end. `copies`
 * holds the ids of the ones written for the day: one that was deleted, or moved to another day, stays so.
 */
export function withRepeats(day: string, page: Bullet[], repeating: Bullet[], copies: string[], settings?: Partial<HolidaySettings>): Bullet[] {
  const written = new Set([...copies, ...page.map((bullet) => bullet.id)])
  let order = page.reduce((max, bullet) => (bullet.parentId ? max : Math.max(max, (bullet.order ?? 0) + 1)), 0)
  const missing = repeating
    .filter((source) => source.repeat && (!source.deleted || source.repeat.keepsGoing))
    .filter((source) => fallsOn(source, day, settings) && !written.has(copyId(source.id, day)))
    .sort((a, b) => (a.id < b.id ? -1 : 1))
  return [
    ...page,
    ...missing.map((source): Bullet => {
      const { type, text, priority, inspiration, marks, time, offCalendar } = { ...(source.repeat?.look ?? source) } as Bullet
      return { id: copyId(source.id, day), type, text, priority, inspiration, marks, time, offCalendar, status: 'open', order: order++ }
    }),
  ]
}

// ---------------------------------------------------------------- the page

const byOrder = (a: Bullet, b: Bullet) =>
  (a.order ?? 0) - (b.order ?? 0) || (a.updatedAt ?? 0) - (b.updatedAt ?? 0) || a.id.localeCompare(b.id)

/** The page in order, each bullet after its parent. */
export function pageLines(bullets: Bullet[]): { bullet: Bullet; depth: number }[] {
  const ids = new Set(bullets.map((bullet) => bullet.id))
  const children = new Map<string | undefined, Bullet[]>()
  for (const bullet of bullets) {
    const parent = bullet.parentId && ids.has(bullet.parentId) && bullet.parentId !== bullet.id ? bullet.parentId : undefined
    children.set(parent, [...(children.get(parent) ?? []), bullet])
  }
  const lines: { bullet: Bullet; depth: number }[] = []
  const seen = new Set<string>()
  const walk = (parent: string | undefined, depth: number) => {
    for (const bullet of (children.get(parent) ?? []).sort(byOrder)) {
      if (seen.has(bullet.id)) continue
      seen.add(bullet.id)
      lines.push({ bullet, depth })
      walk(bullet.id, depth + 1)
    }
  }
  walk(undefined, 0)
  // Rows caught in a loop of parents still show, at the top level.
  for (const bullet of bullets.filter(({ id }) => !seen.has(id)).sort(byOrder)) lines.push({ bullet, depth: 0 })
  return lines
}

const isWord = (char: string | undefined) => !!char && /[\p{L}\p{N}]/u.test(char)

/** Where the formatting opened at `from` by `mark` closes, or -1 (NoneTask's src/features/journal/inline.ts). */
function closing(text: string, from: number, mark: string): number {
  const start = from + mark.length
  if (!text[start] || /\s/.test(text[start])) return -1
  if (mark.length === 1 && text[start] === mark) return -1
  if (mark === '_' && isWord(text[from - 1])) return -1
  for (let i = start + 1; i <= text.length - mark.length; i++) {
    if (!text.startsWith(mark, i) || /\s/.test(text[i - 1])) continue
    if (mark.length === 1 && text[i + 1] === mark) {
      i++
      continue
    }
    if (mark === '_' && isWord(text[i + 1])) continue
    if (mark.length === 2 && text[i + 2] === mark[0]) continue
    return i
  }
  return -1
}

/** The text without the symbols of its formatting (**negrito**, *itálico*, __sublinhado__). */
export function plainText(text: string): string {
  let plain = ''
  let i = 0
  while (i < text.length) {
    const mark = ['**', '__', '*', '_'].find((symbol) => text.startsWith(symbol, i) && closing(text, i, symbol) > 0)
    if (!mark) {
      plain += text[i++]
      continue
    }
    const end = closing(text, i, mark)
    plain += plainText(text.slice(i + mark.length, end))
    i = end + mark.length
  }
  return plain
}

export function signOf({ type, status }: Pick<Bullet, 'type' | 'status'>): Sign {
  if (type === 'note') return 'nota'
  if (type === 'event') return status === 'done' ? 'evento-feito' : 'evento'
  return ({ done: 'feita', migrated: 'migrada', scheduled: 'agendada', cancelled: 'cancelada' } as Partial<Record<Bullet['status'], Sign>>)[status] ?? 'tarefa'
}

/** The signifiers written before a bullet's sign, in NoneTask's order: *, !, then the others. */
export const marksOf = ({ priority, inspiration, marks }: Pick<Bullet, 'priority' | 'inspiration' | 'marks'>): string[] => [
  ...(priority ? ['*'] : []),
  ...(inspiration ? ['!'] : []),
  ...(Array.isArray(marks) ? marks.filter((mark) => mark !== '*' && mark !== '!') : []),
]

const MAX_LINES = 30
const MAX_TEXT = 160

/** A bullet as a line to show. `marking`: with which one it is, for a panel that marks them. */
export function lineOf(bullet: Bullet, depth: number, marking = false): TaskLine {
  const marks = marksOf(bullet).join('')
  return {
    sinal: signOf(bullet),
    ...(marks && { marcas: marks }),
    texto: plainText(bullet.text).slice(0, MAX_TEXT),
    ...(bullet.time && { hora: bullet.time }),
    nivel: Math.min(depth, 3),
    ...(marking && { id: bullet.id }),
  }
}

/**
 * What is still open on the page. A bullet that is over (done, moved to another day, dropped) goes away,
 * unless something under it is still open. A panel that marks them (`marking`) keeps the ones done, to unmark.
 */
export function tasksOfDay(bullets: Bullet[], marking = false): TasksOfDay {
  const lines = pageLines(bullets)
  const shown = new Array<boolean>(lines.length).fill(false)
  for (let i = lines.length - 1; i >= 0; i--) {
    const { status, type } = lines[i].bullet
    shown[i] = status === 'open' || type === 'note' || (marking && status === 'done')
    for (let j = i + 1; !shown[i] && j < lines.length && lines[j].depth > lines[i].depth; j++) shown[i] = shown[j]
  }
  const tasks = bullets.filter((bullet) => bullet.type === 'task')
  return {
    abertas: tasks.filter((task) => task.status === 'open').length,
    feitas: tasks.filter((task) => task.status === 'done').length,
    linhas: lines
      .filter((_, i) => shown[i])
      .slice(0, marking ? 2 * MAX_LINES : MAX_LINES)
      .map(({ bullet, depth }) => lineOf(bullet, depth, marking)),
  }
}
