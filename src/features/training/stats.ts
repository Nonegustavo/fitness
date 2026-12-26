import type {
  Equipment,
  Exercise,
  ExerciseType,
  MuscleGroup,
  PerformedSet,
  SessionExercise,
  WorkoutSession,
  WorkoutTemplate,
} from '../../db/types'
import { shiftDay, type DayKey } from '../../lib/dates'

/** Estimated one-rep max (Epley). Only meaningful up to ~12 reps. */
export const epley = (weightKg: number, reps: number): number => (reps <= 1 ? weightKg : weightKg * (1 + reps / 30))

/** Done, non-warm-up sets: the ones that count for volume, weekly sets and records. */
export const workingSets = (exercise: SessionExercise): PerformedSet[] =>
  exercise.sets.filter((set) => set.done && set.kind === 'normal')

export function bestE1rm(sets: PerformedSet[]): number | undefined {
  let best: number | undefined
  for (const set of sets) {
    if (!set.weightKg || !set.reps || set.reps > 12) continue
    const value = epley(set.weightKg, set.reps)
    if (best === undefined || value > best) best = value
  }
  return best
}

type SetValues = Pick<PerformedSet, 'weightKg' | 'reps' | 'durationSec'>

/** A set's estimated 1RM, when it has a load and reps. */
export const setE1rm = (set: SetValues): number | undefined =>
  set.weightKg !== undefined && set.weightKg > 0 && set.reps !== undefined && set.reps > 0
    ? epley(set.weightKg, set.reps)
    : undefined

export type Trend = 'up' | 'down' | 'same'

/** A set against the same set last time (same kind, same position). */
export type SetComparison =
  /** With a load: its estimated 1RM, and the trend when last time's had a load too. */
  | { metric: 'e1rm'; value: number; trend?: Trend }
  /** At body weight: reps more or fewer than last time. */
  | { metric: 'reps'; delta: number; trend: Trend }
  /** Timed: seconds more or fewer than last time. */
  | { metric: 'time'; delta: number; trend: Trend }

const trendOf = (delta: number): Trend => (delta > 0 ? 'up' : delta < 0 ? 'down' : 'same')

/**
 * How a set compares with the same set last time: its estimated 1RM when it has a load (to a tenth
 * of a kilo, as shown), the reps at body weight, the duration when timed. Undefined when there's
 * nothing to show: no reps or time yet, or, at body weight or timed, nothing to compare with.
 */
export function compareSet(
  set: SetValues,
  previous: SetValues | undefined,
  type: ExerciseType,
): SetComparison | undefined {
  if (type === 'time') {
    if (set.durationSec === undefined || previous?.durationSec === undefined) return undefined
    const delta = Math.round(set.durationSec) - Math.round(previous.durationSec)
    return { metric: 'time', delta, trend: trendOf(delta) }
  }
  const loaded = (values: SetValues) => type === 'weight_reps' && (values.weightKg ?? 0) > 0
  if (loaded(set)) {
    const value = setE1rm(set)
    if (value === undefined) return undefined
    const before = previous && loaded(previous) ? setE1rm(previous) : undefined
    return {
      metric: 'e1rm',
      value,
      trend: before === undefined ? undefined : trendOf(Math.round(value * 10) - Math.round(before * 10)),
    }
  }
  // Body weight: reps against last time's, when that one had no load either.
  if (set.reps === undefined || previous?.reps === undefined || loaded(previous)) return undefined
  const delta = set.reps - previous.reps
  return { metric: 'reps', delta, trend: trendOf(delta) }
}

export interface SessionSummary {
  sets: number
  volumeKg: number
  durationMs?: number
}

export function summarize(session: WorkoutSession): SessionSummary {
  let sets = 0
  let volumeKg = 0
  for (const exercise of session.exercises) {
    for (const set of workingSets(exercise)) {
      sets++
      volumeKg += (set.weightKg ?? 0) * (set.reps ?? 0)
    }
  }
  return { sets, volumeKg, durationMs: session.endedAt ? session.endedAt - session.startedAt : undefined }
}

/** Working sets per primary muscle in the finished sessions between two days. */
export function setsByMuscle(
  sessions: WorkoutSession[],
  exercises: Map<string, Exercise>,
  from: DayKey,
  to: DayKey,
): Map<MuscleGroup, number> {
  const counts = new Map<MuscleGroup, number>()
  for (const session of sessions) {
    if (!session.endedAt || session.date < from || session.date > to) continue
    for (const exercise of session.exercises) {
      const muscle = exercises.get(exercise.exerciseId)?.muscle
      const sets = workingSets(exercise).length
      if (muscle && sets > 0) counts.set(muscle, (counts.get(muscle) ?? 0) + sets)
    }
  }
  return counts
}

export interface Performance {
  session: WorkoutSession
  exercise: SessionExercise
}

/** The latest finished session started before `before` (ms) in which the exercise had done sets. */
export function lastPerformance(sessions: WorkoutSession[], exerciseId: string, before: number): Performance | undefined {
  let found: Performance | undefined
  for (const session of sessions) {
    if (!session.endedAt || session.startedAt >= before) continue
    if (found && session.startedAt <= found.session.startedAt) continue
    const exercise = session.exercises.find((e) => e.exerciseId === exerciseId && e.sets.some((set) => set.done))
    if (exercise) found = { session, exercise }
  }
  return found
}

/** Next load step by equipment; barbells take a pair of 1.25 kg plates. */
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

/** The jump to the next load: the exercise's own, when told, or its equipment's. */
export const loadStepOf = (exercise: Pick<Exercise, 'equipment' | 'loadStepKg'>): number =>
  exercise.loadStepKg && exercise.loadStepKg > 0 ? exercise.loadStepKg : LOAD_STEP[exercise.equipment]

/** The fewest reps the next load has to allow when the sets had no rep target. */
export const MIN_REPS_AT_NEXT_LOAD = 6

export interface LoadSuggestion {
  weightKg: number
  /** Every set's estimated 1RM allows enough reps at the next load, or every set had 3 or more reps in reserve. */
  reason: 'e1rm' | 'rir'
  /** The fewest reps at the new load whose estimated 1RM beats last time's best. */
  reps: number
}

/** How many reps an estimated 1RM allows at a load (Epley, backwards); not rounded. */
export const repsAtLoad = (e1rm: number, weightKg: number): number => (e1rm / weightKg - 1) * 30

/**
 * When to go up, by the estimated 1RM: the next load step once every working set's estimated 1RM
 * allows, there, at least the bottom of the rep target (the 8 of 8–12; 6 without a target). So a big jump
 * (15 to 20 kg) asks for many more reps than a small one (100 to 102.5 kg). The reps in reserve, when
 * told, weigh in: 3 or more left in every set is reason enough to go up, and a last set at 0–1 from
 * failure means the load is still enough. Comes with the reps to aim for at the new load: the fewest
 * that beat last time's best estimated 1RM. Undefined when it isn't time to go up yet.
 */
export function loadSuggestion(
  last: PerformedSet[],
  exercise: Equipment | Pick<Exercise, 'equipment' | 'loadStepKg'>,
): LoadSuggestion | undefined {
  const working = last.filter((set) => set.done && set.kind === 'normal')
  const step = typeof exercise === 'string' ? LOAD_STEP[exercise] : loadStepOf(exercise)
  if (working.length === 0 || step === 0) return undefined
  const heaviest = Math.max(...working.map((set) => set.weightKg ?? 0))
  if (heaviest <= 0) return undefined
  const finalRir = working.at(-1)?.rir
  if (finalRir !== undefined && finalRir <= 1) return undefined
  const weightKg = heaviest + step
  const estimates = working.map((set) => (set.weightKg && set.reps ? epley(set.weightKg, set.reps) : 0))
  const bottoms = working.flatMap((set) => (set.target?.reps ? [set.target.reps] : []))
  const floor = bottoms.length > 0 ? Math.min(...bottoms) : MIN_REPS_AT_NEXT_LOAD
  // A hair of slack: 30 × (e1RM ÷ load − 1) lands a whisker under a whole number of reps.
  const strong = estimates.every((e1rm) => repsAtLoad(e1rm, weightKg) >= floor - 1e-9)
  const easy = working.every((set) => set.rir !== undefined && set.rir >= 3)
  if (!strong && !easy) return undefined
  const reps = Math.max(1, Math.floor(repsAtLoad(Math.max(...estimates), weightKg) + 1e-9) + 1)
  return { weightKg, reason: strong ? 'e1rm' : 'rir', reps }
}

export const suggestNextWeight = (
  last: PerformedSet[],
  exercise: Equipment | Pick<Exercise, 'equipment' | 'loadStepKg'>,
): number | undefined => loadSuggestion(last, exercise)?.weightKg

/** The template after the one used last, wrapping around (A → B → C → A); archived ones are out. */
export function nextTemplate(templates: WorkoutTemplate[], sessions: WorkoutSession[]): WorkoutTemplate | undefined {
  const ordered = templates.filter((template) => !template.archived).sort((a, b) => a.order - b.order)
  let last: WorkoutSession | undefined
  for (const session of sessions) {
    if (!session.endedAt || !ordered.some((t) => t.id === session.templateId)) continue
    if (!last || session.startedAt > last.startedAt) last = session
  }
  if (!last) return ordered[0]
  const index = ordered.findIndex((template) => template.id === last.templateId)
  return ordered[(index + 1) % ordered.length]
}

/** Exercises whose best estimated 1RM in this session beats every earlier one (needs some history). */
export function personalRecords(session: WorkoutSession, sessions: WorkoutSession[]): Set<string> {
  const records = new Set<string>()
  for (const exercise of session.exercises) {
    const best = bestE1rm(workingSets(exercise))
    if (best === undefined) continue
    let previous = 0
    for (const other of sessions) {
      if (other.id === session.id || !other.endedAt || other.startedAt >= session.startedAt) continue
      for (const earlier of other.exercises) {
        if (earlier.exerciseId === exercise.exerciseId) previous = Math.max(previous, bestE1rm(workingSets(earlier)) ?? 0)
      }
    }
    if (previous > 0 && best > previous) records.add(exercise.exerciseId)
  }
  return records
}

/** How an exercise is going lately: better, about the same or worse than a few sessions ago. */
export type ProgressStatus = 'up' | 'flat' | 'down'

export interface ExerciseProgress {
  exerciseId: string
  status: ProgressStatus
  /** The change of the last sessions against the ones before, as a fraction (0.02 is 2% better). */
  change: number
  /** Whether the reps in reserve went into the comparison. */
  withRir: boolean
}

/** Sessions on each side of the comparison. */
export const PROGRESS_WINDOW = 3
/** Better by more than this is progress; worse by more than FALL_BELOW is a fall. In between, the noise of a rep or two. */
export const PROGRESS_ABOVE = 0.01
export const FALL_BELOW = -0.02
/** Reps in reserve count up to this: further from failure the estimate is too rough. */
const MAX_RIR = 4

/** A session's sets have reps in reserve when at least half of them do. */
const hasRir = (sets: PerformedSet[]): boolean => sets.filter((set) => set.rir !== undefined).length * 2 >= sets.length

/**
 * A session's level in an exercise: the average estimated 1RM of all its working sets, not only the
 * best one, so a rep more in any set counts. With `withRir`, each set counts the reps it still had in
 * reserve too (a set without them takes the session's average), so a heavier effort isn't mistaken
 * for progress. Sets well below the session's best (under 85%) are back-off or warm-up sets and are left out.
 */
export function sessionLevel(sets: PerformedSet[], withRir: boolean): number | undefined {
  const told = sets.filter((set) => set.rir !== undefined).map((set) => Math.min(set.rir!, MAX_RIR))
  const fill = told.length > 0 ? Math.round(told.reduce((a, b) => a + b, 0) / told.length) : 0
  const values: number[] = []
  for (const set of sets) {
    if (!set.weightKg || set.weightKg <= 0 || !set.reps) continue
    const reps = set.reps + (withRir ? Math.min(set.rir ?? fill, MAX_RIR) : 0)
    if (reps > 20) continue
    values.push(epley(set.weightKg, reps))
  }
  if (values.length === 0) return undefined
  const best = Math.max(...values)
  const kept = values.filter((value) => value >= best * 0.85)
  return kept.reduce((a, b) => a + b, 0) / kept.length
}

/**
 * How each exercise done lately (last 3 weeks, at least 4 sessions in the last 9) is going: the
 * average level of its last 3 sessions against the 3 before, all working sets counted, with the reps
 * in reserve when every one of those sessions has them. Never against an old record: an exercise
 * that climbs back after a lighter phase is progressing.
 */
export function exerciseProgress(sessions: WorkoutSession[], today: DayKey, recentDays = 21, lookbackDays = 63): ExerciseProgress[] {
  const from = shiftDay(today, -lookbackDays)
  const byExercise = new Map<string, PerformedSet[][]>()
  const finished = sessions.filter((s) => s.endedAt && s.date >= from && s.date <= today).sort((a, b) => a.startedAt - b.startedAt)
  const last = new Map<string, DayKey>()
  for (const session of finished) {
    for (const exercise of session.exercises) {
      const sets = workingSets(exercise).filter((set) => (set.weightKg ?? 0) > 0 && (set.reps ?? 0) > 0)
      if (sets.length === 0) continue
      byExercise.set(exercise.exerciseId, [...(byExercise.get(exercise.exerciseId) ?? []), sets])
      last.set(exercise.exerciseId, session.date)
    }
  }
  const cutoff = shiftDay(today, -recentDays)
  const result: ExerciseProgress[] = []
  for (const [exerciseId, history] of byExercise) {
    if (history.length < 4 || last.get(exerciseId)! < cutoff) continue
    const n = Math.min(PROGRESS_WINDOW, Math.floor(history.length / 2))
    const recent = history.slice(-n)
    const before = history.slice(-2 * n, -n)
    const withRir = [...recent, ...before].every(hasRir)
    const average = (group: PerformedSet[][]) => {
      const levels = group.map((sets) => sessionLevel(sets, withRir)).filter((v): v is number => v !== undefined)
      return levels.length > 0 ? levels.reduce((a, b) => a + b, 0) / levels.length : undefined
    }
    const now = average(recent)
    const then = average(before)
    if (now === undefined || then === undefined) continue
    const change = (now - then) / then
    const status: ProgressStatus = change > PROGRESS_ABOVE ? 'up' : change < FALL_BELOW ? 'down' : 'flat'
    result.push({ exerciseId, status, change, withRir })
  }
  return result.sort((a, b) => a.change - b.change)
}

/** Average effort (RPE) of the last sessions that have one, when at least 2 do. */
export function recentEffort(sessions: WorkoutSession[], count = 3): number | undefined {
  const rated = sessions
    .filter((s) => s.endedAt && s.effort !== undefined)
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, count)
  if (rated.length < 2) return undefined
  return rated.reduce((total, s) => total + s.effort!, 0) / rated.length
}

/** Finished sessions in the last two weeks where something hurt. */
export const sessionsWithDiscomfort = (sessions: WorkoutSession[], today: DayKey): number =>
  sessions.filter((s) => s.endedAt && s.date >= shiftDay(today, -14) && s.date <= today && (s.discomfort?.length ?? 0) > 0).length

/** Sessions that feel this hard, on average, are a sign of fatigue. */
export const HARD_EFFORT = 8.5

export interface Deload {
  /** Exercises falling, and stuck (falling or flat), out of those followed. */
  falling: number
  stuck: number
  followed: number
  /** What tipped it: exercises falling, or most of them not progressing. */
  why: 'falling' | 'stuck'
  /** The signs of fatigue that weighed in, in words. */
  fatigue: string[]
}

/**
 * Time for a lighter week? Lifts going down, not merely holding, is what overreaching looks like; in a
 * calorie deficit or a hard block holding steady is normal. So: a third or more of the exercises
 * falling; or a quarter falling (2 at least), or half not progressing, while there's a sign of fatigue
 * (sessions at RPE 8.5+ on average, or something hurting in 2 sessions in two weeks). Needs 4
 * exercises followed. Undefined when it isn't time.
 */
export function deloadAdvice(
  progress: ExerciseProgress[],
  effort: number | undefined,
  discomfortSessions = 0,
): Deload | undefined {
  const followed = progress.length
  if (followed < 4) return undefined
  const falling = progress.filter((p) => p.status === 'down').length
  const stuck = progress.filter((p) => p.status !== 'up').length
  const fatigue: string[] = []
  if (effort !== undefined && effort >= HARD_EFFORT) fatigue.push('treinos perto do limite')
  if (discomfortSessions >= 2) fatigue.push(`desconforto em ${discomfortSessions} treinos`)
  const tired = fatigue.length > 0
  if (falling * 3 >= followed || (tired && falling >= 2 && falling * 4 >= followed))
    return { falling, stuck, followed, why: 'falling', fatigue }
  if (tired && stuck * 2 >= followed) return { falling, stuck, followed, why: 'stuck', fatigue }
  return undefined
}

/** The reason for a lighter week, in a few words: "5 de 12 exercícios caindo e treinos perto do limite". */
export function deloadReason(deload: Deload): string {
  const lifts =
    deload.why === 'falling'
      ? `${deload.falling} de ${deload.followed} exercícios caindo`
      : `${deload.stuck} de ${deload.followed} exercícios sem evoluir`
  return deload.fatigue.length > 0 ? `${lifts}, com ${deload.fatigue.join(' e ')}` : lifts
}

/** Olympic bar and the usual plates of a Brazilian gym. */
export const DEFAULT_GYM = { barKg: 20, plates: [25, 20, 15, 10, 5, 2.5, 1.25] }
export const PLATE_OPTIONS = [25, 20, 15, 10, 5, 4, 3, 2.5, 2, 1.25, 1, 0.5]

export interface PlateLoad {
  /** Heaviest first, for one side of the bar. */
  perSide: number[]
  /** What the plates can't make up, per side (0 when exact). */
  missing: number
}

/**
 * The plates for each side of the bar: the closest load at or under the target, with as few
 * plates as possible. Exact over any plate set (4 kg and 3 kg make 6, where heaviest-first can't).
 */
export function platesPerSide(totalKg: number, barKg: number, plates: number[]): PlateLoad {
  const unit = 0.25
  const target = Math.max(0, Math.round((totalKg - barKg) / 2 / unit))
  const sizes = [...new Set(plates.map((p) => Math.round(p / unit)).filter((p) => p > 0))]
  // fewest[a]: the fewest plates making exactly a units; from[a]: the last plate used.
  const fewest = new Array<number>(target + 1).fill(Infinity)
  const from = new Array<number>(target + 1).fill(0)
  fewest[0] = 0
  for (let a = 1; a <= target; a++) {
    for (const size of sizes) {
      if (size <= a && fewest[a - size] + 1 < fewest[a]) {
        fewest[a] = fewest[a - size] + 1
        from[a] = size
      }
    }
  }
  let reach = target
  while (reach > 0 && fewest[reach] === Infinity) reach--
  const perSide: number[] = []
  for (let a = reach; a > 0; a -= from[a]) perSide.push(from[a] * unit)
  return { perSide: perSide.sort((x, y) => y - x), missing: (target - reach) * unit }
}
