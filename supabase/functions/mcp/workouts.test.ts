import { describe, expect, it, vi } from 'vitest'
import { configFor, handle, RefusedWrite, type Backend, type NewRecord, type RecordQuery, type SavedRecord } from './mcp.ts'

const config = configFor('https://ref.supabase.co')
// Thursday, 24 December 2026, 08:00 in Brasília.
const NOW = new Date('2026-12-24T11:00:00Z')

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

/** The two calls: the preview, and the same with its code. */
async function approve(db: Db, name: string, args: object) {
  const before = db.writes()
  const shown = await call(db, name, args)
  expect(shown.isError, shown.text).toBe(false)
  expect(shown.text).toMatch(/^PRÉVIA: nada foi salvo ainda\./)
  expect(db.writes()).toBe(before)
  const codigo = codeIn(shown.text)
  return { shown, codigo, saved: await call(db, name, { ...args, codigo }) }
}

const set = (reps: number, weightKg?: number, kind = 'normal') => ({ kind, reps, ...(weightKg !== undefined && { weightKg }) })
const push = {
  name: 'Push Day',
  notes: 'Peito e tríceps',
  order: 2,
  archived: 0,
  exercises: [
    { key: 'k-supino', exerciseId: 'ex-supino-inclinado-halteres', restSec: 90, sets: [set(10, 16, 'warmup'), set(10, 28), set(10, 28), set(12, 28)] },
    { key: 'k-corda', exerciseId: 'ex-triceps-corda', restSec: 90, warmupRestSec: 45, notes: 'cotovelo fixo', supersetWithNext: true, sets: [set(9, 55), set(9, 55)] },
    { key: 'k-peck', exerciseId: 'ex-peck-deck', restSec: 90, sets: [set(8, 40), set(8, 40), set(7, 40)] },
    { key: 'k-supra', exerciseId: 'minha-supra', restSec: 60, sets: [set(15), set(15)] },
  ],
}
const gym = () =>
  database({
    exercises: { 'minha-supra': { name: 'Supra no banco declinado', muscle: 'abs', equipment: 'bodyweight', type: 'reps' } },
    workoutTemplates: {
      push,
      legs: { name: 'Leg Day', order: 0, exercises: [{ key: 'l1', exerciseId: 'ex-panturrilha-sentado', restSec: 120, sets: [set(10, 30)] }] },
      vazia: { name: 'Upper', order: 10, exercises: [] },
      velha: { name: 'Upper', order: 4, archived: 1, exercises: [{ key: 'v1', exerciseId: 'ex-prancha', restSec: 90, sets: [{ kind: 'normal', durationSec: 60 }] }] },
    },
    workoutPlans: {
      hoje: { date: '2026-12-24', templateId: 'legs', time: '12:00' },
      feito: { date: '2026-12-22', templateId: 'legs', time: '12:00' },
      p28: { date: '2026-12-28', templateId: 'legs', time: '12:30' },
      'walk-2026-12-28': { date: '2026-12-28', kind: 'walk', time: '18:30' },
    },
    workoutSessions: { s1: { date: '2026-12-24', templateId: 'legs', startedAt: 1, endedAt: 2, exercises: [] } },
    taskAgenda: {
      '2026-12-28': {
        date: '2026-12-28',
        builtAt: 5,
        items: [
          { key: 'plan-p28', kind: 'gym', title: 'Leg Day', status: 'planned', time: '12:30' },
          { key: 'plan-walk-2026-12-28', kind: 'walk', title: 'Caminhada', status: 'planned', time: '18:30' },
        ],
      },
      '2026-12-29': { date: '2026-12-29', builtAt: 5, items: [{ key: 'event-t:x|2026-12-29', kind: 'run', title: 'Corrida 8 Km', status: 'planned', time: '08:00' }] },
    },
  })

describe('ler_fichas and ler_exercicios', () => {
  it('reads the active templates whole, with names and ids, and names the archived ones', async () => {
    const { text } = await call(gym(), 'ler_fichas')
    expect(text.indexOf('Leg Day')).toBeLessThan(text.indexOf('Push Day'))
    expect(text).toContain('Push Day: 4 exercícios, 10 séries fora o aquecimento. ficha=push')
    expect(text).toContain(
      '1. Supino inclinado com halteres: aquecimento 10 reps com 16 kg; 2 séries de 10 reps com 28 kg; 1 série de 12 reps com 28 kg; descanso 90 s (aquecimento 60 s). [chave=k-supino exercicio=ex-supino-inclinado-halteres]',
    )
    expect(text).toContain('bi-set com o próximo; obs.: cotovelo fixo')
    expect(text).toContain('4. Supra no banco declinado: 2 séries de 15 reps')
    expect(text).toContain('Arquivadas: Upper (ficha=velha).')
  })

  it('reads one template, an archived one too', async () => {
    expect((await call(gym(), 'ler_fichas', { ficha: 'velha' })).text).toMatch(/^Upper \(arquivada\): .*\n1\. Prancha: 1 série de 60 s;/)
    expect((await call(gym(), 'ler_fichas', { ficha: 'outra' })).isError).toBe(true)
  })

  it('finds exercises by name and by muscle, the app’s and the user’s', async () => {
    const lateral = await call(gym(), 'ler_exercicios', { busca: 'elevacao lateral' })
    expect(lateral.text).toContain('- Elevação lateral com halteres (Ombros, Halteres, carga e repetições). exercicio=ex-elevacao-lateral')
    expect((await call(gym(), 'ler_exercicios', { grupo: 'abs' })).text).toContain('Supra no banco declinado (Abdômen, Peso corporal, só repetições). exercicio=minha-supra')
    expect((await call(gym(), 'ler_exercicios', { grupo: 'ombros' })).isError).toBe(true)
  })
})

describe('salvar_ficha', () => {
  const nova = {
    nome: 'Push + ombros',
    exercicios: [
      { exercicio: 'ex-supino-inclinado-halteres', series: [{ aquecimento: true, reps: 10, carga_kg: 16 }, { reps: 8, reps_max: 12, carga_kg: 28 }] },
      { exercicio: 'ex-desenvolvimento-halteres', series: [{ reps: 10, carga_kg: 17.5 }], descanso_s: 120, biset_com_proximo: true },
      { exercicio: 'ex-prancha', series: [{ duracao_s: 60 }], biset_com_proximo: true },
    ],
  }

  it('creates a template only on the second call, at the end of the rotation, as the app writes it', async () => {
    const db = gym()
    const { shown, saved } = await approve(db, 'salvar_ficha', nova)
    expect(shown.text).toContain('Push + ombros: 3 exercícios, 3 séries fora o aquecimento')
    expect(shown.text).toContain('Ela entra no fim do rodízio')
    expect(saved.text).toMatch(/^Ficha criada no app\./)
    const [[, [record], stamp]] = db.backend.add.mock.calls
    expect(stamp).toBe(NOW.getTime())
    expect(record).toEqual({
      collection: 'workoutTemplates',
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      data: {
        name: 'Push + ombros',
        order: 11,
        archived: 0,
        exercises: [
          {
            key: expect.any(String),
            exerciseId: 'ex-supino-inclinado-halteres',
            restSec: 90,
            warmupRestSec: 60,
            sets: [
              { kind: 'warmup', reps: 10, weightKg: 16 },
              { kind: 'normal', reps: 8, repsMax: 12, weightKg: 28 },
            ],
          },
          { key: expect.any(String), exerciseId: 'ex-desenvolvimento-halteres', restSec: 120, warmupRestSec: 60, sets: [{ kind: 'normal', reps: 10, weightKg: 17.5 }], supersetWithNext: true },
          // The last one has nothing to pair with.
          { key: expect.any(String), exerciseId: 'ex-prancha', restSec: 90, warmupRestSec: 60, sets: [{ kind: 'normal', durationSec: 60 }] },
        ],
      },
    })
  })

  it('makes one template of the same call sent twice', async () => {
    const db = gym()
    const { codigo } = await approve(db, 'salvar_ficha', nova)
    const again = await call(db, 'salvar_ficha', { ...nova, codigo })
    expect(again).toEqual({ text: expect.stringContaining('já estava salva'), isError: false })
    expect(db.table('workoutTemplates').size).toBe(5)
  })

  it('edits what was said and keeps the rest: swaps an exercise, adds one, reorders and drops', async () => {
    const db = gym()
    const { shown, saved } = await approve(db, 'salvar_ficha', {
      ficha: 'push',
      exercicios: [
        { chave: 'k-supino', descanso_s: 120 },
        { chave: 'k-peck', exercicio: 'ex-desenvolvimento-halteres', series: [{ reps: 10, carga_kg: 16 }] },
        { chave: 'k-corda' },
        { exercicio: 'ex-elevacao-lateral', series: [{ reps: 12, carga_kg: 8 }] },
      ],
    })
    expect(shown.text).toContain('- Sai: Supra no banco declinado')
    expect(shown.text).toMatch(/- Troca: Crucifixo na máquina \(peck deck\) \(.*\) por Desenvolvimento com halteres/)
    expect(shown.text).toContain('- Entra: Elevação lateral com halteres')
    expect(shown.text).toMatch(/- Muda: Supino inclinado com halteres, de ".*descanso 90 s.*" para ".*descanso 120 s/)
    expect(shown.text).toContain('- Ordem nova:')
    expect(saved.text).toContain('fica a edição dele')
    const row = db.table('workoutTemplates').get('push')!
    expect(row.updatedAt).toBe(1001)
    const exercises = row.data.exercises as Record<string, unknown>[]
    expect(row.data).toMatchObject({ name: 'Push Day', notes: push.notes, order: 2, archived: 0 })
    expect(exercises.map((e) => e.key)).toEqual(['k-supino', 'k-peck', 'k-corda', expect.any(String)])
    expect(exercises[0]).toEqual({ ...push.exercises[0], restSec: 120 })
    // Its bi-set partner moved away, so the link doesn't fall on the new neighbor.
    const { supersetWithNext: _link, ...corda } = push.exercises[1]
    expect(exercises[2]).toEqual(corda)
  })

  it('changes only the name, leaving the exercises as they are stored', async () => {
    const db = gym()
    await approve(db, 'salvar_ficha', { ficha: 'push', nome: 'Push' })
    expect(db.table('workoutTemplates').get('push')!.data).toEqual({ ...push, name: 'Push' })
  })

  it('keeps a bi-set whose pair stays together', async () => {
    const db = gym()
    await approve(db, 'salvar_ficha', { ficha: 'push', exercicios: [{ chave: 'k-corda' }, { chave: 'k-peck' }, { chave: 'k-supino' }] })
    expect((db.table('workoutTemplates').get('push')!.data.exercises as object[])[0]).toEqual(push.exercises[1])
  })

  it('saves nothing with a code of another change, of an older version or made up, and shows a new preview', async () => {
    const db = gym()
    const args = { ficha: 'push', nome: 'Push' }
    const codigo = codeIn((await call(db, 'salvar_ficha', args)).text)
    const other = await call(db, 'salvar_ficha', { ficha: 'push', nome: 'Outro', codigo })
    expect(other).toMatchObject({ isError: true, text: expect.stringMatching(/^NADA FOI SALVO/) })
    // He edits the template in the app, and it syncs, between the preview and the yes.
    db.table('workoutTemplates').set('push', { data: { ...push, notes: 'mexi' }, updatedAt: 2000, deleted: false })
    const late = await call(db, 'salvar_ficha', { ...args, codigo })
    expect(late.isError).toBe(true)
    expect(codeIn(late.text)).not.toBe(codigo)
    expect((await call(db, 'salvar_ficha', { ...args, codigo: 'sim' })).isError).toBe(true)
    expect(db.writes()).toBe(0)
  })

  it('saves nothing when the app changes the template while it is saving', async () => {
    const db = gym()
    const args = { ficha: 'push', nome: 'Push' }
    const codigo = codeIn((await call(db, 'salvar_ficha', args)).text)
    db.backend.change.mockImplementationOnce(async () => {
      db.table('workoutTemplates').set('push', { data: push, updatedAt: 2000, deleted: false })
      return false
    })
    expect(await call(db, 'salvar_ficha', { ...args, codigo })).toEqual({ isError: true, text: expect.stringContaining('acabou de mudar no app') })
  })

  it('says there is nothing to save when it is so already', async () => {
    const db = gym()
    expect(await call(db, 'salvar_ficha', { ficha: 'push', nome: 'Push Day', exercicios: push.exercises.map(({ key }) => ({ chave: key })) })).toEqual({
      text: expect.stringContaining('já está assim'),
      isError: false,
    })
  })

  it('refuses what doesn’t make a template, and writes nothing', async () => {
    const db = gym()
    const one = (item: object) => ({ nome: 'X', exercicios: [item] })
    const cases: [object, RegExp][] = [
      [{}, /precisa de nome e exercicios/],
      [{ nome: 'X', exercicios: [] }, /pelo menos um/],
      [{ ficha: 'nada', nome: 'X' }, /Não há ficha nada/],
      [{ ficha: 'push' }, /Diga o que muda/],
      [one({ exercicio: 'ex-inventado', series: [{ reps: 10 }] }), /não há exercício ex-inventado/],
      [one({ exercicio: 'ex-prancha', series: [{ reps: 10 }] }), /por tempo/],
      [one({ exercicio: 'minha-supra', series: [{ reps: 10, carga_kg: 5 }] }), /não leva carga/],
      [one({ exercicio: 'ex-peck-deck', series: [{ duracao_s: 30 }] }), /por repetições/],
      [one({ exercicio: 'ex-peck-deck', series: [{ reps: 10, reps_max: 8 }] }), /reps_max/],
      [one({ exercicio: 'ex-peck-deck' }), /faltam as series/],
      [one({ chave: 'k-peck' }), /não há exercício com a chave/],
      [{ ficha: 'push', exercicios: [{ chave: 'k-peck', exercicio: 'ex-face-pull' }] }, /as cargas do anterior não valem/],
      [{ ficha: 'push', exercicios: [{ chave: 'k-peck' }, { chave: 'k-peck' }] }, /duas vezes/],
    ]
    for (const [args, message] of cases) {
      const { text, isError } = await call(db, 'salvar_ficha', args)
      expect(isError, JSON.stringify(args)).toBe(true)
      expect(text).toMatch(message)
    }
    expect(db.writes()).toBe(0)
  })

  it('says what is missing when the database refuses or hides the row', async () => {
    const db = gym()
    const codigo = codeIn((await call(db, 'salvar_ficha', nova)).text)
    db.backend.add.mockRejectedValueOnce(new RefusedWrite('row-level security'))
    expect((await call(db, 'salvar_ficha', { ...nova, codigo })).text).toContain('falta aplicar no Supabase o SQL')
    const args = { ficha: 'push', nome: 'Push' }
    const edit = codeIn((await call(db, 'salvar_ficha', args)).text)
    db.backend.change.mockResolvedValueOnce(false)
    expect((await call(db, 'salvar_ficha', { ...args, codigo: edit })).text).toContain('falta aplicar no Supabase o SQL')
  })
})

describe('salvar_exercicio', () => {
  const novo = { nome: 'Remada articulada', grupo: 'back', equipamento: 'machine', passo_carga_kg: 5, observacoes: 'pegada neutra' }

  it('creates an exercise only on the second call, with its load step', async () => {
    const db = gym()
    const { shown, saved } = await approve(db, 'salvar_exercicio', novo)
    expect(shown.text).toContain('Remada articulada (Costas, Máquina, carga e repetições; passo da carga 5 kg; obs.: pegada neutra)')
    expect(saved.text).toMatch(/^Exercício criado no app\./)
    const id = /exercicio=(\S+)/.exec(saved.text)![1]
    expect(db.table('exercises').get(id)).toEqual({
      data: { name: 'Remada articulada', muscle: 'back', equipment: 'machine', type: 'weight_reps', notes: 'pegada neutra', loadStepKg: 5 },
      updatedAt: NOW.getTime(),
      deleted: false,
    })
    // The same call again repeats nothing, and the new one is found by ler_exercicios.
    expect((await call(db, 'salvar_exercicio', { ...novo, codigo: codeIn(shown.text) })).text).toContain('já estava salvo')
    expect(db.table('exercises').size).toBe(2)
    expect((await call(db, 'ler_exercicios', { busca: 'remada articulada' })).text).toContain(`passo da carga 5 kg; obs.: pegada neutra). exercicio=${id}`)
  })

  it('says when an exercise of that name is already there', async () => {
    const { text } = await call(gym(), 'salvar_exercicio', { nome: 'supino na maquina', grupo: 'chest', equipamento: 'machine' })
    expect(text).toContain('Passo da carga: 5 kg (o comum do equipamento).')
    expect(text).toContain('Já há um exercício com esse nome (exercicio=ex-supino-maquina).')
  })

  it('edits one of the user’s, keeping what was not told', async () => {
    const db = database({ exercises: { meu: { name: 'Leg press', muscle: 'quads', equipment: 'machine', type: 'weight_reps', mediaId: 'Leg_Press', notes: 'pés altos' } } })
    const { shown, saved } = await approve(db, 'salvar_exercicio', { exercicio: 'meu', passo_carga_kg: 10 })
    expect(shown.text).toContain('- Passo da carga: 5 kg (o comum do equipamento) → 10 kg')
    expect(saved.text).toMatch(/^Exercício "Leg press" salvo no app\./)
    expect(db.table('exercises').get('meu')).toEqual({
      data: { name: 'Leg press', muscle: 'quads', equipment: 'machine', type: 'weight_reps', mediaId: 'Leg_Press', notes: 'pés altos', loadStepKg: 10 },
      updatedAt: 1001,
      deleted: false,
    })
    // 0 takes the step back to the equipment's, and "" takes the notes off.
    await approve(db, 'salvar_exercicio', { exercicio: 'meu', passo_carga_kg: 0, observacoes: '' })
    expect(db.table('exercises').get('meu')!.data).toEqual({ name: 'Leg press', muscle: 'quads', equipment: 'machine', type: 'weight_reps', mediaId: 'Leg_Press' })
    expect(await call(db, 'salvar_exercicio', { exercicio: 'meu', passo_carga_kg: 0 })).toEqual({ isError: false, text: expect.stringContaining('já está assim no app') })
  })

  it('edits one of the app’s own, which gets its first record', async () => {
    const db = gym()
    const { shown, saved } = await approve(db, 'salvar_exercicio', { exercicio: 'ex-peck-deck', passo_carga_kg: 2.5, nome: 'Peck deck' })
    expect(shown.text).toContain('Mudanças no exercício "Crucifixo na máquina (peck deck)":')
    expect(shown.text).toContain('- Nome: Crucifixo na máquina (peck deck) → Peck deck')
    expect(shown.text).toContain('- Passo da carga: 5 kg (o comum do equipamento) → 2,5 kg')
    expect(saved.isError).toBe(false)
    expect(db.table('exercises').get('ex-peck-deck')!.data).toEqual({ name: 'Peck deck', muscle: 'chest', equipment: 'machine', type: 'weight_reps', loadStepKg: 2.5 })
    // The template that uses it reads the new name.
    expect((await call(db, 'ler_fichas', { ficha: 'push' })).text).toContain('3. Peck deck:')
  })

  it('saves nothing with another change’s code, or when the exercise changed in the app meanwhile', async () => {
    const db = database({ exercises: { meu: { name: 'Leg press', muscle: 'quads', equipment: 'machine', type: 'weight_reps' } } })
    const args = { exercicio: 'meu', passo_carga_kg: 10 }
    const codigo = codeIn((await call(db, 'salvar_exercicio', args)).text)
    const other = await call(db, 'salvar_exercicio', { exercicio: 'meu', passo_carga_kg: 20, codigo })
    expect(other.isError).toBe(true)
    expect(other.text).toMatch(/^NADA FOI SALVO/)
    db.table('exercises').set('meu', { data: { name: 'Leg press 45', muscle: 'quads', equipment: 'machine', type: 'weight_reps' }, updatedAt: 5000, deleted: false })
    expect((await call(db, 'salvar_exercicio', { ...args, codigo })).text).toMatch(/^NADA FOI SALVO/)
    expect(db.writes()).toBe(0)
  })

  it('refuses what the app would not take', async () => {
    const db = gym()
    const cases: [object, RegExp][] = [
      [{ grupo: 'back', equipamento: 'machine' }, /Falta o nome/],
      [{ nome: 'X', equipamento: 'machine' }, /Falta o grupo/],
      [{ nome: 'X', grupo: 'back' }, /Falta o equipamento/],
      [{ nome: 'X', grupo: 'costas', equipamento: 'machine' }, /O grupo é um destes/],
      [{ nome: 'X', grupo: 'back', equipamento: 'maquina' }, /O equipamento é um destes/],
      [{ nome: 'X', grupo: 'back', equipamento: 'machine', passo_carga_kg: 80 }, /de 0 a 50/],
      [{ nome: 'X', grupo: 'abs', equipamento: 'bodyweight', tipo: 'reps', passo_carga_kg: 5 }, /não leva carga/],
      [{ exercicio: 'ex-inventado', nome: 'X' }, /Não há exercício ex-inventado/],
      [{ exercicio: 'ex-peck-deck' }, /Diga o que muda/],
      [{ exercicio: 'ex-peck-deck', tipo: 'time', nome: 'X' }, /muda no app/],
      [{ exercicio: 'minha-supra', passo_carga_kg: 5 }, /não leva carga/],
    ]
    for (const [args, message] of cases) {
      const { text, isError } = await call(db, 'salvar_exercicio', args)
      expect(isError, JSON.stringify(args)).toBe(true)
      expect(text).toMatch(message)
    }
    expect(db.writes()).toBe(0)
  })

  it('says what is missing when the database refuses', async () => {
    const db = gym()
    const codigo = codeIn((await call(db, 'salvar_exercicio', novo)).text)
    db.backend.add.mockRejectedValueOnce(new RefusedWrite('row-level security'))
    expect((await call(db, 'salvar_exercicio', { ...novo, codigo })).text).toContain('deixa o Claude criar e editar exercícios')
    const args = { exercicio: 'minha-supra', nome: 'Supra' }
    const edit = codeIn((await call(db, 'salvar_exercicio', args)).text)
    db.backend.change.mockResolvedValueOnce(false)
    expect((await call(db, 'salvar_exercicio', { ...args, codigo: edit })).text).toContain('deixa o Claude criar e editar exercícios')
  })
})

describe('planejar_treino', () => {
  it('plans a workout only on the second call, as the app does, and on the published day', async () => {
    const db = gym()
    const args = { acao: 'marcar', data: '2026-12-29', ficha: 'push', horario: '12:30' }
    const { shown, codigo, saved } = await approve(db, 'planejar_treino', args)
    expect(shown.text).toContain('Marcar "Push Day" em terça, 29/12/2026 às 12:30.')
    expect(shown.text).toContain('Nesse dia também há: Corrida 8 Km às 08:00.')
    expect(saved.text).toMatch(/^Treino marcado no app: "Push Day" em terça/)
    const [[, [record]]] = db.backend.add.mock.calls
    expect(record).toEqual({ collection: 'workoutPlans', id: expect.any(String), data: { date: '2026-12-29', templateId: 'push', time: '12:30' } })
    expect(db.table('taskAgenda').get('2026-12-29')!.data.items).toEqual([
      { key: 'event-t:x|2026-12-29', kind: 'run', title: 'Corrida 8 Km', status: 'planned', time: '08:00' },
      { key: `plan-${record.id}`, kind: 'gym', title: 'Push Day', status: 'planned', time: '12:30' },
    ])
    expect((await call(db, 'planejar_treino', { ...args, codigo })).text).toContain('já estava marcado')
    expect(db.backend.add).toHaveBeenCalledTimes(1)
  })

  it('moves a workout to another day, keeping its template and time, by the agenda’s key', async () => {
    const db = gym()
    const { shown } = await approve(db, 'planejar_treino', { acao: 'mudar', plano: 'plan-p28', data: '2026-12-29' })
    expect(shown.text).toContain('Mudar "Leg Day" em segunda, 28/12/2026 às 12:30 para "Leg Day" em terça, 29/12/2026 às 12:30.')
    expect(db.table('workoutPlans').get('p28')).toEqual({ data: { date: '2026-12-29', templateId: 'legs', time: '12:30' }, updatedAt: 1001, deleted: false })
    const keys = (day: string) => (db.table('taskAgenda').get(day)!.data.items as { key: string }[]).map((item) => item.key)
    expect(keys('2026-12-28')).toEqual(['plan-walk-2026-12-28'])
    expect(keys('2026-12-29')).toEqual(['event-t:x|2026-12-29', 'plan-p28'])
  })

  it('swaps the template, and takes the time off', async () => {
    const db = gym()
    await approve(db, 'planejar_treino', { acao: 'mudar', plano: 'p28', ficha: 'push', horario: '' })
    expect(db.table('workoutPlans').get('p28')!.data).toEqual({ date: '2026-12-28', templateId: 'push' })
  })

  it('takes a workout off its day, as deleted, and leaves the walk', async () => {
    const db = gym()
    const { saved } = await approve(db, 'planejar_treino', { acao: 'tirar', plano: 'plan-p28' })
    expect(saved.text).toMatch(/^Treino tirado da agenda do app/)
    expect(db.table('workoutPlans').get('p28')).toMatchObject({ updatedAt: 1001, deleted: true })
    expect(db.table('workoutPlans').get('walk-2026-12-28')!.deleted).toBe(false)
  })

  it('leaves alone what was done, what passed and the walks, and refuses bad requests, writing nothing', async () => {
    const db = gym()
    const cases: [object, RegExp][] = [
      [{ acao: 'tirar', plano: 'plan-hoje' }, /já foi feito/],
      [{ acao: 'mudar', plano: 'plan-feito', data: '2026-12-28' }, /já passou/],
      [{ acao: 'tirar', plano: 'plan-walk-2026-12-28' }, /caminhada/],
      [{ acao: 'tirar', plano: 'event-t:x|2026-12-29' }, /não está planejado/],
      [{ acao: 'marcar', data: '2026-12-23', ficha: 'push' }, /já passou/],
      [{ acao: 'marcar', data: '2027-12-01', ficha: 'push' }, /até 90 dias/],
      [{ acao: 'marcar', data: '2026-12-28', ficha: 'legs' }, /já está planejado/],
      [{ acao: 'marcar', data: '2026-12-24', ficha: 'legs' }, /já foi feito/],
      [{ acao: 'marcar', data: '2026-12-29', ficha: 'vazia' }, /sem exercícios/],
      [{ acao: 'marcar', data: '2026-12-29', ficha: 'nada' }, /Não há ficha/],
      [{ acao: 'marcar', data: '2026-12-29' }, /mande a data e a ficha/],
      [{ acao: 'mudar', plano: 'p28' }, /Diga o que muda/],
      [{ acao: 'mudar', plano: 'p28', horario: '25:00' }, /HH:MM/],
      [{ acao: 'apagar', plano: 'p28' }, /acao/],
    ]
    for (const [args, message] of cases) {
      const { text, isError } = await call(db, 'planejar_treino', args)
      expect(isError, JSON.stringify(args)).toBe(true)
      expect(text).toMatch(message)
    }
    expect(db.writes()).toBe(0)
  })

  it('asks for a new yes when the day changed after the preview', async () => {
    const db = gym()
    const args = { acao: 'marcar', data: '2026-12-29', ficha: 'push' }
    const codigo = codeIn((await call(db, 'planejar_treino', args)).text)
    db.table('workoutPlans').set('novo', { data: { date: '2026-12-29', templateId: 'legs', time: '12:00' }, updatedAt: 2000, deleted: false })
    const late = await call(db, 'planejar_treino', { ...args, codigo })
    expect(late.isError).toBe(true)
    expect(late.text).toContain('Leg Day às 12:00')
    expect(db.writes()).toBe(0)
  })

  it('says when the published agenda will show it later', async () => {
    const { saved } = await approve(gym(), 'planejar_treino', { acao: 'marcar', data: '2027-02-10', ficha: 'push' })
    expect(saved.text).toContain('mostra a mudança quando o app for aberto')
  })
})

it('tells Claude to show every change and wait for the yes, in the tools that save', async () => {
  const request = new Request(config.resource, { method: 'POST', headers: { Authorization: 'Bearer t' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })
  const { result } = (await (await handle(request, config, gym().backend)).json()) as { result: { tools: { name: string; description: string }[] } }
  for (const name of ['salvar_ficha', 'salvar_exercicio', 'planejar_treino']) {
    expect(result.tools.find((tool) => tool.name === name)?.description).toContain('Nunca mande o codigo sem o usuário ter visto e aprovado a prévia')
  }
})
