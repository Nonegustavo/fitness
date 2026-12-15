import type { Exercise, WorkoutSession } from '../db/types'
import { formatReps, formatSet } from '../features/training/catalog'
import { formatClock } from '../lib/format'
import { previousSets, type SetValues } from '../features/training/setValues'
import { lastPerformance } from '../features/training/stats'
import { changeSet, lastCheckedSet, restSecAfter } from '../features/training/training'
import { loadStep, notificationState, setLabel, withValues, type NotificationSet } from '../features/training/workoutQueue'

/** The set the Treino widget is on. */
export interface CurrentSet extends NotificationSet {
  /** "1", or "A" for a warm-up. */
  short: string
  /** The reps the template asks for ("8–12"), and the same set last time ("60×10"). */
  target?: string
  previous?: string
  /** Checked already: picked to see it, change its values or reps in reserve, or reopen it. */
  done: boolean
  rir?: number
}

/**
 * The set picked with its button or in the list of exercises. One picked still to do is shown until it's
 * done, and then the widget goes on; one picked done (`stay`) is shown as it is, to see or change it.
 */
export interface Choice {
  key: string
  stay: boolean
}

/** What a tap on a set's button does: shows that set, without ever unchecking it. */
export const choiceOf = (mark: Pick<SetMark, 'key' | 'done'>): Choice => ({ key: mark.key, stay: mark.done })

/** One set of the exercise shown, done or still to do, to go to it. */
export interface SetMark {
  key: string
  /** "A" for a warm-up, the number of a working set: as on the workout's screen. */
  label: string
  done: boolean
  current: boolean
  /** What was done: "60×10". */
  text?: string
}

export interface ExerciseLine {
  key: string
  name: string
  done: number
  total: number
  current: boolean
  /** Its first set still to do. */
  next?: string
}

export interface WorkoutView {
  /** Null with nothing left to do. */
  set: CurrentSet | null
  /** The sets of the exercise it belongs to (of the one just done, when nothing is left). */
  sets: SetMark[]
  exerciseKey?: string
  exercises: ExerciseLine[]
  done: number
  total: number
}

/** "1", "2"… for the working sets, "A" for the warm-ups. */
function labelsOf(sets: { kind: string }[]): string[] {
  let normals = 0
  return sets.map((set) => (set.kind === 'warmup' ? 'A' : String(++normals)))
}

/**
 * The workout in progress as the panel shows it: on the set the notification would be on, or on the one
 * `chosen`, while that one is still to do or was picked done.
 */
export function workoutView(
  session: WorkoutSession,
  exercises: Map<string, Exercise>,
  history: WorkoutSession[],
  chosen?: Choice,
): WorkoutView {
  const queue = notificationState(session, exercises, history, null).sets
  const infoOf = (exerciseId: string) => exercises.get(exerciseId)
  const typeOf = (exerciseId: string) => infoOf(exerciseId)?.type ?? 'weight_reps'
  const nameOf = (exerciseId: string) => infoOf(exerciseId)?.name ?? 'Exercício'
  const picked = chosen && queue.find((set) => set.setKey === chosen.key)
  const kept = chosen?.stay && !picked ? doneSet(session, chosen.key, infoOf) : undefined
  const next = picked ?? kept ?? queue[0]

  const lastKey = lastCheckedSet(session, (id) => typeOf(id) === 'time')
  const lastExercise = lastKey === undefined ? undefined : session.exercises.find((e) => e.sets.some((set) => set.key === lastKey))

  const index = session.exercises.findIndex((exercise) => exercise.key === (next?.exerciseKey ?? lastExercise?.key))
  const exercise = session.exercises[index]
  const labels = exercise ? labelsOf(exercise.sets) : []

  let set: CurrentSet | null = null
  if (next && exercise) {
    const at = exercise.sets.findIndex((other) => other.key === next.setKey)
    const own = exercise.sets[at]
    const before = previousSets(exercise.sets, lastPerformance(history, exercise.exerciseId, session.startedAt)?.exercise)[at]
    const reps = next.type === 'time' ? '' : formatReps(own.target?.reps, own.target?.repsMax)
    // One picked out of order isn't in the queue's last place anymore: it rests like any other. One done
    // would, reopened, unless it'd be the only one left.
    const others = kept ? queue.length : queue.length - 1
    const restSec = next === queue[0] ? next.restSec : others > 0 ? restSecAfter(session.exercises, index, own.kind) : 0
    set = {
      ...next,
      short: labels[at],
      restSec,
      ...(reps && { target: reps }),
      ...(before && { previous: formatSet(before, next.type) }),
      done: own.done,
      ...(own.rir !== undefined && { rir: own.rir }),
    }
  }

  const all = session.exercises.flatMap((e) => e.sets)
  return {
    set,
    exerciseKey: exercise?.key,
    sets: (exercise?.sets ?? []).map((own, i) => ({
      key: own.key,
      label: labels[i],
      done: own.done,
      current: own.key === next?.setKey,
      ...(own.done && { text: formatSet(own, typeOf(exercise.exerciseId)) }),
    })),
    exercises: session.exercises.map((e) => ({
      key: e.key,
      name: nameOf(e.exerciseId),
      done: e.sets.filter((own) => own.done).length,
      total: e.sets.length,
      current: e.key === exercise?.key,
      next: e.sets.find((own) => !own.done)?.key,
    })),
    done: all.filter((own) => own.done).length,
    total: all.length,
  }
}

/** A set already checked, with what it was done with, as the queue would have it were it still to do. */
function doneSet(
  session: WorkoutSession,
  key: string,
  infoOf: (exerciseId: string) => Exercise | undefined,
): NotificationSet | undefined {
  const exercise = session.exercises.find((e) => e.sets.some((set) => set.key === key))
  const own = exercise?.sets.find((set) => set.key === key)
  if (!exercise || !own?.done) return undefined
  const info = infoOf(exercise.exerciseId)
  const type = info?.type ?? 'weight_reps'
  const same = exercise.sets.filter((set) => set.kind === own.kind)
  return {
    exerciseKey: exercise.key,
    setKey: own.key,
    exercise: info?.name ?? 'Exercício',
    label: setLabel(own.kind, same.indexOf(own), same.length),
    kind: own.kind,
    type,
    ...(type === 'weight_reps' && { weightKg: own.weightKg }),
    ...(type !== 'time' ? { reps: own.reps } : { durationSec: own.durationSec }),
    step: loadStep(info),
    restSec: 0,
  }
}

/**
 * The workout with a value changed from the panel on the set shown: through `withValues` on one still to do
 * (as the notification does), and on one done as well. Null when that changes nothing.
 */
export function withSetValues(
  session: WorkoutSession,
  target: { exerciseKey: string; setKey: string } & SetValues,
): WorkoutSession | null {
  const own = session.exercises.find((e) => e.key === target.exerciseKey)?.sets.find((set) => set.key === target.setKey)
  if (!own?.done) return withValues(session, target)
  const changes: SetValues = {}
  for (const key of ['weightKg', 'reps', 'durationSec'] as const) {
    if (key in target && target[key] !== own[key]) changes[key] = target[key]
  }
  if (Object.keys(changes).length === 0) return null
  return changeSet(session, target.exerciseKey, target.setKey, (current) => ({ ...current, ...changes }))
}

/** Under the set, with no rest running: how long the one after it will be. */
export const nextRestText = (restSec: number): string => (restSec > 0 ? `Próximo descanso: ${formatClock(restSec)}` : 'Sem descanso a seguir')
