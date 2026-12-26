import { describe, expect, it, vi } from 'vitest'
import { handle, summary, type DayData, type Workout } from './phonebox.ts'
import { dayReader, secretKey } from './supabase.ts'
import { fallsOn, isHoliday, plainText, tasksOfDay, withRepeats, type Bullet, type Repeat } from './tasks.ts'

const KEY = 'chave-de-teste'
// SHA-256 of KEY.
const KEY_HASH = 'f957e85f6eccfd653d8e8d7e20513a49ae07a34423d8d991b12b03d27a479318'
const TODAY = '2026-12-26'

const EMPTY: DayData = { agenda: [], water: [], habits: [], habitLogs: [], page: [], copies: [], repeating: [] }

const bullet = (id: string, values: Partial<Bullet> = {}): Bullet => ({ id, type: 'task', text: id, status: 'open', order: 0, ...values })

describe('the next workout', () => {
  const treino = (agenda: Record<string, Workout[]>) =>
    summary(TODAY, { ...EMPTY, agenda: Object.entries(agenda).map(([id, items]) => ({ id, items })) }).treino

  it('says the day in words, and the date when the weekday isn’t enough', () => {
    const on = (date: string, time?: string) => treino({ [date]: [{ kind: 'gym', title: 'Push Day', status: 'planned', time }] }).proximo
    expect(on('2026-12-26', '18:30')).toEqual({ tipo: 'gym', titulo: 'Push Day', quando: 'Hoje, 18:30', hoje: true })
    expect(on('2026-12-27')).toEqual({ tipo: 'gym', titulo: 'Push Day', quando: 'Amanhã', hoje: false })
    expect(on('2026-12-28', '07:00')?.quando).toBe('Segunda, 07:00')
    expect(on('2027-01-01')?.quando).toBe('Sexta')
    expect(on('2027-01-02', '09:00')?.quando).toBe('Sábado, 02/01, 09:00')
  })

  it('tells what was done today apart from what comes next, and leaves the rest days out', () => {
    expect(
      treino({
        '2026-12-25': [{ kind: 'gym', title: 'Ontem', status: 'planned' }],
        '2026-12-26': [
          { kind: 'run', title: 'Corrida - rodagem 8 km', status: 'done', time: '07:00' },
          { kind: 'rest', title: 'Descanso', status: 'planned' },
        ],
        '2026-12-27': [{ kind: 'rest', title: 'Descanso', status: 'planned' }],
        '2026-12-28': [{ kind: 'gym', title: 'Pull Day', status: 'planned' }],
      }),
    ).toEqual({
      proximo: { tipo: 'gym', titulo: 'Pull Day', quando: 'Segunda', hoje: false },
      feitos: [{ tipo: 'run', titulo: 'Rodagem 8 km' }],
    })
  })

  it('puts a workout going on now before anything planned', () => {
    const items: Workout[] = [
      { kind: 'run', title: 'Rodagem', status: 'planned', time: '07:00' },
      { kind: 'gym', title: 'Pull Day', status: 'active' },
    ]
    expect(treino({ [TODAY]: items }).proximo).toEqual({ tipo: 'gym', titulo: 'Pull Day', quando: 'Em andamento', hoje: true })
  })
})

describe('the water', () => {
  it('adds the day up against the goal', () => {
    expect(summary(TODAY, { ...EMPTY, water: [{ ml: 500 }, { ml: 750 }], waterGoalMl: 2500 }).agua).toEqual({
      ml: 1250,
      metaMl: 2500,
      texto: '1,25 L',
      meta: '2,5 L',
    })
  })
})

describe('the page of NoneTask', () => {
  it('keeps what is still open, under what it hangs from', () => {
    const page = [
      bullet('Casa', { order: 0, status: 'done' }),
      bullet('Trocar a lâmpada', { parentId: 'Casa', order: 0, priority: true, marks: ['$'] }),
      bullet('Varrer', { parentId: 'Casa', order: 1, status: 'done' }),
      bullet('Mercado', { order: 1, status: 'done' }),
      bullet('Leite', { parentId: 'Mercado', status: 'done' }),
      bullet('Banco', { order: 2, status: 'migrated' }),
      bullet('Dentista', { order: 3, type: 'event', time: '14:00' }),
      bullet('Reunião', { order: 4, type: 'event', status: 'done' }),
      bullet('Choveu **muito**', { order: 5, type: 'note' }),
      bullet('Ligar', { order: 6, status: 'cancelled' }),
    ]
    expect(tasksOfDay(page)).toEqual({
      abertas: 1,
      feitas: 4,
      linhas: [
        { sinal: 'feita', texto: 'Casa', nivel: 0 },
        { sinal: 'tarefa', marcas: '*$', texto: 'Trocar a lâmpada', nivel: 1 },
        { sinal: 'evento', texto: 'Dentista', hora: '14:00', nivel: 0 },
        { sinal: 'nota', texto: 'Choveu muito', nivel: 0 },
      ],
    })
  })

  it('survives a loop of parents and a page far too long', () => {
    expect(tasksOfDay([bullet('a', { parentId: 'b' }), bullet('b', { parentId: 'a' })]).linhas).toHaveLength(2)
    const long = tasksOfDay(Array.from({ length: 80 }, (_, i) => bullet(`t${i}`, { order: i, text: 'x'.repeat(5000) })))
    expect(long.abertas).toBe(80)
    expect(long.linhas).toHaveLength(30)
    // PhoneBox takes 64 KB a value.
    expect(JSON.stringify(long).length).toBeLessThan(16_000)
  })

  it('shows the text without the symbols of its formatting', () => {
    expect(plainText('**negrito** e *itálico*, __sublinhado__ e _este_')).toBe('negrito e itálico, sublinhado e este')
    expect(plainText('nome_do_arquivo, 2 * 3 * 4 e **aberto')).toBe('nome_do_arquivo, 2 * 3 * 4 e **aberto')
    expect(plainText('**a *b***')).toBe('a b')
  })
})

describe('the repeating bullets', () => {
  const falls = (repeat: Partial<Repeat>, date: string, days: string[], settings = {}) =>
    days.filter((day) => fallsOn({ date, repeat: { every: 'day', from: date, ...repeat } }, day, settings))

  it('fall on the days their rule names, after the first', () => {
    const week = ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26']
    expect(falls({}, '2026-12-22', week)).toEqual(['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'])
    expect(falls({ until: '2026-12-24' }, '2026-12-22', week)).toEqual(['2026-12-23', '2026-12-24'])
    expect(falls({ from: '2026-12-25' }, '2026-12-01', week)).toEqual(['2026-12-25', '2026-12-26'])
    // Natal isn't a workday.
    expect(falls({ every: 'weekdays' }, '2026-12-01', week)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'])
    expect(falls({ every: 'week', days: [0, 6] }, '2026-12-01', week)).toEqual(['2026-12-19', '2026-12-20', '2026-12-26'])
    expect(falls({ every: 'week' }, '2026-12-01', week)).toEqual(['2026-12-22'])
    expect(falls({ every: 'month' }, '2026-01-31', ['2026-02-27', '2026-02-28', '2026-03-30', '2026-03-31'])).toEqual(['2026-02-28', '2026-03-31'])
    expect(falls({ every: 'year' }, '2024-02-29', ['2026-02-28', '2026-03-01', '2028-02-28', '2028-02-29'])).toEqual(['2026-02-28', '2028-02-29'])
  })

  it('move off weekends and holidays when they are set to', () => {
    // 25 December 2026 is a Friday: the 25th's bullet goes to Monday, or back to Thursday.
    const days = ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29']
    expect(falls({ every: 'month', shift: 'next' }, '2026-11-25', days)).toEqual(['2026-12-28'])
    expect(falls({ every: 'month', shift: 'previous' }, '2026-11-25', days)).toEqual(['2026-12-24'])
  })

  it('go by the holidays set in NoneTask', () => {
    for (const day of ['2027-01-01', '2027-02-08', '2027-02-09', '2027-03-26', '2027-05-27', '2027-08-02', '2027-09-20']) expect(isHoliday(day), day).toBe(true)
    for (const day of ['2027-01-04', '2027-02-02', '2027-02-10', '2027-03-28']) expect(isHoliday(day), day).toBe(false)
    const settings = { carnaval: false, state: false, cities: [], own: [{ date: '03-15' }, { date: '2027-06-01' }] }
    for (const day of ['2027-02-08', '2027-05-27', '2027-08-02', '2027-09-20', '2028-06-01']) expect(isHoliday(day, settings), day).toBe(false)
    for (const day of ['2027-03-15', '2028-03-15', '2027-06-01', '2027-12-25']) expect(isHoliday(day, settings), day).toBe(true)
  })

  it('show on the day before any device writes their copy, at the end of the page', () => {
    const daily = (id: string, values: Partial<Bullet> = {}): Bullet =>
      bullet(id, { date: '2026-12-01', repeat: { every: 'day', from: '2026-12-01' }, status: 'done', ...values })
    const page = [bullet('já na página', { order: 4 }), bullet('filha', { order: 9, parentId: 'já na página' }), bullet(`escrita~${TODAY}`, { order: 5 })]
    const sources = [
      daily('zero'),
      daily('escrita'),
      daily('apagada hoje'),
      daily('série apagada', { deleted: true }),
      daily('primeira apagada', { deleted: true, repeat: { every: 'day', from: '2026-12-01', keepsGoing: true } }),
      daily('mudada', { priority: true, time: '08:00', repeat: { every: 'day', from: '2026-12-01', look: { type: 'event', text: 'Mudou', time: '09:00' } } }),
    ]
    const result = withRepeats(TODAY, page, sources, [`escrita~${TODAY}`, `apagada hoje~${TODAY}`])
    expect(result.slice(3).map(({ id, type, text, time, priority, status, order }) => ({ id, type, text, time, priority, status, order }))).toEqual([
      { id: `mudada~${TODAY}`, type: 'event', text: 'Mudou', time: '09:00', priority: undefined, status: 'open', order: 6 },
      { id: `primeira apagada~${TODAY}`, type: 'task', text: 'primeira apagada', time: undefined, priority: undefined, status: 'open', order: 7 },
      { id: `zero~${TODAY}`, type: 'task', text: 'zero', time: undefined, priority: undefined, status: 'open', order: 8 },
    ])
  })
})

describe('the call', () => {
  // 23:30 on the 26th in Brasília, already the 27th in UTC.
  const config = { keyHash: KEY_HASH, now: () => new Date('2026-12-27T02:30:00Z') }
  const get = (headers: Record<string, string> = { 'x-chave': KEY }, method = 'GET') => new Request('https://x.test/functions/v1/phonebox', { method, headers })

  it('answers the day in Brasília', async () => {
    const read = vi.fn(async () => EMPTY)
    const response = await handle(get(), config, read)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(read).toHaveBeenCalledExactlyOnceWith(TODAY)
    expect(await response.json()).toMatchObject({ dia: TODAY, agua: { meta: '3 L' } })
  })

  it('reads nothing without the key', async () => {
    const read = vi.fn(async () => EMPTY)
    for (const headers of [{}, { 'x-chave': '' }, { 'x-chave': 'outra' }, { 'x-chave': KEY_HASH }] as Record<string, string>[]) {
      const response = await handle(get(headers), config, read)
      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ erro: 'Chave inválida' })
    }
    // A secret left empty opens nothing, and one pasted with a line break still works.
    expect((await handle(get(), { ...config, keyHash: ' ' }, read)).status).toBe(401)
    expect(read).not.toHaveBeenCalled()
    expect((await handle(get(), { ...config, keyHash: `${KEY_HASH.toUpperCase()}\n` }, read)).status).toBe(200)
  })

  it('only takes GET, and says when the data can’t be read', async () => {
    expect((await handle(get(undefined, 'POST'), config, async () => EMPTY)).status).toBe(405)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await handle(get(), config, async () => Promise.reject(new Error('o segredo do banco')))
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ erro: 'Não deu para ler os dados agora' })
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })
})

describe('the reads', () => {
  const USER = '00000000-0000-4000-8000-000000000001'

  /** A PostgREST that answers each collection with what is given, and keeps the calls. */
  function database(answers: Record<string, unknown[]>, status = 200) {
    const calls: { url: URL; init?: RequestInit }[] = []
    const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input))
      calls.push({ url, init })
      const table = url.pathname.split('/').pop()
      const collection = url.searchParams.get('collection')?.replace('eq.', '')
      const kind = url.searchParams.has('data->repeat') ? ':repeat' : url.searchParams.get('id')?.startsWith('like.') ? ':copies' : ''
      return Response.json(answers[`${table}/${collection}${kind}`] ?? [], { status })
    }) as typeof fetch
    return { calls, fetcher }
  }

  it('asks only for this user’s rows, only with GET', async () => {
    const { calls, fetcher } = database({})
    expect(await dayReader('https://x.test/', 'sb_secret_x', USER, fetcher)(TODAY)).toEqual({ ...EMPTY, waterGoalMl: undefined, holidays: undefined })
    expect(calls).toHaveLength(9)
    for (const { url, init } of calls) {
      expect(url.origin + url.pathname).toMatch(/^https:\/\/x\.test\/rest\/v1\/(task_)?records$/)
      expect(url.searchParams.getAll('user_id')).toEqual([`eq.${USER}`])
      expect(init?.method ?? 'GET').toBe('GET')
      expect(init?.headers).toEqual({ apikey: 'sb_secret_x' })
    }
  })

  it('asks for the day, its week and the weeks ahead', async () => {
    const { calls, fetcher } = database({})
    await dayReader('https://x.test', 'a.b.c', USER, fetcher)(TODAY)
    const asked = (table: string, collection: string, column: string) =>
      calls.filter(({ url }) => url.pathname.endsWith(`/${table}`) && url.searchParams.get('collection') === `eq.${collection}`).flatMap(({ url }) => url.searchParams.getAll(column))
    expect(asked('records', 'taskAgenda', 'id')).toEqual(['gte.2026-12-26', 'lte.2027-01-23'])
    expect(asked('records', 'waterLogs', 'data->>date')).toEqual(['eq.2026-12-26'])
    expect(asked('records', 'habitLogs', 'data->>date')).toEqual(['gte.2026-12-20'])
    expect(asked('task_records', 'entries', 'data->>date')).toEqual(['eq.2026-12-26'])
    expect(asked('task_records', 'entries', 'id')).toEqual(['like.*~2026-12-26'])
    // A legacy key is a JWT, and goes as the bearer too.
    expect(calls[0].init?.headers).toEqual({ apikey: 'a.b.c', Authorization: 'Bearer a.b.c' })
  })

  it('makes the summary’s data out of the rows', async () => {
    const { fetcher } = database({
      'records/taskAgenda': [{ id: TODAY, items: [{ kind: 'gym', title: 'Push Day', status: 'planned', time: '18:30' }] }],
      'records/waterLogs': [{ ml: 500 }, { ml: 250 }],
      'records/settings': [{ waterGoalMl: 2000 }],
      'records/habits': [{ id: 'h1', data: { name: 'Leitura', kind: 'check', polarity: 'good', startDate: '2026-01-01', archived: 0, order: 0 } }],
      'records/habitLogs': [{ habitId: 'h1', date: TODAY, value: 1, skipped: null }],
      'task_records/entries': [{ id: 't1', data: { type: 'task', text: 'Pagar o boleto', status: 'open', order: 0 }, updated_at: 5, deleted: false }],
      'task_records/entries:copies': [{ id: `r1~${TODAY}` }],
      'task_records/entries:repeat': [
        { id: 'r1', data: { type: 'task', text: 'Regar', status: 'open', order: 0, date: '2026-12-01', repeat: { every: 'day', from: '2026-12-01' } }, updated_at: 1, deleted: false },
        { id: 'r2', data: { type: 'task', text: 'Lixo', status: 'done', order: 0, date: '2026-12-01', repeat: { every: 'weekdays', from: '2026-12-01' } }, updated_at: 1, deleted: false },
        { id: 'r3', data: { type: 'task', text: 'Vitaminas', status: 'done', order: 0, date: '2026-12-01', repeat: { every: 'day', from: '2026-12-01' } }, updated_at: 1, deleted: false },
      ],
      'task_records/settings': [{ holidays: null }],
    })
    expect(summary(TODAY, await dayReader('https://x.test', 'k', USER, fetcher)(TODAY))).toEqual({
      dia: TODAY,
      treino: { proximo: { tipo: 'gym', titulo: 'Push Day', quando: 'Hoje, 18:30', hoje: true }, feitos: [] },
      agua: { ml: 750, metaMl: 2000, texto: '750 ml', meta: '2 L' },
      habitos: { feitos: 1, total: 1, itens: [{ nome: 'Leitura', estado: 'feito' }] },
      tarefas: {
        abertas: 2,
        feitas: 0,
        linhas: [
          { sinal: 'tarefa', texto: 'Pagar o boleto', nivel: 0 },
          { sinal: 'tarefa', texto: 'Vitaminas', nivel: 0 },
        ],
      },
    })
  })

  it('fails when the database does, so the panel keeps what it had', async () => {
    const { fetcher } = database({}, 503)
    await expect(dayReader('https://x.test', 'k', USER, fetcher)(TODAY)).rejects.toThrow('the database answered 503')
  })

  it('finds the project’s secret key', () => {
    const env = (values: Record<string, string>) => (name: string) => values[name]
    expect(secretKey(env({ SUPABASE_SECRET_KEYS: '{"default":"sb_secret_a"}', SUPABASE_SERVICE_ROLE_KEY: 'jwt' }))).toBe('sb_secret_a')
    expect(secretKey(env({ SUPABASE_SECRET_KEYS: '{"outra":"sb_secret_b"}' }))).toBe('sb_secret_b')
    expect(secretKey(env({ SUPABASE_SECRET_KEYS: 'quebrado', SUPABASE_SERVICE_ROLE_KEY: 'jwt' }))).toBe('jwt')
    expect(secretKey(env({}))).toBeUndefined()
  })
})
