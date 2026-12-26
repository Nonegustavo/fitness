import { describe, expect, it } from 'vitest'
import type { Exercise, PerformedSet, WorkoutSession, WorkoutTemplate } from '../../db/types'
import {
  compareSet,
  deloadAdvice,
  exerciseProgress,
  epley,
  lastPerformance,
  loadStepOf,
  loadSuggestion,
  nextTemplate,
  personalRecords,
  setE1rm,
  setsByMuscle,
  suggestNextWeight,
  summarize,
} from './stats'

const meta = { updatedAt: 0, deleted: 0 as const, dirty: 0 as const }

const set = (weightKg: number, reps: number, changes: Partial<PerformedSet> = {}): PerformedSet => ({
  key: `${weightKg}x${reps}`,
  kind: 'normal',
  weightKg,
  reps,
  done: true,
  ...changes,
})

const session = (
  id: string,
  startedAt: number,
  exercises: Record<string, PerformedSet[]>,
  changes: Partial<WorkoutSession> = {},
): WorkoutSession => ({
  id,
  name: id,
  date: '2026-11-02',
  startedAt,
  endedAt: startedAt + 3_600_000,
  exercises: Object.entries(exercises).map(([exerciseId, sets]) => ({ key: exerciseId, exerciseId, restSec: 90, sets })),
  ...meta,
  ...changes,
})

describe('epley', () => {
  it('estimates the one-rep max', () => {
    expect(epley(100, 1)).toBe(100)
    expect(epley(100, 10)).toBeCloseTo(133.33)
  })
})

describe('compareSet', () => {
  it('compares the estimated 1RM of sets with a load', () => {
    expect(setE1rm({ weightKg: 62.5, reps: 10 })).toBeCloseTo(83.33)
    expect(compareSet({ weightKg: 62.5, reps: 10 }, { weightKg: 60, reps: 10 }, 'weight_reps')).toEqual({
      metric: 'e1rm',
      value: epley(62.5, 10),
      trend: 'up',
    })
    // Fewer reps with more load can still be less.
    expect(compareSet({ weightKg: 62.5, reps: 6 }, { weightKg: 60, reps: 10 }, 'weight_reps')?.trend).toBe('down')
  })

  it('calls equal what shows equal, to a tenth of a kilo', () => {
    expect(compareSet({ weightKg: 60, reps: 10 }, { weightKg: 60, reps: 10 }, 'weight_reps')?.trend).toBe('same')
    // 68,6 × 5 ≈ 80,03 against 60 × 10 = 80: both read "1RM 80".
    expect(compareSet({ weightKg: 68.6, reps: 5 }, { weightKg: 60, reps: 10 }, 'weight_reps')?.trend).toBe('same')
    expect(compareSet({ weightKg: 68.7, reps: 5 }, { weightKg: 60, reps: 10 }, 'weight_reps')?.trend).toBe('up')
  })

  it('shows the 1RM without a trend when last time had nothing comparable', () => {
    expect(compareSet({ weightKg: 60, reps: 10 }, undefined, 'weight_reps')).toEqual({ metric: 'e1rm', value: 80 })
    expect(compareSet({ weightKg: 60, reps: 10 }, { reps: 12 }, 'weight_reps')?.trend).toBeUndefined()
  })

  it('compares reps at body weight', () => {
    expect(compareSet({ reps: 12 }, { reps: 10 }, 'reps')).toEqual({ metric: 'reps', delta: 2, trend: 'up' })
    expect(compareSet({ weightKg: 0, reps: 9 }, { reps: 10 }, 'weight_reps')).toEqual({ metric: 'reps', delta: -1, trend: 'down' })
    expect(compareSet({ reps: 10 }, { reps: 10 }, 'reps')?.trend).toBe('same')
    // A load last time and none now (or no last time): nothing to say.
    expect(compareSet({ reps: 12 }, { weightKg: 10, reps: 8 }, 'weight_reps')).toBeUndefined()
    expect(compareSet({ reps: 12 }, undefined, 'reps')).toBeUndefined()
  })

  it('compares the duration of timed sets', () => {
    expect(compareSet({ durationSec: 70 }, { durationSec: 60 }, 'time')).toEqual({ metric: 'time', delta: 10, trend: 'up' })
    expect(compareSet({ durationSec: 50 }, { durationSec: 60 }, 'time')?.trend).toBe('down')
    expect(compareSet({ durationSec: 50 }, undefined, 'time')).toBeUndefined()
  })

  it('says nothing until there are reps (or a time)', () => {
    expect(compareSet({ weightKg: 60 }, { weightKg: 60, reps: 10 }, 'weight_reps')).toBeUndefined()
    expect(compareSet({}, { reps: 10 }, 'reps')).toBeUndefined()
    expect(compareSet({}, { durationSec: 30 }, 'time')).toBeUndefined()
  })
})

describe('summarize', () => {
  it('counts only done working sets', () => {
    const s = session('s', 0, {
      bench: [set(40, 12, { kind: 'warmup' }), set(60, 10), set(60, 8, { done: false })],
    })
    expect(summarize(s)).toEqual({ sets: 1, volumeKg: 600, durationMs: 3_600_000 })
  })
})

describe('setsByMuscle', () => {
  it('adds working sets per primary muscle within the period', () => {
    const exercises = new Map<string, Exercise>([
      ['bench', { id: 'bench', name: 'Supino', muscle: 'chest', equipment: 'barbell', type: 'weight_reps', ...meta }],
    ])
    const sessions = [
      session('in', 0, { bench: [set(60, 10), set(60, 10)] }),
      session('out', 0, { bench: [set(60, 10)] }, { date: '2026-10-20' }),
      session('active', 0, { bench: [set(60, 10)] }, { endedAt: undefined }),
    ]
    expect(setsByMuscle(sessions, exercises, '2026-11-02', '2026-11-08')).toEqual(new Map([['chest', 2]]))
  })
})

describe('lastPerformance', () => {
  it('finds the latest finished session before a moment that has the exercise', () => {
    const sessions = [
      session('old', 1_000, { bench: [set(55, 10)] }),
      session('recent', 2_000, { bench: [set(60, 10)] }),
      session('other', 3_000, { squat: [set(100, 5)] }),
      session('later', 9_000, { bench: [set(65, 10)] }),
    ]
    expect(lastPerformance(sessions, 'bench', 5_000)?.session.id).toBe('recent')
  })
})

describe('suggestNextWeight', () => {
  const target = { reps: 8, repsMax: 12 }

  it('goes up one step once every set is strong enough for the bottom of the rep target at the next load', () => {
    // 60 × 10 is an estimated 80 kg, which allows 8.4 reps at 62.5 kg; 60 × 9 allows 7.4.
    expect(suggestNextWeight([set(60, 10, { target }), set(60, 10, { target })], 'barbell')).toBe(62.5)
    expect(suggestNextWeight([set(60, 10, { target }), set(60, 9, { target })], 'barbell')).toBeUndefined()
    // A target of one number is its own bottom.
    expect(suggestNextWeight([set(60, 10, { target: { reps: 10 } })], 'barbell')).toBeUndefined()
    expect(suggestNextWeight([set(60, 12, { target: { reps: 10 } })], 'barbell')).toBe(62.5)
    // A low one lets a heavy set go up: 100 × 5 allows 4.1 reps at 102.5 kg.
    expect(suggestNextWeight([set(100, 5, { target: { reps: 3, repsMax: 5 } })], 'barbell')).toBe(102.5)
  })

  it('takes 6 reps without a rep target', () => {
    // 60 × 8 allows 6.5 reps at 62.5 kg; 60 × 7 allows 5.5.
    expect(suggestNextWeight([set(60, 8)], 'barbell')).toBe(62.5)
    expect(suggestNextWeight([set(60, 7)], 'barbell')).toBeUndefined()
  })

  it('asks for more reps when the jump is big for the load', () => {
    // 15 to 20 kg, 8–12: 21 reps at 15 kg are an estimated 25.5 kg, 8.3 reps at 20 kg.
    expect(suggestNextWeight([set(15, 12, { target })], 'machine')).toBeUndefined()
    expect(suggestNextWeight([set(15, 20, { target })], 'machine')).toBeUndefined()
    expect(suggestNextWeight([set(15, 21, { target })], 'machine')).toBe(20)
    // 100 to 105 kg takes 10.
    expect(suggestNextWeight([set(100, 9, { target })], 'machine')).toBeUndefined()
    expect(suggestNextWeight([set(100, 10, { target })], 'machine')).toBe(105)
  })

  it("takes the exercise's own load step, when told", () => {
    const sets = [set(30, 12, { target })]
    expect(suggestNextWeight(sets, { equipment: 'dumbbell' })).toBe(32)
    // 30 to 35 kg: 12 reps are an estimated 42 kg, 6 reps there; 15 are 45 kg, 8.6.
    expect(suggestNextWeight(sets, { equipment: 'dumbbell', loadStepKg: 5 })).toBeUndefined()
    expect(suggestNextWeight([set(30, 15, { target })], { equipment: 'dumbbell', loadStepKg: 5 })).toBe(35)
    expect(suggestNextWeight([set(30, 12, { target })], { equipment: 'machine', loadStepKg: 1 })).toBe(31)
    expect(loadStepOf({ equipment: 'machine' })).toBe(5)
    expect(loadStepOf({ equipment: 'machine', loadStepKg: 2.5 })).toBe(2.5)
    expect(loadStepOf({ equipment: 'machine', loadStepKg: 0 })).toBe(5)
  })

  it('tells the fewest reps at the new load that beat the best estimated 1RM', () => {
    // 60 × 12 is an estimated 84 kg; at 62.5 kg, 10 reps are 83.3 and 11 are 85.4.
    expect(loadSuggestion([set(60, 12, { target }), set(60, 10, { target })], 'barbell')).toEqual({ weightKg: 62.5, reason: 'e1rm', reps: 11 })
    // 15 × 18 is 24 kg, exactly 6 reps at 20 kg: beating it takes 7.
    expect(loadSuggestion([set(15, 18)], 'machine')).toEqual({ weightKg: 20, reason: 'e1rm', reps: 7 })
    expect(loadSuggestion([set(15, 20)], 'machine')).toEqual({ weightKg: 20, reason: 'e1rm', reps: 8 })
  })

  it('goes up when every set had 3 or more reps in reserve, even when not strong enough yet', () => {
    const easy = [set(15, 12, { target, rir: 3 }), set(15, 12, { target, rir: 4 })]
    expect(loadSuggestion(easy, 'machine')).toEqual({ weightKg: 20, reason: 'rir', reps: 2 })
    // One set with less in reserve, or one not told, isn't enough.
    expect(suggestNextWeight([set(15, 12, { target, rir: 3 }), set(15, 12, { target, rir: 2 })], 'machine')).toBeUndefined()
    expect(suggestNextWeight([set(15, 12, { target, rir: 3 }), set(15, 12, { target })], 'machine')).toBeUndefined()
  })

  it('stays when the last set was 0 or 1 rep from failure, even when strong enough', () => {
    expect(suggestNextWeight([set(60, 12, { target, rir: 2 }), set(60, 12, { target, rir: 1 })], 'barbell')).toBeUndefined()
    expect(suggestNextWeight([set(60, 12, { target }), set(60, 12, { target, rir: 0 })], 'barbell')).toBeUndefined()
    // Only the last set counts for this: an earlier hard set doesn't hold the load back.
    expect(loadSuggestion([set(60, 12, { target, rir: 0 }), set(60, 12, { target, rir: 2 })], 'barbell')).toEqual({
      weightKg: 62.5,
      reason: 'e1rm',
      reps: 11,
    })
  })

  it('has nothing to say without a load, without reps or without a step', () => {
    expect(suggestNextWeight([set(0, 12)], 'barbell')).toBeUndefined()
    expect(suggestNextWeight([set(60, 12)], 'bodyweight')).toBeUndefined()
    expect(suggestNextWeight([], 'barbell')).toBeUndefined()
  })
})

describe('nextTemplate', () => {
  const template = (id: string, order: number): WorkoutTemplate => ({ id, name: id, exercises: [], order, ...meta })
  const templates = [template('B', 1), template('A', 0), template('C', 2)]

  it('starts with the first template', () => {
    expect(nextTemplate(templates, [])?.id).toBe('A')
  })

  it('follows the last template used and wraps around', () => {
    expect(nextTemplate(templates, [session('s', 1, {}, { templateId: 'A' })])?.id).toBe('B')
    expect(nextTemplate(templates, [session('s', 1, {}, { templateId: 'C' })])?.id).toBe('A')
  })

  it('leaves archived templates out of the rotation', () => {
    const withOld = [...templates, { ...template('Old', 3), archived: 1 as const }]
    expect(nextTemplate(withOld, [session('s', 1, {}, { templateId: 'C' })])?.id).toBe('A')
    // A workout from an archived template doesn't move the rotation.
    const sessions = [session('s1', 1, {}, { templateId: 'A' }), session('s2', 2, {}, { templateId: 'Old' })]
    expect(nextTemplate(withOld, sessions)?.id).toBe('B')
  })
})

describe('personalRecords', () => {
  it('flags exercises whose estimated 1RM beats every earlier session', () => {
    const earlier = session('earlier', 1_000, { bench: [set(60, 10)], squat: [set(100, 5)] })
    const today = session('today', 2_000, { bench: [set(62.5, 10)], squat: [set(100, 4)], row: [set(50, 10)] })
    expect(personalRecords(today, [earlier, today])).toEqual(new Set(['bench']))
  })
})

describe('exerciseProgress', () => {
  // One session a week of one exercise, given as [weight, reps, rir?] per set.
  const week = (n: number, sets: [number, number, number?][], exerciseId = 'peck') =>
    session(`w${n}`, n * 7 * 86_400_000, { [exerciseId]: sets.map(([w, r, rir]) => set(w, r, rir === undefined ? {} : { rir })) }, {
      date: `2026-${String(10 + Math.floor((n * 7) / 31)).padStart(2, '0')}-${String(((n * 7) % 31) + 1).padStart(2, '0')}`,
    })
  const run = (sets: [number, number, number?][][]) => {
    const sessions = sets.map((s, i) => week(i, s))
    return exerciseProgress(sessions, sessions.at(-1)!.date)
  }

  it('counts reps gained in any set, not only the heaviest', () => {
    const before: [number, number][] = [[35, 8], [35, 8], [35, 9]]
    const after: [number, number][] = [[35, 9], [35, 9], [35, 9]]
    const [item] = run([before, before, before, after, after, after])
    expect(item.status).toBe('up')
  })

  it('compares with the last weeks, not with an old record', () => {
    const old: [number, number][] = [[55, 10], [55, 10], [55, 10]]
    const items = run([old, old, [[50, 10]], [[50, 10]], [[50, 10]], [[50, 11]], [[50, 12]], [[50, 12]]])
    expect(items[0].status).toBe('up')
  })

  it('takes a harder effort for the same reps as no progress', () => {
    const easy: [number, number, number][] = [[50, 10, 2], [50, 10, 2], [50, 10, 2]]
    const hard: [number, number, number][] = [[50, 11, 1], [50, 11, 1], [50, 11, 1]]
    const [item] = run([easy, easy, easy, hard, hard, hard])
    expect(item.withRir).toBe(true)
    expect(item.status).toBe('flat')
  })

  it('flags a fall beyond the noise', () => {
    const good: [number, number][] = [[60, 10], [60, 10], [60, 10]]
    const worse: [number, number][] = [[60, 8], [60, 8], [60, 8]]
    expect(run([good, good, good, worse, worse, worse])[0].status).toBe('down')
  })

  it('leaves out back-off sets well below the best', () => {
    const top: [number, number][] = [[65, 10], [65, 10], [65, 10]]
    const withLight: [number, number][] = [[50, 8], [65, 10], [65, 10], [65, 10]]
    expect(run([top, top, top, withLight, withLight, withLight])[0].status).toBe('flat')
  })
})

describe('deloadAdvice', () => {
  const items = (statuses: ('up' | 'flat' | 'down')[]) =>
    statuses.map((status, i) => ({ exerciseId: `e${i}`, status, change: 0, withRir: false }))

  it('stays quiet while most lifts progress, even with a few stuck', () => {
    expect(deloadAdvice(items(['up', 'up', 'up', 'up', 'up', 'flat', 'flat', 'down']), 7)).toBeUndefined()
  })

  it('asks for a lighter week when a third of the lifts fall', () => {
    expect(deloadAdvice(items(['up', 'up', 'down', 'down', 'flat', 'down']), 6)?.why).toBe('falling')
  })

  it('takes half the lifts stuck as a reason only with signs of fatigue', () => {
    const half = items(['up', 'up', 'flat', 'flat'])
    expect(deloadAdvice(half, 7)).toBeUndefined()
    expect(deloadAdvice(half, 9)?.why).toBe('stuck')
    expect(deloadAdvice(half, 7, 2)?.fatigue).toEqual(['desconforto em 2 treinos'])
  })

  it('needs a few exercises to judge', () => {
    expect(deloadAdvice(items(['down', 'down', 'down']), 10)).toBeUndefined()
  })
})

describe('platesPerSide', () => {
  it('loads each side with the fewest plates', async () => {
    const { platesPerSide, DEFAULT_GYM } = await import('./stats')
    expect(platesPerSide(100, 20, DEFAULT_GYM.plates)).toEqual({ perSide: [25, 15], missing: 0 })
    expect(platesPerSide(62.5, 20, DEFAULT_GYM.plates)).toEqual({ perSide: [20, 1.25], missing: 0 })
  })

  it('finds combinations heaviest-first misses, and says what is missing', async () => {
    const { platesPerSide } = await import('./stats')
    expect(platesPerSide(32, 20, [4, 3])).toEqual({ perSide: [3, 3], missing: 0 })
    expect(platesPerSide(21, 20, [1.25])).toEqual({ perSide: [], missing: 0.5 })
    expect(platesPerSide(15, 20, [5])).toEqual({ perSide: [], missing: 0 })
  })
})

describe('workout helpers', () => {
  const meta = { updatedAt: 0, deleted: 0 as const, dirty: 0 as const }
  const set = (key: string, done: boolean, weightKg?: number) => ({ key, kind: 'normal' as const, done, weightKg, reps: 8, target: { reps: 8, weightKg } })
  const session = {
    ...meta,
    id: 's',
    name: 'A',
    date: '2026-11-04',
    startedAt: 0,
    exercises: [
      { key: 'a', exerciseId: 'supino', restSec: 90, sets: [set('1', true, 60), set('2', false, 60)], supersetWithNext: true },
      { key: 'b', exerciseId: 'remada', restSec: 90, sets: [set('3', false, 50)] },
    ],
  }

  it('rests only after the last exercise of a bi-set', async () => {
    const { restsAfter } = await import('./training')
    expect(restsAfter(session.exercises, 0)).toBe(false)
    expect(restsAfter(session.exercises, 1)).toBe(true)
  })

  it('swaps an exercise, keeping the sets already done with the original', async () => {
    const { swapExercise } = await import('./training')
    const swapped = swapExercise(session, 'a', 'supino-halteres')
    expect(swapped.exercises.map((e) => [e.exerciseId, e.sets.length])).toEqual([
      ['supino', 1],
      ['supino-halteres', 1],
      ['remada', 1],
    ])
    expect(swapped.exercises[1].sets[0].weightKg).toBeUndefined()
    expect(swapped.exercises[0].supersetWithNext).toBe(false)
    expect(swapped.exercises[1].supersetWithNext).toBe(true)
    const fresh = swapExercise(session, 'b', 'remada-baixa')
    expect(fresh.exercises.map((e) => e.exerciseId)).toEqual(['supino', 'remada-baixa'])
    expect(fresh.exercises[1].key).toBe('b')
  })
})
