// The function carries copies of the apps' rules (it can't load their code, which comes with the database and
// the screens). Here each copy gets the same data as the app's own code, and has to say the same.
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../../src/db/schema.ts'
import type { Habit as AppHabit, HabitLog as AppHabitLog } from '../../../src/db/types.ts'
import { shortTitle as appShortTitle, type AgendaItem } from '../../../src/features/calendar/agenda.ts'
import { AHEAD_DAYS as APP_AHEAD_DAYS } from '../../../src/features/calendar/share.ts'
import { dayGoals, dayState, orderForDay } from '../../../src/features/habits/day.ts'
import { habitTime, weekProgressText, weekResults, weeklyTimes } from '../../../src/features/habits/habits.ts'
import { formatMl as appFormatMl } from '../../../src/lib/format.ts'
import { nextWorkoutFolded } from '../../../src/panel/glance.ts'
import { bulletMarks, dayLines, signShape, type BulletData, type BulletRow } from '../../../src/panel/tasks.ts'
import { habitsOfDay, type Habit, type HabitLog } from './habits.ts'
import { AHEAD_DAYS, formatMl, shortTitle, summary, WATER_GOAL_ML, type DayData, type Workout } from './phonebox.ts'
import { marksOf, pageLines, signOf, type Bullet } from './tasks.ts'

/** Made-up numbers that are the same on every run. */
function random(seed: number) {
  let state = seed
  const next = () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    return state / 2_147_483_648
  }
  return {
    chance: (share: number) => next() < share,
    int: (max: number) => Math.floor(next() * max),
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)],
  }
}

const SUNDAY = 20
const dayOfWeek = (i: number) => `2026-12-${String(SUNDAY + i).padStart(2, '0')}`

describe('the habits of a day', () => {
  /** What the app says of the same habits: its goals, its order, its weeks. */
  function fromTheApp(day: string, habits: AppHabit[], logs: AppHabitLog[]) {
    const alive = habits.filter((habit) => !habit.archived && habit.startDate <= day)
    const today = new Map(logs.filter((log) => log.date === day).map((log) => [log.habitId, log]))
    const weeks = weekResults(alive, logs, day, day)
    const { required, done } = dayGoals(alive, today)
    return {
      feitos: done.length,
      total: required.length,
      itens: orderForDay(alive, today, weeks)
        .filter((habit) => habit.polarity === 'good')
        // As NoneTask does with NoneFit's habits: a week that is met asks for nothing more.
        .filter((habit) => !(weeks.get(habit.id)?.met && dayState(habit, today.get(habit.id)) !== 'done'))
        .map((habit) => ({
          nome: habit.name,
          estado: { open: 'aberto', done: 'feito', skipped: 'pulado' }[dayState(habit, today.get(habit.id)) as 'open' | 'done' | 'skipped'],
          semana: weeklyTimes(habit) === undefined ? undefined : weekProgressText(weeks.get(habit.id)!),
          hora: habitTime(habit),
        })),
    }
  }

  it('are the app’s, in its order, with its count', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const { chance, int, pick } = random(seed)
      const day = dayOfWeek(int(7))
      const habits = Array.from({ length: 1 + int(8) }, (_, i) => ({
        id: `h${i}`,
        name: `Hábito ${i}`,
        kind: pick(['check', 'count']),
        polarity: chance(0.8) ? 'good' : 'bad',
        ...(chance(0.6) && { target: 1 + int(4) }),
        startDate: chance(0.85) ? '2026-01-01' : dayOfWeek(int(7)),
        archived: chance(0.1) ? 1 : 0,
        order: i,
        ...(chance(0.3) && { time: pick(['07:30', '21:00']) }),
        ...(chance(0.2) && { reminder: { time: '20:15', days: [1] } }),
        ...(chance(0.4) && { frequency: { per: 'week', times: 1 + int(7) } }),
      })) as unknown as AppHabit[]
      const logs = habits.flatMap((habit) =>
        Array.from({ length: 7 }, (_, i) => dayOfWeek(i))
          .filter((date) => date <= day && date >= habit.startDate && chance(0.6))
          .map((date) => ({ id: `${habit.id}:${date}`, habitId: habit.id, date, value: int(5), ...(chance(0.15) && { skipped: 1 }) })),
      ) as unknown as AppHabitLog[]
      const mine = habitsOfDay(day, habits as Habit[], logs as HabitLog[])
      const app = fromTheApp(day, habits, logs)
      expect({ feitos: mine.feitos, total: mine.total }, `seed ${seed}`).toEqual({ feitos: app.feitos, total: app.total })
      expect(mine.itens.map(({ nome, estado, detalhe, hora }) => ({ nome, estado, semana: /\d\/\d na semana$/.exec(detalhe ?? '')?.[0], hora })), `seed ${seed}`).toEqual(app.itens)
    }
  })
})

describe('the next workout', () => {
  const today = '2026-12-26'
  const at = (date: string, time?: string) => (time ? new Date(`${date}T${time}:00`).getTime() : undefined)
  const next = (list: (Workout & { date: string })[]) => {
    const agenda = [...new Set(list.map((item) => item.date))].sort().map((id) => ({ id, items: list.filter((item) => item.date === id) }))
    return summary(today, { agenda, water: [], habits: [], habitLogs: [], page: [], copies: [], repeating: [] }).treino
  }
  const cases: Record<string, (Workout & { date: string })[]> = {
    'today, with a time': [{ date: today, kind: 'gym', title: 'Push Day', status: 'planned', time: '18:30' }],
    'tomorrow, without one': [{ date: '2026-12-27', kind: 'run', title: 'Corrida - rodagem 8 km', status: 'planned' }],
    'in the week': [{ date: '2026-12-30', kind: 'walk', title: 'Caminhada', status: 'planned', time: '07:00' }],
    'going on now': [
      { date: today, kind: 'run', title: 'Corrida', status: 'planned', time: '07:00' },
      { date: today, kind: 'gym', title: 'Pull Day', status: 'active', time: '18:30' },
    ],
    'after what is done': [
      { date: today, kind: 'run', title: 'Tiros', status: 'done', time: '07:00' },
      { date: today, kind: 'gym', title: 'Legs', status: 'missed' },
      { date: '2026-12-28', kind: 'gym', title: 'Upper', status: 'planned' },
    ],
  }

  it.each(Object.entries(cases))('is the one the side panel shows: %s', (_, list) => {
    const folded = nextWorkoutFolded(list.map((item) => ({ ...item, key: item.title, time: at(item.date, item.time) })) as unknown as AgendaItem[], today)
    const { proximo } = next(list)
    expect(folded).toBeDefined()
    // "Rodagem 8 km · hoje 07:00" there; the title and the moment apart here, with the weekday whole.
    const [title, moment] = folded!.split(' · ')
    expect(proximo?.titulo).toBe(title)
    const [day, time] = proximo!.quando.split(', ')
    expect(day.toLowerCase().slice(0, 3)).toBe(moment.slice(0, 3).toLowerCase())
    expect(time ?? '').toBe(/\d\d:\d\d$/.exec(moment)?.[0] ?? '')
  })

  it('has the app’s short titles and reaches as far as the published calendar', () => {
    for (const title of ['Corrida', 'Corrida - longão', 'corrida: 5 km', 'Corridinha leve', 'Rodagem', 'Push Day'])
      for (const kind of ['run', 'gym'] as const) expect(shortTitle({ kind, title })).toBe(appShortTitle({ kind, title }))
    expect(AHEAD_DAYS).toBe(APP_AHEAD_DAYS)
  })
})

describe('the water', () => {
  it('is written as in the app, against the same goal when none is set', () => {
    for (let ml = 0; ml <= 6000; ml += 125) expect(formatMl(ml)).toBe(appFormatMl(ml))
    expect(WATER_GOAL_ML).toBe(DEFAULT_SETTINGS.waterGoalMl)
  })
})

describe('the page of NoneTask', () => {
  it('has the order the side panel shows it in', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const { chance, int } = random(seed)
      const bullets: Bullet[] = Array.from({ length: 1 + int(12) }, (_, i) => ({
        id: `b${i}`,
        type: 'task',
        text: `Linha ${i}`,
        status: 'open',
        order: int(6),
        ...(i > 0 && chance(0.4) && { parentId: `b${int(i)}` }),
        ...(chance(0.1) && { parentId: 'gone' }),
      }))
      const rows = bullets.map(({ id, ...data }) => ({ id, data, updated_at: 0 })) as unknown as BulletRow[]
      expect(pageLines(bullets).map(({ bullet, depth }) => [bullet.id, depth])).toEqual(dayLines(rows).map(({ row, depth }) => [row.id, depth]))
    }
  })

  it('has the same signs and signifiers', () => {
    const names = { task: 'tarefa', done: 'feita', migrated: 'migrada', scheduled: 'agendada', cancelled: 'cancelada', event: 'evento', 'done-event': 'evento-feito', note: 'nota' }
    for (const type of ['task', 'event', 'note'] as const)
      for (const status of ['open', 'done', 'migrated', 'scheduled', 'cancelled'] as const) expect(signOf({ type, status })).toBe(names[signShape({ type, status })])
    for (const marks of [{}, { priority: true }, { inspiration: true, marks: ['*', '$', '☎'] }, { priority: true, inspiration: true }] as Partial<BulletData>[])
      expect(marksOf(marks)).toEqual(bulletMarks(marks))
  })
})

it('needs nothing the app doesn’t publish', () => {
  // An empty account: every block says so, and nothing breaks.
  const empty: DayData = { agenda: [], water: [], habits: [], habitLogs: [], page: [], copies: [], repeating: [] }
  expect(summary('2026-12-26', empty)).toEqual({
    dia: '2026-12-26',
    treino: { feitos: [] },
    agua: { ml: 0, metaMl: 3000, texto: '0 ml', meta: '3 L' },
    habitos: { feitos: 0, total: 0, itens: [] },
    tarefas: { abertas: 0, feitas: 0, linhas: [] },
  })
})
