// A month of NoneTask's calendar (its src/features/journal/WeekStrip.tsx): whole weeks from Sunday, a dot for
// each bullet of a day, and the bullets themselves, for a panel to open a day.
import { shiftDay } from '../mcp/dates.ts'
import { weekStart } from '../phonebox/habits.ts'
import type { DayData } from '../phonebox/phonebox.ts'
import { lineOf, pageLines, withRepeats, type Bullet, type TaskLine } from '../phonebox/tasks.ts'

export interface MonthDay {
  dia: string
  /** How many bullets NoneTask's calendar counts on it: not the ones left out of the calendar. */
  pontos: number
  /** The whole page, also with what was moved to another day or dropped. */
  linhas: TaskLine[]
}

export interface Month {
  /** "2026-12". */
  mes: string
  dias: MonthDay[]
  /** Opens a day in NoneTask, with the day written after it. */
  abre: string
}

export interface MonthData {
  /** The bullets of all its days. */
  bullets: Bullet[]
  /** The ids of the copies of repeating bullets already written from today on, the deleted ones too. */
  copies: string[]
}

/** The app's address, public in its own repository. */
const APP = 'https://nonegustavo.github.io/nonetask/#/?dia='
const MOST_LINES = 40

export const isMonth = (value: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(value)

/** The first and the last day a month's calendar shows. */
export function monthEnds(month: string): { first: string; last: string } {
  const [year, number] = month.split('-').map(Number)
  const end = `${month}-${String(new Date(Date.UTC(year, number, 0)).getUTCDate()).padStart(2, '0')}`
  return { first: weekStart(`${month}-01`), last: shiftDay(weekStart(end), 6) }
}

/** `repeating` and `holidays` come with the day. */
export function monthOf(month: string, today: string, { bullets, copies }: MonthData, { repeating, holidays }: Pick<DayData, 'repeating' | 'holidays'>): Month {
  const { first, last } = monthEnds(month)
  const byDay = new Map<string, Bullet[]>()
  for (const bullet of bullets) if (bullet.date) byDay.set(bullet.date, [...(byDay.get(bullet.date) ?? []), bullet])
  const dias: MonthDay[] = []
  for (let dia = first; dia <= last; dia = shiftDay(dia, 1)) {
    const written = byDay.get(dia) ?? []
    // The copies of what repeats are written when NoneTask is opened on the day: until then its page has them, and
    // its calendar doesn't. Today's are already as good as written.
    const page = dia < today ? written : withRepeats(dia, written, repeating, copies, holidays)
    dias.push({
      dia,
      pontos: (dia === today ? page : written).filter(({ offCalendar }) => !offCalendar).length,
      linhas: pageLines(page)
        .slice(0, MOST_LINES)
        .map(({ bullet, depth }) => lineOf(bullet, depth, true)),
    })
  }
  return { mes: month, dias, abre: APP }
}
