import type { Exercise, WorkoutSession } from '../db/types'
import { formatReps, formatSet } from '../features/training/catalog'
import { previousSets } from '../features/training/setValues'
import { lastPerformance } from '../features/training/stats'
import { lastCheckedSet, restSecAfter } from '../features/training/training'
import { notificationState, type NotificationSet } from '../features/training/workoutQueue'

/** The set the Treino widget is on. */
export interface CurrentSet extends NotificationSet {
  /** "1", or "A" for a warm-up. */
  short: string
  /** The reps the template asks for ("8–12"), and the same set last time ("60×10"). */
  target?: string
  previous?: string
}

/** One set of the exercise shown: done (to undo) or still to do (to go to it). */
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
  /** The working set checked last, to say how many reps were left in it. */
  last?: { exerciseKey: string; setKey: string; exercise: string; label: string; text: string; rir?: number }
}

/** "1", "2"… for the working sets, "A" for the warm-ups. */
function labelsOf(sets: { kind: string }[]): string[] {
  let normals = 0
  return sets.map((set) => (set.kind === 'warmup' ? 'A' : String(++normals)))
}

/**
 * The workout in progress as the panel shows it: on the set the notification would be on, or on the one
 * `chosen` (its key), while that one is still to do.
 */
export function workoutView(
  session: WorkoutSession,
  exercises: Map<string, Exercise>,
  history: WorkoutSession[],
  chosen?: string,
): WorkoutView {
  const queue = notificationState(session, exercises, history, null).sets
  const picked = queue.find((set) => set.setKey === chosen)
  const next = picked ?? queue[0]
  const infoOf = (exerciseId: string) => exercises.get(exerciseId)
  const typeOf = (exerciseId: string) => infoOf(exerciseId)?.type ?? 'weight_reps'
  const nameOf = (exerciseId: string) => infoOf(exerciseId)?.name ?? 'Exercício'

  const lastKey = lastCheckedSet(session, (id) => typeOf(id) === 'time')
  const lastExercise = lastKey === undefined ? undefined : session.exercises.find((e) => e.sets.some((set) => set.key === lastKey))
  const lastIndex = lastExercise ? lastExercise.sets.findIndex((set) => set.key === lastKey) : -1

  const index = session.exercises.findIndex((exercise) => exercise.key === (next?.exerciseKey ?? lastExercise?.key))
  const exercise = session.exercises[index]
  const labels = exercise ? labelsOf(exercise.sets) : []

  let set: CurrentSet | null = null
  if (next && exercise) {
    const at = exercise.sets.findIndex((other) => other.key === next.setKey)
    const own = exercise.sets[at]
    const before = previousSets(exercise.sets, lastPerformance(history, exercise.exerciseId, session.startedAt)?.exercise)[at]
    const reps = next.type === 'time' ? '' : formatReps(own.target?.reps, own.target?.repsMax)
    set = {
      ...next,
      short: labels[at],
      // One picked out of order isn't in the queue's last place anymore: it rests like any other.
      restSec: picked && queue.length > 1 ? restSecAfter(session.exercises, index, own.kind) : next.restSec,
      ...(reps && { target: reps }),
      ...(before && { previous: formatSet(before, next.type) }),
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
    ...(lastExercise && {
      last: {
        exerciseKey: lastExercise.key,
        setKey: lastKey!,
        exercise: nameOf(lastExercise.exerciseId),
        label: labelsOf(lastExercise.sets)[lastIndex],
        text: formatSet(lastExercise.sets[lastIndex], typeOf(lastExercise.exerciseId)),
        rir: lastExercise.sets[lastIndex].rir,
      },
    }),
  }
}
