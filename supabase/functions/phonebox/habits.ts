// NoneFit's rules for the habits of a day, as the app has them (src/features/habits). They are kept here,
// without the app's database, for the function to run on its own; rules.test.ts holds the two together.
import { shiftDay } from '../mcp/dates.ts'

export interface Habit {
  id: string
  name: string
  /** "check" is done or not; "count" adds up a quantity (cups, pages…). */
  kind: 'check' | 'count'
  unit?: string
  polarity: 'good' | 'bad'
  target?: number
  startDate: string
  archived?: 0 | 1
  order?: number
  time?: string
  reminder?: { time: string }
  frequency?: { times: number; per: 'week' }
}

export interface HabitLog {
  habitId: string
  date: string
  value: number
  skipped?: 0 | 1 | null
}

export interface HabitLine {
  nome: string
  estado: 'aberto' | 'feito' | 'pulado'
  /** "2/3 na semana", "3/8 copos". */
  detalhe?: string
  /** When in the day it's usually done ("07:30"). */
  hora?: string
  /** For a panel that marks them (`marking`): which one it is, and how much of it was logged today. */
  id?: string
  valor?: number
}

export interface HabitsOfDay {
  /** The day's goals met, and how many there are. */
  feitos: number
  total: number
  itens: HabitLine[]
}

const numbers = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

/** The Sunday of the day's week. */
export const weekStart = (day: string): string => shiftDay(day, -new Date(`${day}T12:00:00Z`).getUTCDay())

export const goalOf = (habit: Pick<Habit, 'kind' | 'target'>): number => (habit.kind === 'count' ? (habit.target ?? 1) : 1)

/** Whether a day's value reaches the goal of a habit to do. */
export const isMet = (habit: Habit, value = 0): boolean => value >= goalOf(habit)

/** A weekly habit's target, 1 to 6 days a week; undefined for a daily one (seven a week is every day). */
export function weeklyTimes(habit: Habit): number | undefined {
  const times = habit.frequency?.per === 'week' ? Math.round(habit.frequency.times) : undefined
  return times !== undefined && times >= 1 && times <= 6 ? times : undefined
}

/**
 * The habits to do on `day`, in the app's order: still to do with a time, then without one and the
 * weekly ones, then what's settled. The ones to avoid ask for nothing, so they stay out, and a weekly
 * habit leaves once its week is met, except on a day it was done. The goals are counted as the app
 * does: a skipped habit isn't asked for, and a weekly one only counts on a day it was done.
 */
export function habitsOfDay(day: string, habits: Habit[], logs: HabitLog[], marking = false): HabitsOfDay {
  const byDay = new Map(logs.map((log) => [`${log.habitId}:${log.date}`, log]))
  const week = Array.from({ length: 7 }, (_, i) => shiftDay(weekStart(day), i))
  const lines: { line: HabitLine; group: number; time: string; order: number }[] = []
  let done = 0
  let total = 0
  for (const habit of habits) {
    if (habit.polarity !== 'good' || habit.archived === 1) continue
    const log = byDay.get(`${habit.id}:${day}`)
    if (day < habit.startDate && !log) continue
    const skipped = log?.skipped === 1
    const met = !skipped && isMet(habit, log?.value)
    const times = weeklyTimes(habit)
    const count = week.filter((date) => {
      const other = byDay.get(`${habit.id}:${date}`)
      return date >= habit.startDate && other?.skipped !== 1 && isMet(habit, other?.value)
    }).length
    if (times !== undefined && !met && count >= times) continue
    if (met) done++
    if (met || (!skipped && times === undefined)) total++
    const time = habit.time ?? habit.reminder?.time
    const detail = [
      habit.kind === 'count' && `${numbers.format(log?.value ?? 0)}/${numbers.format(goalOf(habit))}${habit.unit ? ` ${habit.unit}` : ''}`,
      times !== undefined && `${count}/${times} na semana`,
    ].filter(Boolean)
    lines.push({
      line: {
        nome: habit.name,
        estado: skipped ? 'pulado' : met ? 'feito' : 'aberto',
        ...(detail.length > 0 && { detalhe: detail.join(' · ') }),
        ...(time && { hora: time }),
        ...(marking && { id: habit.id, valor: log?.value ?? 0 }),
      },
      group: skipped || met ? 2 : times === undefined && time ? 0 : 1,
      time: time ?? '99:99',
      order: habit.order ?? 0,
    })
  }
  lines.sort((a, b) => a.group - b.group || a.time.localeCompare(b.time) || a.order - b.order)
  return { feitos: done, total, itens: lines.map(({ line }) => line) }
}
