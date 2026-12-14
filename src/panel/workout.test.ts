import { describe, expect, it } from 'vitest'
import type { Exercise, PerformedSet, SessionExercise, WorkoutSession } from '../db/types'
import { workoutView } from './workout'

const meta = { updatedAt: 0, deleted: 0 as const, dirty: 0 as const }

const set = (key: string, changes: Partial<PerformedSet> = {}): PerformedSet => ({ key, kind: 'normal', done: false, ...changes })

const exercise = (key: string, sets: PerformedSet[], changes: Partial<SessionExercise> = {}): SessionExercise => ({
  key,
  exerciseId: key,
  restSec: 90,
  sets,
  ...changes,
})

const workout = (exercises: SessionExercise[], changes: Partial<WorkoutSession> = {}): WorkoutSession => ({
  id: 'w',
  name: 'Treino A',
  date: '2026-11-05',
  startedAt: 10_000,
  exercises,
  ...meta,
  ...changes,
})

const info = (id: string, changes: Partial<Exercise> = {}): Exercise => ({
  id,
  name: id.toUpperCase(),
  muscle: 'chest',
  equipment: 'barbell',
  type: 'weight_reps',
  ...meta,
  ...changes,
})

const library = new Map([info('a'), info('b'), info('prancha', { type: 'time' })].map((one) => [one.id, one]))
const marks = (view: ReturnType<typeof workoutView>) =>
  view.sets.map((mark) => `${mark.label}${mark.done ? `=${mark.text}` : ''}${mark.current ? '*' : ''}`)

describe('workoutView', () => {
  const last = workout([exercise('a', [set('x', { done: true, weightKg: 60, reps: 10 }), set('y', { done: true, weightKg: 60, reps: 9 })])], {
    id: 'before',
    startedAt: 1_000,
    endedAt: 2_000,
  })

  it('is on the first set to do, with the target, last time and the exercise’s sets', () => {
    const session = workout([
      exercise('a', [
        set('w', { kind: 'warmup', done: true, weightKg: 20, reps: 12, completedAt: 1 }),
        set('1', { done: true, weightKg: 62.5, reps: 10, completedAt: 2 }),
        set('2', { target: { reps: 8, repsMax: 12 } }),
      ]),
      exercise('b', [set('3')]),
    ])
    const view = workoutView(session, library, [session, last])
    expect(view.set).toMatchObject({ setKey: '2', exercise: 'A', short: '2', label: 'Série 2 de 2', target: '8–12', previous: '60×9', weightKg: 60, reps: 9, restSec: 90 })
    expect(marks(view)).toEqual(['A=20×12', '1=62,5×10', '2*'])
    expect(view).toMatchObject({ done: 2, total: 4, exerciseKey: 'a' })
    expect(view.exercises).toEqual([
      { key: 'a', name: 'A', done: 2, total: 3, current: true, next: '2' },
      { key: 'b', name: 'B', done: 0, total: 1, current: false, next: '3' },
    ])
    expect(view.last).toEqual({ exerciseKey: 'a', setKey: '1', exercise: 'A', label: '1', text: '62,5×10', rir: undefined })
  })

  it('goes to the set picked, resting after it as any other, until it is done', () => {
    const b = set('3')
    const session = workout([exercise('a', [set('1'), set('2')]), exercise('b', [b])])
    expect(workoutView(session, library, [session]).set?.setKey).toBe('1')
    const picked = workoutView(session, library, [session], '3')
    expect(picked.set).toMatchObject({ setKey: '3', exercise: 'B', restSec: 90 })
    expect(picked.exercises.find((line) => line.current)?.key).toBe('b')
    // Checked: the queue goes on from that exercise, and back to the one left behind.
    const after = workout([exercise('a', [set('1'), set('2')]), exercise('b', [{ ...b, done: true, reps: 10, completedAt: 5 }])])
    expect(workoutView(after, library, [after], '3').set?.setKey).toBe('1')
  })

  it('asks for no rest after the very last set', () => {
    const session = workout([exercise('a', [set('1', { done: true, reps: 10, completedAt: 1 }), set('2')])])
    expect(workoutView(session, library, [session], '2').set?.restSec).toBe(0)
  })

  it('keeps the exercise just done in sight when nothing is left, to undo a set', () => {
    const session = workout([
      exercise('b', [set('1', { done: true, reps: 8, completedAt: 1 })]),
      exercise('a', [set('2', { done: true, weightKg: 50, reps: 8, completedAt: 2, rir: 2 })]),
    ])
    const view = workoutView(session, library, [session])
    expect(view.set).toBeNull()
    expect(view.exerciseKey).toBe('a')
    expect(marks(view)).toEqual(['1=50×8'])
    expect(view.last?.rir).toBe(2)
  })

  it('handles a timed exercise and a workout without exercises', () => {
    const timed = workout([exercise('prancha', [set('1', { target: { durationSec: 45 } })])])
    expect(workoutView(timed, library, [timed]).set).toMatchObject({ type: 'time', durationSec: 45 })
    expect(workoutView(timed, library, [timed]).last).toBeUndefined()
    const empty = workout([])
    expect(workoutView(empty, library, [empty])).toMatchObject({ set: null, sets: [], exercises: [], total: 0 })
  })
})
