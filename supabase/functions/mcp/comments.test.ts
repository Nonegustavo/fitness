import { describe, expect, it, vi } from 'vitest'
import { commentChange, feedbackOf, sameWorkout } from './comments.ts'
import { configFor, handle, RefusedWrite, type Backend, type NewRecord, type RecordQuery, type SavedRecord } from './mcp.ts'

const config = configFor('https://ref.supabase.co')
// Tuesday, 29 December 2026, 11:40 in Brasília.
const NOW = new Date('2026-12-29T14:40:00Z')

interface Row {
  data: Record<string, unknown>
  updatedAt: number
  deleted: boolean
}

/** A database with the server's rules for the versions: what the connector's calls find and leave there. */
function database(initial: Record<string, Record<string, Record<string, unknown>>> = {}) {
  const tables = new Map<string, Map<string, Row>>()
  const table = (name: string) => tables.get(name) ?? tables.set(name, new Map()).get(name)!
  for (const [name, rows] of Object.entries(initial)) {
    for (const [id, data] of Object.entries(rows)) table(name).set(id, { data: structuredClone(data), updatedAt: 1000, deleted: false })
  }
  const backend = {
    user: vi.fn(async (_token: string) => ({ id: 'user-a' })),
    summary: vi.fn(async (_token: string, _day: string) => undefined),
    readsRecords: vi.fn(async (_token: string) => true),
    records: vi.fn(async (_token: string, query: RecordQuery) => {
      const day = (id: string, row: Row) => (query.day === 'date' ? String(row.data.date) : id)
      const rows = [...table(query.collection)]
        .filter(([id, row]) => !row.deleted && (query.id === undefined || id === query.id))
        .filter(([id, row]) => (query.from === undefined || day(id, row) >= query.from) && (query.to === undefined || day(id, row) <= query.to))
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .slice(query.offset, query.offset + query.limit)
        .map(([id, row]) => ({ id, data: structuredClone(row.data), updatedAt: row.updatedAt }))
      return { rows }
    }),
    add: vi.fn(async (_token: string, records: NewRecord[], updatedAt: number) => {
      if (records.some(({ collection, id }) => table(collection).has(id))) return false
      for (const { collection, id, data } of records) table(collection).set(id, { data: JSON.parse(JSON.stringify(data)), updatedAt, deleted: false })
      return true
    }),
    save: vi.fn(async (_token: string, _record: SavedRecord, _updatedAt: number) => {}),
    update: vi.fn(async (_token: string, { collection, id, data }: SavedRecord, updatedAt: number) => {
      const row = table(collection).get(id)
      if (!row || row.deleted || row.updatedAt >= updatedAt) return false
      table(collection).set(id, { data: JSON.parse(JSON.stringify(data)), updatedAt, deleted: false })
      return true
    }),
    change: vi.fn(async (_token: string, { collection, id, data }: SavedRecord, was: number, deleted = false) => {
      const row = table(collection).get(id)
      if (!row || row.deleted || row.updatedAt !== was) return false
      table(collection).set(id, { data: JSON.parse(JSON.stringify(data)), updatedAt: was + 1, deleted })
      return true
    }),
  } satisfies Backend
  const writes = () => backend.add.mock.calls.length + backend.save.mock.calls.length + backend.update.mock.calls.length + backend.change.mock.calls.length
  return { backend, table, writes }
}

type Db = ReturnType<typeof database>

async function call(db: Db, name: string, args: object = {}, now = NOW) {
  const request = new Request(config.resource, {
    method: 'POST',
    headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  const { result } = (await (await handle(request, config, db.backend, () => now)).json()) as {
    result: { content: { text: string }[]; isError?: boolean }
  }
  return { text: result.content[0].text, isError: result.isError === true }
}

const codeIn = (text: string): string => /codigo=(\S+)/.exec(text)?.[1] ?? ''

const at = (time: string) => Date.parse(`${time}:00-03:00`)
const run = {
  sport: 'running',
  title: 'Corrida Fartlek',
  date: '2026-12-29',
  startTime: at('2026-12-29T08:13'),
  elapsedSec: 2706,
  distanceM: 7164.2,
  laps: [{ distanceM: 1444.9 }],
  hasTrack: true,
  weather: { tempC: 25.2 },
}
const watchGym = { sport: 'training', subSport: 'strengthTraining', title: 'Força', date: '2026-12-28', startTime: at('2026-12-28T12:37'), elapsedSec: 3754, laps: [], hasTrack: false }
const gym = { name: 'Push Day', date: '2026-12-28', startedAt: at('2026-12-28T12:37'), endedAt: at('2026-12-28T13:40'), effort: 7, exercises: [{ key: 'k', sets: [] }] }
const day = (more: Record<string, Record<string, Record<string, unknown>>> = {}) =>
  database({ activities: { run, 'watch-gym': watchGym, ...more.activities }, workoutSessions: { gym, ...more.workoutSessions } })

const TEXT = 'Treino tranquilo e sem desconfortos. Estou com o sóleo direito mais cansado.'

describe('comentar_treino', () => {
  it('fills the empty fields of the day’s run at once, and nothing else in it', async () => {
    const db = day()
    const { text, isError } = await call(db, 'comentar_treino', { tipo: 'corrida', comentario: `  ${TEXT} `, esforco: 4 })
    expect(isError, text).toBe(false)
    expect(text).toMatch(/^Gravado no app\.\nCorrida Fartlek \(29\/12\/2026, 08:13\)\. treino=run\n/)
    expect(text).toContain(`- Comentário: "${TEXT}"\n- Esforço: 4/10`)
    expect(text).not.toContain('clima')
    expect(db.table('activities').get('run')).toEqual({ data: { ...run, notes: TEXT, effort: 4 }, updatedAt: 1001, deleted: false })
    expect(db.writes()).toBe(1)
  })

  it('writes a gym workout’s comment on the workout, not on the watch’s copy, and keeps the effort the watch sent', async () => {
    for (const which of [{ tipo: 'musculacao', data: '2026-12-28' }, { treino: 'gym' }, { treino: 'watch-gym' }]) {
      const db = day()
      const { text } = await call(db, 'comentar_treino', { ...which, comentario: 'Supino rendeu.', desconforto: ['wrist', 'shoulder', 'wrist'] })
      expect(text).toContain('Push Day (28/12/2026, 12:37). treino=gym')
      expect(text).toContain('- Desconforto: ombro, punho')
      expect(db.table('workoutSessions').get('gym')!.data).toEqual({ ...gym, notes: 'Supino rendeu.', discomfort: ['shoulder', 'wrist'] })
      expect(db.table('activities').get('watch-gym')!.data).toEqual(watchGym)
    }
  })

  it('uses the watch’s record of a gym workout the app doesn’t have', async () => {
    const db = database({ activities: { 'watch-gym': watchGym } })
    await call(db, 'comentar_treino', { tipo: 'musculacao', data: '2026-12-28', esforco: 6 })
    expect(db.table('activities').get('watch-gym')!.data.effort).toBe(6)
  })

  it('replaces what is there only after the preview, with its code', async () => {
    const db = day({ activities: { run: { ...run, notes: 'Bom.', effort: 5 } } })
    const args = { tipo: 'corrida', comentario: TEXT, esforco: 4, desconforto: ['ankle'] }
    const shown = await call(db, 'comentar_treino', args)
    expect(shown.text).toMatch(/^PRÉVIA: nada foi salvo ainda\./)
    expect(shown.text).toContain(`- Comentário: "Bom." → "${TEXT}"\n- Esforço: 5/10 → 4/10\n- Desconforto: tornozelo`)
    expect(db.writes()).toBe(0)
    const codigo = codeIn(shown.text)
    // The code is of this change only.
    const other = await call(db, 'comentar_treino', { ...args, esforco: 9, codigo })
    expect(other.isError).toBe(true)
    expect(other.text).toMatch(/^NADA FOI SALVO/)
    expect(db.writes()).toBe(0)
    expect((await call(db, 'comentar_treino', { ...args, codigo })).isError).toBe(false)
    expect(db.table('activities').get('run')!.data).toEqual({ ...run, notes: TEXT, effort: 4, discomfort: ['ankle'] })
  })

  it('tells, called again, that it is there, and fills it again when an edit from the phone took its place', async () => {
    const db = day()
    const args = { tipo: 'corrida', comentario: TEXT, esforco: 4 }
    await call(db, 'comentar_treino', args)
    expect((await call(db, 'comentar_treino', args)).text).toMatch(/^Já está gravado assim no app; nada mudou\./)
    expect(db.writes()).toBe(1)
    // The phone had changed the shoes before it pulled the comment: its whole row stays, without it.
    db.table('activities').set('run', { data: { ...run, gearId: 'novo' }, updatedAt: 9000, deleted: false })
    expect((await call(db, 'comentar_treino', args)).text).toMatch(/^Gravado no app\./)
    expect(db.table('activities').get('run')).toEqual({ data: { ...run, gearId: 'novo', notes: TEXT, effort: 4 }, updatedAt: 9001, deleted: false })
  })

  it('never writes over a change made while it ran', async () => {
    const db = day()
    db.backend.change.mockImplementationOnce(async () => {
      db.table('activities').set('run', { data: { ...run, notes: 'Do celular' }, updatedAt: 9000, deleted: false })
      return false
    })
    const { text, isError } = await call(db, 'comentar_treino', { tipo: 'corrida', comentario: TEXT })
    expect(isError).toBe(true)
    expect(text).toMatch(/^Nada foi gravado: o treino acabou de mudar no app\./)
    expect(db.table('activities').get('run')!.data.notes).toBe('Do celular')
  })

  it('warns while the app has yet to add the weather', async () => {
    const { weather: _weather, ...fresh } = run
    expect((await call(day({ activities: { run: fresh } }), 'comentar_treino', { tipo: 'corrida', esforco: 4 })).text).toContain('confira daqui a pouco')
    const treadmill = { ...fresh, subSport: 'treadmill' }
    expect((await call(day({ activities: { run: treadmill } }), 'comentar_treino', { tipo: 'corrida', esforco: 4 })).text).not.toContain('confira daqui a pouco')
  })

  it('asks which one when the day has more than one of the kind, and finds none that isn’t there or isn’t over', async () => {
    const two = day({ activities: { run, 'run-2': { ...run, title: 'Trote', startTime: at('2026-12-29T10:00') } } })
    const asked = await call(two, 'comentar_treino', { tipo: 'corrida', esforco: 4 })
    expect(asked.isError).toBe(true)
    expect(asked.text).toContain('- Corrida Fartlek (29/12/2026, 08:13). treino=run\n- Trote (29/12/2026, 10:00). treino=run-2')
    expect((await call(two, 'comentar_treino', { treino: 'run-2', esforco: 4 })).isError).toBe(false)
    // Only the gym workout of yesterday: today's comment doesn't go there.
    expect((await call(day(), 'comentar_treino', { tipo: 'musculacao', comentario: 'Bom.' })).text).toContain('Não há treino terminado do tipo musculação em 29/12/2026')
    const { endedAt: _endedAt, ...active } = gym
    const going = day({ workoutSessions: { gym: active } })
    expect((await call(going, 'comentar_treino', { treino: 'gym', esforco: 4 })).text).toContain('ainda está em andamento')
    expect((await call(going, 'comentar_treino', { treino: 'nada', esforco: 4 })).isError).toBe(true)
    expect(going.writes()).toBe(0)
  })

  it('refuses what the app’s fields don’t take', async () => {
    const db = day()
    const bad = [
      { comentario: 'Bom.' },
      { tipo: 'corrida' },
      { tipo: 'natacao', esforco: 4 },
      { tipo: 'corrida', esforco: 0 },
      { tipo: 'corrida', esforco: 11 },
      { tipo: 'corrida', esforco: 4.5 },
      { tipo: 'corrida', esforco: '4' },
      { tipo: 'corrida', comentario: '   ' },
      { tipo: 'corrida', comentario: 'x'.repeat(2001) },
      { tipo: 'corrida', desconforto: ['calf'] },
      { tipo: 'corrida', desconforto: [] },
      { tipo: 'corrida', esforco: 4, data: '2026-12-30' },
      { tipo: 'corrida', esforco: 4, data: '29/12/2026' },
      { treino: '', esforco: 4 },
    ]
    for (const args of bad) expect((await call(db, 'comentar_treino', args)).isError, JSON.stringify(args)).toBe(true)
    expect(db.writes()).toBe(0)
  })

  it('names the SQL that is missing when the database refuses, by an error or by hiding the row', async () => {
    const db = day()
    db.backend.change.mockRejectedValueOnce(new RefusedWrite('row-level security'))
    expect((await call(db, 'comentar_treino', { tipo: 'corrida', esforco: 4 })).text).toContain('falta aplicar no Supabase o SQL')
    db.backend.change.mockResolvedValueOnce(false)
    expect((await call(db, 'comentar_treino', { tipo: 'corrida', esforco: 4 })).text).toContain('falta aplicar no Supabase o SQL')
  })
})

describe('the fields', () => {
  it('takes an empty comment or list as none', () => {
    expect(feedbackOf({ notes: '  ', discomfort: [] })).toEqual({})
    expect(commentChange({ notes: '' }, { notes: 'Bom.' })).toMatchObject({ replaces: false })
    expect(commentChange({ discomfort: ['knee', 'ankle'] }, { discomfort: ['ankle', 'knee'] })).toBeUndefined()
  })

  it('takes a workout and an activity as the same when they share half of the shorter one', () => {
    expect(sameWorkout(gym, watchGym)).toBe(true)
    expect(sameWorkout(gym, run)).toBe(false)
    expect(sameWorkout({ ...gym, endedAt: undefined }, watchGym)).toBe(false)
  })
})
