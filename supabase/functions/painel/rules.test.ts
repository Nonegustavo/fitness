// The function writes what the panel's marks mean by itself (it can't load the app's code, which comes with the
// database and the screens). Here each write is put beside the app's own, and beside what the app makes of it.
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { alive, remove } from '../../../src/db/repo.ts'
import { db } from '../../../src/db/schema.ts'
import type { Activity as AppActivity, DailyHealth, FoodLog, Habit, HabitLog, MealKey, Settings, SmartReminders, Synced, WeightEntry } from '../../../src/db/types.ts'
import { activityLabel } from '../../../src/features/activities/activities.ts'
import { metricSeries } from '../../../src/features/body/body.ts'
import { checkInFrom, pendingGoals, pendingProposal } from '../../../src/features/food/checkIn.ts'
import { hrvStatus } from '../../../src/features/garmin/recovery.ts'
import { needParts, sleepPlan, tonightWakeDate, wakeFromText } from '../../../src/features/garmin/sleepPlan.ts'
import { dayGoals } from '../../../src/features/habits/day.ts'
import { setHabitValue, skipHabitDay } from '../../../src/features/habits/habits.ts'
import { dailyLoads } from '../../../src/features/running/load.ts'
import { isRun } from '../../../src/features/running/running.ts'
import { nextStep, type NowDay, type NowStep } from '../../../src/features/today/now.ts'
import { addWater, MAX_WATER_ML as APP_MAX_WATER_ML, sumMl } from '../../../src/features/water/water.ts'
import { dayKey, formatTime, shiftDay } from '../../../src/lib/dates.ts'
import { changeOver } from '../../../src/lib/stats.ts'
import { goalText, sleepGlance } from '../../../src/panel/glance.ts'
import { pullChanges, pushChanges, type RemoteRecord } from '../../../src/sync/engine.ts'
import { clock, TIME_ZONE, zonedTime } from '../mcp/dates.ts'
import { weekStart } from '../phonebox/habits.ts'
import type { DayData, Workout } from '../phonebox/phonebox.ts'
import { random } from '../phonebox/random.ts'
import { database } from './database.ts'
import { weekGoals, type GoalSettings, type NewGoals } from './goals.ts'
import { MAX_WATER_ML, take, type Mark, type Place } from './marks.ts'
import { APP, steps, type Activity, type Step } from './now.ts'
import { sleepOf, tonightEnds, type HealthDay } from './sleep.ts'
import { markStore } from './supabase.ts'
import { TREND_DAYS, WEIGHT_DAYS, weightOf } from './weight.ts'

const USER = '00000000-0000-4000-8000-000000000001'
/** Like `Place`, only of NoneFit's table. */
const record = (collection: string, id: string): Place => ({ table: 'records', collection, id })
/** The function files everything under the day in Brasília; the app, under the device's. */
const here = Intl.DateTimeFormat().resolvedOptions().timeZone === TIME_ZONE

beforeEach(async () => {
  await Promise.all(db.tables.map((table) => table.clear()))
})

/** The server between the function and a device with the app. */
function server() {
  const base = database(USER)
  const store = markStore('https://x.test', 'k', USER, base.fetcher)
  let rev = 0
  return {
    ...base,
    mark: (mark: Mark) => take(mark, store),
    /** What the device has and the server doesn't, as its sync sends it. */
    push: () =>
      pushChanges(db, {
        push: async (rows: RemoteRecord[]) => rows.forEach((row) => base.put(record(row.collection, row.id), row.data, row.updated_at, row.deleted)),
        pull: async () => [],
      }),
    pull: (collection: string, id: string) => {
      const row = base.get(record(collection, id))
      return pullChanges(db, { push: async () => {}, pull: async (after) => (row && after < ++rev ? [{ ...row, collection, id, rev }] : []) })
    },
  }
}

/** Without what a sync adds: when, and whether it was sent. */
const what = <T extends Synced>({ updatedAt: _updatedAt, dirty: _dirty, ...row }: T) => row

describe('a mark on the panel', () => {
  const day = '2026-12-26'
  const habits = [
    { id: 'faz', kind: 'check' },
    { id: 'conta', kind: 'count', target: 8 },
    { id: 'conta sem meta', kind: 'count' },
  ].map((habit) => ({ ...habit, name: habit.id, polarity: 'good', startDate: '2026-01-01', archived: 0, order: 0 }) as unknown as Habit)

  it.each(habits.map((habit) => [habit.id, habit] as const))('writes a habit as the app does: %s', async (_, habit) => {
    const id = `${habit.id}:${day}`
    const goal = habit.target ?? 1
    const { put, mark, push, pull } = server()
    const { id: _id, ...data } = habit
    put(record('habits', habit.id), data as unknown as Record<string, unknown>)
    for (const start of [async () => {}, () => skipHabitDay(habit, day, 'Chuva')]) {
      await start()
      await push()
      // The same tap in the app, and what it leaves there.
      await setHabitValue(habit, day, goal)
      const own = what((await db.habitLogs.get(id)) as HabitLog)
      await db.habitLogs.clear()
      await mark({ tipo: 'habito', id: habit.id, dia: day, feito: true, em: Date.now() + 1 })
      await pull('habitLogs', id)
      expect(what((await db.habitLogs.get(id)) as HabitLog)).toEqual(own)

      await setHabitValue(habit, day, 0)
      const undone = what((await db.habitLogs.get(id)) as HabitLog)
      await db.habitLogs.clear()
      await mark({ tipo: 'habito', id: habit.id, dia: day, feito: false, em: Date.now() + 2 })
      await pull('habitLogs', id)
      expect(what((await db.habitLogs.get(id)) as HabitLog)).toEqual(undone)
    }
  })

  it.runIf(here)('writes a glass of water as the app does, and takes it away as the app does', async () => {
    const own = await addWater(250)
    await db.waterLogs.clear()
    const { mark, pull } = server()
    const id = '3f0c1d2e-0000-4000-8000-00000000000a'
    const glass: Mark = { tipo: 'agua', id, ml: 250, hora: own.time, desfeito: false, em: own.time }
    await mark(glass)
    await pull('waterLogs', id)
    const logged = (await db.waterLogs.get(id))!
    // The app's has the place of a container, empty.
    expect({ ...what(logged), containerId: undefined }).toEqual({ ...what(own), id })
    expect(sumMl(alive(await db.waterLogs.where('date').equals(dayKey()).toArray()))).toBe(250)

    await remove(db.waterLogs, id)
    const removed = what((await db.waterLogs.get(id))!)
    await db.waterLogs.put(logged)
    await mark({ ...glass, desfeito: true, em: own.time + 1 })
    await pull('waterLogs', id)
    expect(what((await db.waterLogs.get(id))!)).toEqual(removed)
  })

  it('has the app’s limit for a glass', () => {
    expect(MAX_WATER_ML).toBe(APP_MAX_WATER_ML)
  })
})

const two = (n: number) => String(n).padStart(2, '0')
const clockOf = (minutes: number) => `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`

describe('"Agora"', () => {
  /** What both go by. The times are of the day, in the zone each side lives in. */
  interface Rows {
    today: string
    minutes: number
    active?: { id: string; name: string }
    agenda: (Workout & { date: string })[]
    weighed: string[]
    meals: { date: string; meal: MealKey }[]
    drunk: number
    waterGoalMl?: number
    glassMl?: number
    habits: Habit[]
    logs: HabitLog[]
    journaled: boolean
    runs: (Omit<Activity, 'startTime'> & { start: number })[]
    smart?: SmartReminders
    goals?: NewGoals
  }

  function made(seed: number): Rows {
    const { chance, int, pick } = random(seed)
    const today = shiftDay('2026-12-20', int(14))
    // Mostly by day, when there is more to say.
    const minutes = chance(0.85) ? 5 * 60 + int(19 * 60) : int(5 * 60)
    const day = () => shiftDay(today, -int(8))
    return {
      today,
      minutes,
      ...(chance(0.08) && { active: { id: 's1', name: 'Push Day' } }),
      agenda: Array.from({ length: int(5) }, (_, i) => ({
        date: shiftDay(today, chance(0.6) ? 0 : int(7)),
        kind: pick(['gym', 'run', 'walk', 'rest', 'race']),
        title: `Treino ${i}`,
        status: pick(['planned', 'planned', 'planned', 'done', 'missed']),
        ...(chance(0.8) && { time: clockOf(chance(0.5) ? Math.min(1439, Math.max(0, minutes - 90 + int(240))) : int(1440)) }),
      })),
      weighed: Array.from({ length: int(3) }, day),
      meals: Array.from({ length: int(12) }, () => ({ date: chance(0.2) ? today : day(), meal: pick(['breakfast', 'lunch', 'snack', 'dinner'] as MealKey[]) })),
      drunk: int(3500),
      ...(chance(0.6) && { waterGoalMl: pick([0, 2000, 2750, 4000]) }),
      ...(chance(0.7) && { glassMl: pick([200, 710]) }),
      habits: Array.from({ length: int(7) }, (_, i) => ({
        id: `h${i}`,
        name: `Hábito ${i}`,
        kind: pick(['check', 'count']),
        polarity: chance(0.8) ? 'good' : 'bad',
        ...(chance(0.5) && { target: 1 + int(3) }),
        startDate: chance(0.85) ? '2026-01-01' : shiftDay(today, 1),
        archived: chance(0.1) ? 1 : 0,
        order: int(9),
        ...(chance(0.3) && { frequency: { per: 'week', times: 1 + int(7) } }),
      })) as unknown as Habit[],
      logs: Array.from({ length: int(7) }, (_, i) => ({ id: `h${i}:${today}`, habitId: `h${i}`, date: today, value: int(4), ...(chance(0.2) && { skipped: 1 }) })) as unknown as HabitLog[],
      journaled: chance(0.4),
      runs: Array.from({ length: chance(0.3) ? 1 + int(2) : 0 }, (_, i) => ({
        id: `a${i}`,
        sport: pick(['running', 'running', 'walking']),
        subSport: pick([undefined, 'treadmill', 'trail', 'track', 'indoorRunning', 'street', 'strengthTraining']),
        ...(chance(0.4) && { title: 'Parque' }),
        start: int(Math.max(1, minutes)),
        elapsedSec: int(5400),
        ...(chance(0.2) && { notes: pick(['Boa', ' ']) }),
        ...(chance(0.2) && { effort: 6 }),
      })),
      ...(chance(0.4) && { smart: { weighIn: pick(['06:00', '10:30']), lunch: pick(['11:45', '09:00']), ...(chance(0.5) && { dinner: '19:15' }) } as SmartReminders }),
      ...(chance(0.5) && { goals: { kcal: 2150 + int(400), delta: int(3) * 125 - 125 } }),
    }
  }

  /** What the app says of them (useNowStep, in src/features/today/NowCard.tsx). */
  function inTheApp({ today, minutes, ...rows }: Rows): NowStep | undefined {
    const at = (date: string, time: string) => new Date(`${date}T${time}:00`).getTime()
    const [run] = rows.runs
      .map(({ start, ...run }) => ({ ...run, startTime: at(today, '00:00') + start * 60_000 }))
      .filter((run) => isRun(run) && !run.notes?.trim() && !run.effort)
      .sort((a, b) => b.startTime - a.startTime)
    const habits = rows.habits.filter((habit) => habit.archived === 0 && habit.startDate <= today).sort((a, b) => a.order - b.order)
    return nextStep(
      {
        today,
        active: rows.active,
        agenda: rows.agenda.map(({ time, ...item }) => ({ ...item, time: time ? at(item.date, time) : undefined })) as NowDay['agenda'],
        weighed: rows.weighed.includes(today),
        weighsIn: rows.weighed.some((date) => date >= shiftDay(today, -7) && date < today),
        meals: new Set(rows.meals.filter(({ date }) => date === today).map(({ meal }) => meal)),
        usualMeals: new Set(rows.meals.filter(({ date }) => date < today).map(({ meal }) => meal)),
        waterMl: rows.drunk,
        waterGoalMl: rows.waterGoalMl ?? 3000,
        glassMl: rows.glassMl ?? 250,
        habitsLeft: dayGoals(habits, new Map(rows.logs.map((log) => [log.habitId, log]))).left.map(({ name }) => name),
        journaled: rows.journaled,
        uncommented: run && { id: run.id, title: run.title ?? activityLabel(run), endedAt: run.startTime + run.elapsedSec * 1000 },
        smart: rows.smart,
        checkIn: rows.goals,
      },
      new Date(at(today, clockOf(minutes))),
    )
  }

  function fromTheFunction({ today, minutes, ...rows }: Rows): Step[] {
    const day: DayData = {
      agenda: [...new Set(rows.agenda.map(({ date }) => date))].sort().map((id) => ({ id, items: rows.agenda.filter(({ date }) => date === id) })),
      water: [{ ml: rows.drunk }],
      waterGoalMl: rows.waterGoalMl,
      habits: rows.habits as DayData['habits'],
      habitLogs: rows.logs as DayData['habitLogs'],
      page: [],
      copies: [],
      repeating: [],
    }
    const activities = rows.runs.map(({ start, ...run }) => ({ ...run, startTime: zonedTime(today, '00:00') + start * 60_000 }))
    const { active, meals, glassMl, journaled, goals } = rows
    const weighed = rows.weighed.filter((date) => date >= shiftDay(today, -7))
    return steps(today, day, { active, weighed, meals, glassMl, journaled, activities, reminders: rows.smart, goals }, zonedTime(today, clockOf(minutes)))
  }

  const ABOUT: Record<NowStep['kind'], Step['sobre']> = {
    workout: 'treino',
    upcoming: 'treino',
    weighIn: 'pesagem',
    comment: 'corrida',
    meal: 'refeicao',
    water: 'agua',
    checkIn: 'metas',
    habits: 'habitos',
    journal: 'diario',
  }

  /** The app's words, as the function writes them. */
  function written({ kind, agendaKind, when, title, detail, action }: NowStep, today: string): Step {
    const botao =
      action?.type === 'water'
        ? { texto: action.label, ml: action.ml }
        : // The one thing that is different: a panel doesn't start the workout, it opens its page.
          action?.type === 'start'
          ? { texto: 'Detalhes', abre: `${APP}/calendario?dia=${today}` }
          : { texto: action!.label, abre: `${APP}${action!.to}` }
    return { sobre: ABOUT[kind], ...(agendaKind && { tipo: agendaKind }), quando: when as Step['quando'], titulo: title, detalhe: detail, botao }
  }

  /** The day after doing what the app asked for. */
  function done(rows: Rows, { kind, title, action }: NowStep): Rows {
    if (kind === 'workout' && rows.active) return { ...rows, active: undefined }
    if (kind === 'workout') return { ...rows, agenda: rows.agenda.map((item) => (item.date === rows.today && title.startsWith(item.title) ? { ...item, status: 'done' } : item)) }
    if (kind === 'weighIn') return { ...rows, weighed: [...rows.weighed, rows.today] }
    if (kind === 'comment') return { ...rows, runs: rows.runs.map((run) => ({ ...run, effort: 5 })) }
    if (kind === 'meal') return { ...rows, meals: [...rows.meals, { date: rows.today, meal: /refeicao=(\w+)/.exec((action as { to: string }).to)![1] as MealKey }] }
    if (kind === 'water') return { ...rows, drunk: 9000 }
    if (kind === 'checkIn') return { ...rows, goals: undefined }
    if (kind === 'habits') return { ...rows, habits: [] }
    return { ...rows, journaled: true }
  }

  it('is what the app says, and what it says next once that is done', () => {
    const seen = new Map<string, number>()
    for (let seed = 1; seed <= 1500; seed++) {
      let rows = made(seed)
      const all = fromTheFunction(rows)
      for (const step of all) {
        const app = inTheApp(rows)
        seen.set(app?.kind ?? 'nothing', (seen.get(app?.kind ?? 'nothing') ?? 0) + 1)
        const last = step.quando === 'Próximo treino'
        // "Tudo em dia por agora" only when it is the one thing there.
        expect(step, `seed ${seed}`).toEqual({ ...written(app!, rows.today), ...(last && all.length > 1 && { detalhe: undefined }) })
        if (last) expect(all.at(-1)).toBe(step)
        else rows = done(rows, app!)
      }
      if (all.at(-1)?.quando !== 'Próximo treino') expect(inTheApp(rows), `seed ${seed}`).toBeUndefined()
    }
    // Every kind of step came up, many times.
    for (const kind of Object.keys(ABOUT)) expect(seen.get(kind), kind).toBeGreaterThan(20)
  })

  it('proposes the week’s new targets as the app’s check-in does', () => {
    const week = '2026-12-27'
    let [proposed, none] = [0, 0]
    for (let seed = 1; seed <= 600; seed++) {
      const { chance, int, pick } = random(seed)
      const macros = () => ({ kcal: 1400 + 10 * int(180), protein: 60 + int(140), carbs: 100 + int(250), fat: 25 + int(90) })
      const [logs, weighs, start, drift, eats] = [pick([0.6, 0.9, 1]), pick([0.4, 0.8, 1]), 60 + int(400) / 10, (int(21) - 10) / 200, 1500 + int(1500)]
      const past = (days: number) => Array.from({ length: days }, (_, i) => shiftDay(week, i + 1 - days))
      const settings: GoalSettings = {
        ...(chance(0.95) && { nutrition: { normal: macros(), ...(chance(0.4) && { training: macros() }) } }),
        ...(chance(0.95) && { weightGoal: { targetKg: start + int(200) / 10 - 10, kgPerWeek: pick([-0.8, -0.4, -0.25, 0, 0.25]) } }),
        ...(chance(0.3) && { goalCheckIn: { week: pick([week, '2026-12-20']) } }),
      }
      const foodLogs = past(40).flatMap((date) => (chance(logs) ? Array.from({ length: 3 }, () => ({ date, nutrients: { kcal: Math.round(eats / 3) + int(300) - 150 } })) : []))
      const weights = past(pick([20, 45, 400]))
        .filter(() => chance(weighs))
        .flatMap((date, i) => Array.from({ length: chance(0.1) ? 2 : 1 }, (_, j) => ({ date, time: Date.parse(`${date}T0${9 - 2 * j}:00:00Z`), weightKg: start + drift * i + int(12) / 10 })))
      const sessions = past(35).filter(() => chance(0.4)).map((date) => ({ date }))
      const app = checkInFrom({ foodLogs: foodLogs as FoodLog[], weights: weights as WeightEntry[], sessions }, settings as Settings, week)
      const pending = pendingGoals(pendingProposal(app, (settings as Settings).goalCheckIn))
      const mine = weekGoals(week, settings, {
        eaten: foodLogs.map(({ date, nutrients }) => ({ date, kcal: nutrients.kcal })),
        weights: weights.filter(({ date }) => date >= shiftDay(week, -TREND_DAYS)),
        trained: sessions.map(({ date }) => date),
      })
      expect(mine, `seed ${seed}`).toEqual(pending)
      if (pending) proposed++
      else none++
    }
    expect(Math.min(proposed, none)).toBeGreaterThan(80)
    expect(weekStart(week)).toBe(week)
  })
})

describe('the nights', () => {
  /** A moment of a day, by the clock of whoever reads it: the app's device, or the function in Brasília. */
  const local = (day: string, time: string) => new Date(`${day}T${time}:00`).getTime()
  const brasilia = (day: string, time: string) => Date.parse(`${day}T${time}:00-03:00`)

  function made(seed: number) {
    const { chance, int, pick } = random(seed)
    const today = shiftDay('2026-12-20', int(14))
    const [bed, wakes, every] = [21 * 60 + int(240), 5 * 60 + int(180), pick([0.3, 0.8, 1])]
    const nights = Array.from({ length: 40 }, (_, i) => shiftDay(today, i - 39))
      .filter(() => chance(every))
      .map((id) => {
        const from = bed - 60 + int(150)
        const until = wakes - 30 + int(90) + ([0, 6].includes(new Date(`${id}T12:00:00Z`).getUTCDay()) ? 60 : 0)
        const inBed = until + 1440 - from
        const awake = int(50)
        return {
          id,
          slept: chance(0.95),
          timed: chance(0.95),
          start: [from >= 1440 ? id : shiftDay(id, -1), clockOf(from % 1440)] as const,
          end: [id, clockOf(until)] as const,
          sleep: {
            ...(chance(0.9) && { score: 40 + int(61) }),
            totalSec: Math.max(0, inBed - awake) * 60 + int(60),
            ...(chance(0.9) && { deepSec: int(7200), lightSec: int(14_400), remSec: int(7200), awakeSec: awake * 60 }),
          },
          ...(chance(0.8) && { hrv: { lastNight: 20 + int(70), weeklyAvg: 50, status: pick(['BALANCED', 'UNBALANCED', 'LOW', 'POOR', 'NONE']), balancedLow: 40, balancedHigh: 60 } }),
          ...(chance(0.8) && { restingHr: 40 + int(30) }),
          ...(chance(0.8) && { bodyBattery: { low: int(40), high: 60 + int(41), charged: 50 } }),
        }
      })
    const activities = Array.from({ length: int(4) }, () => ({ date: shiftDay(today, -int(3)), ...(chance(0.9) && { hrZones: { seconds: Array.from({ length: 6 }, () => int(2400)), limits: [100, 120, 140, 160, 180, 200] } }) }))
    return { today, minutes: int(1440), nights, activities, goalMin: pick([undefined, undefined, 420, 450, 510]) }
  }
  type Made = ReturnType<typeof made>
  /** A night as it is kept, with its times by one of the clocks. */
  const kept = ({ nights }: Made, at: (day: string, time: string) => number) =>
    nights.map(({ id, slept, timed, start, end, sleep, ...more }) => ({ id, ...more, ...(slept && { sleep: { ...sleep, ...(timed && { start: at(...start), end: at(...end) }) } }) })) as unknown as DailyHealth[]

  it('ask for tonight what the app asks for, and say of each one what the app says', () => {
    const seen = { late: 0, trained: 0, timeless: 0, small: 0 }
    for (let seed = 1; seed <= 800; seed++) {
      const rows = made(seed)
      const { today, minutes, activities, goalMin } = rows
      const now = brasilia(today, clockOf(minutes))
      const morning = tonightWakeDate(today, Math.floor(minutes / 60))
      expect(tonightEnds(today, now)).toBe(morning)
      const days = kept(rows, local)
      const plan = sleepPlan({
        days: days.filter(({ id }) => id >= shiftDay(morning, -28) && id <= morning),
        wakeDate: morning,
        goalMin: goalMin ?? 480,
        load: dailyLoads(activities as AppActivity[]).get(shiftDay(morning, -1)),
      })
      const { meta, noites, hoje } = sleepOf(today, morning, {
        // As the database gives them: what isn't there comes as null.
        days: kept(rows, brasilia)
          .filter(({ id }) => id >= shiftDay(morning, -28) && id <= morning)
          .map(({ id, sleep = null, hrv = null, restingHr = null, bodyBattery: battery = null }) => ({ id, sleep, hrv, restingHr, battery }) as HealthDay),
        goalMin,
        zones: activities.filter(({ date }) => date === shiftDay(morning, -1)).map(({ hrZones }) => hrZones?.seconds ?? null),
      })
      const [goal, ...more] = needParts(plan)
      const part = (name: string) => more.find(({ label }) => label.includes(name))?.minutes
      expect(hoje, `seed ${seed}`).toEqual({
        dia: morning,
        precisa: plan.needMin,
        partes: { meta: goal.minutes, faltou: part('faltou'), treino: part('Treino') },
        rende: plan.efficiency,
        dormir: plan.bedtime,
        acordar: plan.wake,
        costuma: plan.wake === undefined ? undefined : wakeFromText(plan),
        tarde: plan.usualBedtime === undefined ? undefined : { dormir: plan.usualBedtime, dorme: plan.usualSleepMin },
      })
      seen.late += Number(!!hoje.tarde)
      seen.trained += Number(!!hoje.partes.treino)
      seen.timeless += Number(hoje.dormir === undefined)
      seen.small += Number(morning === today)

      expect(meta).toBe(goalMin ?? 480)
      const shown = days.filter(({ id }) => id > shiftDay(today, -14))
      expect(noites.map(({ dia }) => dia)).toEqual(shown.filter(({ id: _id, ...day }) => Object.keys(day).length).map(({ id }) => id))
      for (const night of noites) {
        const day = shown.find(({ id }) => id === night.dia)!
        const glance = sleepGlance([day], meta)
        expect(night, `seed ${seed}`).toMatchObject({
          ...(glance && { dormiu: Math.round(glance.totalSec / 60), meta: goalText(glance.goalDiffMin), ...(glance.score !== undefined && { nota: glance.score, palavra: glance.quality }) }),
          ...(glance?.start !== undefined && { de: formatTime(glance.start), ate: formatTime(glance.end!) }),
          ...(day.hrv && { hrv: { ms: day.hrv.lastNight, de: 40, ate: 60 } }),
          ...(day.bodyBattery && { bateria: { min: day.bodyBattery.low, max: day.bodyBattery.high } }),
        })
        expect(night.hrv?.estado).toBe(hrvStatus(day.hrv?.status))
        expect(night.fc).toBe(day.restingHr)
      }
    }
    for (const [what, times] of Object.entries(seen)) expect(times, what).toBeGreaterThan(40)
  })
})

describe('the weight', () => {
  it('has the app’s trend, and changes as in the app', () => {
    let short = 0
    for (let seed = 1; seed <= 300; seed++) {
      const { chance, int, pick } = random(seed)
      const today = shiftDay('2026-12-20', int(14))
      const [length, often, start, drift] = [pick([1, 5, 40, 420]), pick([0.2, 0.9, 1]), 60 + int(400) / 10, (int(21) - 10) / 200]
      const weights = Array.from({ length }, (_, i) => shiftDay(today, i + 1 - length))
        .filter((_, i) => i === length - 1 || chance(often))
        .flatMap((date, i) =>
          Array.from({ length: chance(0.15) ? 2 : 1 }, (_, j) => ({ date, time: Date.parse(`${date}T${clockOf(int(700) + 720 * j)}:00-03:00`), weightKg: Math.round((start + drift * i + int(12) / 10) * 10) / 10 })),
        )
      const goal = pick([undefined, null, { targetKg: start - 5, kgPerWeek: -0.4 }, { targetKg: start - 5, kgPerWeek: -0.4, startKg: start }])
      const { readings, trend } = metricSeries(weights as WeightEntry[], ({ weightKg }) => weightKg)
      const last = weights.at(-1)!
      const mine = weightOf(today, { weights: weights.filter(({ date }) => date >= shiftDay(today, -WEIGHT_DAYS)), goal })!
      const { kg, dia, hora, tendencia, em7, em30, meta, dias } = mine
      expect({ kg, dia, hora }).toEqual({ kg: last.weightKg, dia: last.date, hora: clock(last.time) })
      expect(tendencia).toBeCloseTo(trend.at(-1)!.value, 9)
      for (const [mineIn, days] of [[em7, 7], [em30, 30]] as const) {
        const app = changeOver(trend, days)
        if (app === undefined) expect(mineIn).toBeUndefined()
        else expect(mineIn, `seed ${seed}`).toBeCloseTo(app, 9)
        if (app === undefined) short++
      }
      expect(meta).toEqual(goal ? { kg: goal.targetKg, inicio: goal.startKg } : undefined)
      const shown = trend.filter(({ date }) => date >= shiftDay(today, -60))
      expect(dias.map(({ dia: day }) => day)).toEqual(shown.map(({ date }) => date))
      dias.forEach((day, i) => {
        expect(day.tendencia).toBeCloseTo(shown[i].value, 9)
        expect(day.kg).toBe(readings.find(({ date }) => date === day.dia)!.value)
      })
    }
    expect(short).toBeGreaterThan(50)
    expect(weightOf('2026-12-26', { weights: [] })).toBeNull()
  })
})
