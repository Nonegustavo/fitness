import { describe, expect, it } from 'vitest'
import type { PerformedSet, WorkoutSession, WorkoutTemplate } from '../../../src/db/types.ts'
import { checkedValues as appCheckedValues, previousSets as appPreviousSets } from '../../../src/features/training/setValues.ts'
import { LOAD_STEP as APP_LOAD_STEP, loadSuggestion, nextTemplate as appNextTemplate } from '../../../src/features/training/stats.ts'
import { DEFAULT_WARMUP_REST_SEC as APP_WARMUP_REST } from '../../../src/features/training/training.ts'
import { DEFAULT_EXERCISES as APP_DEFAULT_EXERCISES } from '../../../src/db/defaultExercises.ts'
import { DEFAULT_EXERCISES } from './defaults.ts'
import {
  checkedValues,
  DEFAULT_WARMUP_REST_SEC,
  handle,
  LOAD_STEP,
  nextTemplate,
  previousSets,
  sessionFromWatch,
  suggestNext,
  type Backend,
  type Session,
  type WatchWorkout,
} from './relogio.ts'

const KEY = 'chave-de-teste'
// SHA-256 of KEY.
const KEY_HASH = 'f957e85f6eccfd653d8e8d7e20513a49ae07a34423d8d991b12b03d27a479318'
// 15:00 in Brasília on 22 December.
const NOW = new Date('2026-12-22T18:00:00Z')

async function hash(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

const set = (kind: 'warmup' | 'normal', values: Partial<PerformedSet>): PerformedSet => ({ key: 'k', kind, done: true, ...values })

const TEMPLATES = [
  {
    id: 'push',
    name: 'Push Day',
    order: 2,
    exercises: [
      {
        key: 'push-0',
        exerciseId: 'supino',
        restSec: 90,
        sets: [
          { kind: 'warmup', reps: 10, weightKg: 16 },
          { kind: 'normal', reps: 10, weightKg: 28 },
          { kind: 'normal', reps: 12, weightKg: 28 },
        ],
      },
      { key: 'push-1', exerciseId: 'prancha', restSec: 60, warmupRestSec: 30, sets: [{ kind: 'normal', durationSec: 60 }] },
    ],
  },
  { id: 'pull', name: 'Pull Day', order: 1, exercises: [] },
  { id: 'old', name: 'Antiga', order: 0, archived: 1, exercises: [] },
]

const LAST: Session = {
  id: 's1',
  templateId: 'push',
  name: 'Push Day',
  date: '2026-12-18',
  startedAt: Date.parse('2026-12-18T15:45:00Z'),
  endedAt: Date.parse('2026-12-18T16:55:00Z'),
  exercises: [
    {
      key: 'push-0',
      exerciseId: 'supino',
      restSec: 90,
      sets: [
        set('warmup', { reps: 10, weightKg: 16 }),
        set('normal', { reps: 10, weightKg: 30, rir: 2, target: { reps: 6, repsMax: 10, weightKg: 28 } }),
        set('normal', { reps: 12, weightKg: 30, rir: 2, target: { reps: 6, repsMax: 12, weightKg: 28 } }),
      ],
    },
    { key: 'push-1', exerciseId: 'prancha', restSec: 60, sets: [set('normal', { durationSec: 75 })] },
  ],
}

const EXERCISES = [
  { id: 'supino', name: 'Supino inclinado com halteres', equipment: 'dumbbell', type: 'weight_reps' },
  { id: 'prancha', name: 'Prancha', equipment: 'bodyweight', type: 'time' },
]

function fakeBackend(records: Record<string, object[]>) {
  const saved: { collection: string; id: string; data: Record<string, unknown>; updatedAt: number }[] = []
  const backend: Backend = {
    list: async (collection) => (records[collection] ?? []) as Record<string, unknown>[],
    put: async (collection, id, data, updatedAt) => {
      saved.push({ collection, id, data, updatedAt })
    },
  }
  return { backend, saved }
}

const call = (body: unknown, backend: Backend, key = KEY) =>
  handle(
    new Request('https://ref.supabase.co/functions/v1/relogio', {
      method: 'POST',
      headers: { 'X-Chave': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { keyHash: KEY_HASH, now: () => NOW },
    backend,
  )

describe('copies of the app rules', () => {
  it('keeps the same constants', () => {
    expect(LOAD_STEP).toEqual(APP_LOAD_STEP)
    expect(DEFAULT_WARMUP_REST_SEC).toBe(APP_WARMUP_REST)
  })

  it('pairs and fills the sets like the app', () => {
    const planned = [{ kind: 'warmup' as const }, { kind: 'normal' as const }, { kind: 'normal' as const }, { kind: 'normal' as const }]
    const last = LAST.exercises[0]
    const mine = previousSets(planned, last)
    const theirs = appPreviousSets(
      planned.map((p) => ({ key: 'x', kind: p.kind, done: false })),
      last as unknown as WorkoutSession['exercises'][number],
    )
    expect(mine).toEqual(theirs)
    for (const type of ['weight_reps', 'reps', 'time'] as const) {
      for (const previous of [...mine, { key: 'p', kind: 'normal' as const, done: true, durationSec: 80 }]) {
        const target = { reps: 9, weightKg: 20, durationSec: 60 }
        expect(checkedValues(target, previous, type)).toEqual(appCheckedValues({ target }, previous, type))
      }
    }
  })

  it('suggests the same next load', () => {
    const cases: PerformedSet[][] = [
      LAST.exercises[0].sets,
      [set('normal', { reps: 10, weightKg: 30, target: { reps: 10 } }), set('normal', { reps: 12, weightKg: 30, target: { reps: 12 } })],
      [set('normal', { reps: 8, weightKg: 30, rir: 3, target: { reps: 10 } }), set('normal', { reps: 8, weightKg: 30, rir: 4, target: { reps: 10 } })],
      [set('normal', { reps: 12, weightKg: 30, rir: 1, target: { reps: 10 } })],
      [set('normal', { reps: 18, weightKg: 15, target: { reps: 8, repsMax: 12 } }), set('normal', { reps: 17, weightKg: 15 })],
      [set('normal', { reps: 5, weightKg: 100, target: { reps: 3, repsMax: 5 } })],
      [set('normal', { reps: 20, weightKg: 15 })],
      [],
    ]
    for (const sets of cases) {
      for (const equipment of ['barbell', 'dumbbell', 'machine', 'bodyweight'] as const) {
        for (const loadStepKg of [undefined, 1, 5]) {
          const theirs = loadSuggestion(sets, { equipment, loadStepKg })
          expect(suggestNext(sets, { equipment, loadStepKg })).toEqual(theirs && { weightKg: theirs.weightKg, reps: theirs.reps })
        }
      }
    }
  })

  it('takes the same next template', () => {
    const templates = TEMPLATES as unknown as WorkoutTemplate[]
    expect(nextTemplate(TEMPLATES as never, [LAST])?.id).toBe(appNextTemplate(templates, [LAST as unknown as WorkoutSession])?.id)
    expect(nextTemplate(TEMPLATES as never, [])?.id).toBe(appNextTemplate(templates, [])?.id)
  })
  it('knows the exercises the app starts with', () => {
    expect(DEFAULT_EXERCISES).toEqual(APP_DEFAULT_EXERCISES.map(({ id, name, equipment, type }) => ({ id, name, equipment, type })))
  })
})

describe('handle', () => {
  it('names an exercise the server has no record of, and lets a synced one win', async () => {
    const template = {
      id: 't',
      name: 'Ficha',
      order: 0,
      exercises: [
        { key: 'a', exerciseId: 'ex-prancha', restSec: 60, sets: [{ kind: 'normal', durationSec: 60 }] },
        { key: 'b', exerciseId: 'ex-peck-deck', restSec: 90, sets: [{ kind: 'normal', reps: 12, weightKg: 40 }] },
        { key: 'c', exerciseId: 'sumiu', restSec: 90, sets: [{ kind: 'normal', reps: 12 }] },
      ],
    }
    const { backend } = fakeBackend({
      workoutTemplates: [template],
      exercises: [{ id: 'ex-peck-deck', name: 'Voador', equipment: 'cable', type: 'weight_reps' }],
    })
    const workout = (await (await call({ acao: 'treino', dia: '2026-12-22' }, backend)).json()) as WatchWorkout
    expect(workout.exercicios.map((e) => [e.nome, e.tipo, e.passo])).toEqual([
      ['Prancha', 'tempo', LOAD_STEP.bodyweight || 1],
      ['Voador', 'peso', LOAD_STEP.cable],
      ['Exercício', 'peso', LOAD_STEP.other || 1],
    ])
  })

  it('knows the key hash', async () => {
    expect(await hash(KEY)).toBe(KEY_HASH)
  })

  it('refuses a wrong key', async () => {
    const { backend } = fakeBackend({})
    expect((await call({ acao: 'treino' }, backend, 'outra')).status).toBe(401)
    expect((await call({ acao: 'treino' }, backend, '')).status).toBe(401)
  })

  it('gives the planned workout with last time values and the next load', async () => {
    const { backend } = fakeBackend({
      workoutTemplates: TEMPLATES,
      workoutPlans: [{ id: 'p1', date: '2026-12-22', time: '12:00', templateId: 'push' }],
      workoutSessions: [LAST],
      exercises: EXERCISES,
    })
    const response = await call({ acao: 'treino', dia: '2026-12-22' }, backend)
    const workout = (await response.json()) as WatchWorkout
    expect(workout.origem).toBe('agenda')
    expect(workout.ficha).toEqual({ id: 'push', nome: 'Push Day' })
    expect(workout.fichas.map((f) => f.id)).toEqual(['pull', 'push'])
    const [supino, prancha] = workout.exercicios
    expect(supino).toMatchObject({ nome: 'Supino inclinado com halteres', tipo: 'peso', passo: 2, descanso: 90, descansoAq: 60, sugestao: 32, sugestaoReps: 10 })
    expect(supino.series).toEqual([
      { aq: true, alvo: { reps: 10, weightKg: 16 }, reps: 10, peso: 16 },
      // ant: last time's estimated 1RM of the same set (30 × 10 and 30 × 12), not of the warm-up.
      { aq: false, alvo: { reps: 10, weightKg: 28 }, reps: 10, peso: 30, ant: 40 },
      { aq: false, alvo: { reps: 12, weightKg: 28 }, reps: 12, peso: 30, ant: 42 },
    ])
    expect(prancha).toMatchObject({ tipo: 'tempo', descansoAq: 30, series: [{ aq: false, alvo: { durationSec: 60 }, tempo: 75 }] })
    expect(prancha.series[0].ant).toBeUndefined()
    expect(prancha.sugestao).toBeUndefined()
  })

  it('sends last time\'s estimated 1RM only for the sets done then, to one decimal', async () => {
    const last: Session = {
      ...LAST,
      exercises: [
        {
          key: 'push-0',
          exerciseId: 'supino',
          restSec: 90,
          sets: [set('normal', { reps: 7, weightKg: 32.5 }), { key: 'k', kind: 'normal', done: false, reps: 12, weightKg: 30 }],
        },
      ],
    }
    const { backend } = fakeBackend({ workoutTemplates: TEMPLATES, workoutSessions: [last], exercises: EXERCISES })
    const workout = (await (await call({ acao: 'treino', dia: '2026-12-22', fichaId: 'push' }, backend)).json()) as WatchWorkout
    // 32.5 × (1 + 7/30) = 40.083…; the second working set was not done last time, the first workout has none.
    expect(workout.exercicios[0].series.map((s) => s.ant)).toEqual([undefined, 40.1, undefined])
    const { backend: empty } = fakeBackend({ workoutTemplates: TEMPLATES, exercises: EXERCISES })
    const first = (await (await call({ acao: 'treino', dia: '2026-12-22', fichaId: 'push' }, empty)).json()) as WatchWorkout
    expect(first.exercicios[0].series.every((s) => s.ant === undefined)).toBe(true)
  })

  it('takes the next in the rotation without a plan, or the template asked for', async () => {
    const { backend } = fakeBackend({ workoutTemplates: TEMPLATES, workoutSessions: [LAST], exercises: EXERCISES })
    const next = (await (await call({ acao: 'treino', dia: '2026-12-22' }, backend)).json()) as WatchWorkout
    expect(next).toMatchObject({ origem: 'sequencia', ficha: { id: 'pull' }, exercicios: [] })
    const asked = (await (await call({ acao: 'treino', dia: '2026-12-22', fichaId: 'push' }, backend)).json()) as WatchWorkout
    expect(asked).toMatchObject({ origem: 'escolhida', ficha: { id: 'push' } })
  })

  it('saves the workout done on the watch as a session', async () => {
    const { backend, saved } = fakeBackend({})
    const start = Date.parse('2026-12-22T15:40:00Z')
    const response = await call(
      {
        acao: 'salvar',
        sessao: {
          id: 'relogio-1766418000000-ab12',
          fichaId: 'push',
          nome: 'Push Day',
          inicio: start / 1000,
          fim: start / 1000 + 3600,
          esforco: 8,
          exercicios: [
            {
              k: 'push-0',
              id: 'supino',
              descanso: 90,
              descansoAq: 60,
              series: [
                { aq: true, alvo: { reps: 10, weightKg: 16 }, reps: 10, peso: 16, feito: true, em: start / 1000 + 60 },
                // The watch sends each set back as it got it, with last time's estimated 1RM (ant): not saved.
                { aq: false, alvo: { reps: 10, weightKg: 28 }, reps: 9, peso: 30, ant: 40, feito: true, em: start / 1000 + 240, rir: 2 },
                { aq: false, alvo: { reps: 12, weightKg: 28 }, reps: 12, peso: 30, ant: 42, feito: false },
              ],
            },
          ],
        },
      },
      backend,
    )
    expect(await response.json()).toEqual({ ok: true, id: 'relogio-1766418000000-ab12' })
    expect(saved).toHaveLength(1)
    expect(saved[0].collection).toBe('workoutSessions')
    expect(saved[0].updatedAt).toBe(NOW.getTime())
    expect(saved[0].data).toEqual({
      templateId: 'push',
      name: 'Push Day',
      date: '2026-12-22',
      startedAt: start,
      endedAt: start + 60 * 60_000,
      effort: 8,
      exercises: [
        {
          key: 'push-0',
          exerciseId: 'supino',
          restSec: 90,
          warmupRestSec: 60,
          sets: [
            { key: 'relogio-1766418000000-ab12-0-0', kind: 'warmup', target: { reps: 10, weightKg: 16 }, weightKg: 16, reps: 10, completedAt: start + 60_000, done: true },
            { key: 'relogio-1766418000000-ab12-0-1', kind: 'normal', target: { reps: 10, weightKg: 28 }, weightKg: 30, reps: 9, completedAt: start + 240_000, rir: 2, done: true },
            { key: 'relogio-1766418000000-ab12-0-2', kind: 'normal', target: { reps: 12, weightKg: 28 }, weightKg: 30, reps: 12, done: false },
          ],
        },
      ],
    })
  })

  it('only writes the watch sessions, with sane values', async () => {
    const { backend, saved } = fakeBackend({})
    const start = NOW.getTime() / 1000 - 3600
    const base = { id: 'relogio-abcd', inicio: start, fim: NOW.getTime() / 1000, exercicios: [] }
    expect((await call({ acao: 'salvar', sessao: { ...base, id: '5669412e-f330' } }, backend)).status).toBe(400)
    expect((await call({ acao: 'salvar', sessao: { ...base, fim: start - 1 } }, backend)).status).toBe(400)
    expect((await call({ acao: 'salvar', sessao: { ...base, esforco: 11 } }, backend)).status).toBe(400)
    expect(saved).toHaveLength(0)
    expect(() => sessionFromWatch({ ...base, exercicios: [{ k: 'a', id: 'b', series: [{ reps: -1 }] }] }, NOW.getTime())).toThrow()
  })

  it('answers an unknown action', async () => {
    const { backend } = fakeBackend({})
    expect((await call({ acao: 'outra' }, backend)).status).toBe(400)
  })
})

describe('dates', () => {
  it('match the connector ones', async () => {
    const mine = await import('./dates.ts')
    const theirs = await import('../mcp/dates.ts')
    const day = new Date('2026-12-22T02:30:00Z')
    expect(mine.dayIn(day)).toBe(theirs.dayIn(day))
    expect(mine.shiftDay('2026-03-01', -1)).toBe(theirs.shiftDay('2026-03-01', -1))
    expect(mine.isDayKey('2026-02-30')).toBe(theirs.isDayKey('2026-02-30'))
  })
})
