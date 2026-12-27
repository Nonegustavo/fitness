import { describe, expect, it, vi } from 'vitest'
import { dayReader } from '../phonebox/supabase.ts'
import { database } from './database.ts'
import type { Mark, Place, Row } from './marks.ts'
import { handle, type PanelDay } from './painel.ts'
import { markStore, moreReader } from './supabase.ts'

const KEY = 'chave-de-teste'
// SHA-256 of KEY.
const KEY_HASH = 'f957e85f6eccfd653d8e8d7e20513a49ae07a34423d8d991b12b03d27a479318'
const USER = '00000000-0000-4000-8000-000000000001'
const TODAY = '2026-12-26'
/** 20:00 of that day in Brasília. */
const NOW = Date.parse('2026-12-26T23:00:00Z')
const MINUTE = 60_000
const GLASS = '3f0c1d2e-0000-4000-8000-00000000000a'

const entry = (id: string): Place => ({ table: 'task_records', collection: 'entries', id })
const record = (collection: string, id: string): Place => ({ table: 'records', collection, id })
const task = (values: Row['data'] = {}): Row['data'] => ({ type: 'task', text: 'Pagar o boleto', log: 'daily', date: TODAY, status: 'open', order: 0, migrationCount: 0, ...values })

function setup(now = NOW) {
  const base = database(USER)
  const reader = dayReader('https://x.test', 'k', USER, base.fetcher)
  const store = markStore('https://x.test', 'k', USER, base.fetcher)
  const more = moreReader('https://x.test', 'k', USER, base.fetcher)
  const call = (init: RequestInit = {}, asked = '') =>
    handle(new Request(`https://x.test/functions/v1/painel${asked}`, { headers: { 'x-chave': KEY }, ...init }), { keyHash: KEY_HASH, now: () => new Date(now) }, reader, store, more)
  /** The day with what was asked for. */
  const ask = async (asked: string): Promise<PanelDay> => (await (await call({}, asked)).json()) as PanelDay
  /** What the day says after these marks. */
  const mark = async (...marcas: (Mark | Record<string, unknown>)[]): Promise<PanelDay> => {
    const response = await call({ method: 'POST', body: JSON.stringify({ marcas }) })
    expect(response.status).toBe(200)
    return (await response.json()) as PanelDay
  }
  const writes = () => base.calls.filter((each) => !each.startsWith('GET'))
  return { ...base, base, call, ask, mark, writes }
}

describe('the day', () => {
  it('comes with what it takes to mark it, and the week', async () => {
    const { put, call } = setup()
    put(entry('t1'), task({ marks: ['$'] }))
    put(entry('t2'), task({ text: 'Mercado', status: 'done', closedAt: 5, order: 1 }))
    put(entry('t3'), task({ text: 'Dentista', type: 'event', status: 'done', order: 2 }))
    put(entry('t4'), task({ text: 'Mudou de dia', status: 'migrated', order: 3 }))
    put(entry('r1'), task({ text: 'Regar', date: '2026-12-01', repeat: { every: 'day', from: '2026-12-01' } }))
    put(record('habits', 'h1'), { name: 'Copos', kind: 'count', target: 8, unit: 'copos', polarity: 'good', startDate: '2026-01-01', order: 0 })
    put(record('habitLogs', `h1:${TODAY}`), { habitId: 'h1', date: TODAY, value: 3 })
    put(record('waterLogs', GLASS), { date: TODAY, time: NOW, ml: 500 })
    put(record('taskAgenda', TODAY), { items: [{ kind: 'run', title: 'Corrida - rodagem', status: 'done', time: '07:00' }, { kind: 'gym', title: 'Pull Day', status: 'missed' }] })
    put(record('taskAgenda', '2026-12-28'), { items: [{ kind: 'gym', title: 'Push Day', status: 'planned', time: '18:30' }, { kind: 'rest', title: 'Descanso', status: 'planned' }] })
    const response = await call()
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({
      dia: TODAY,
      treino: {
        proximo: { tipo: 'gym', titulo: 'Push Day', quando: 'Segunda, 18:30', hoje: false },
        feitos: [{ tipo: 'run', titulo: 'Rodagem' }],
        semana: [
          { dia: '2026-12-26', itens: [{ tipo: 'run', titulo: 'Rodagem', hora: '07:00', feito: true }] },
          { dia: '2026-12-27', itens: [] },
          { dia: '2026-12-28', itens: [{ tipo: 'gym', titulo: 'Push Day', hora: '18:30' }] },
          ...['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'].map((dia) => ({ dia, itens: [] })),
        ],
      },
      agua: { ml: 500, metaMl: 3000, texto: '500 ml', meta: '3 L' },
      habitos: { feitos: 0, total: 1, itens: [{ nome: 'Copos', estado: 'aberto', detalhe: '3/8 copos', id: 'h1', valor: 3 }] },
      tarefas: {
        abertas: 2,
        feitas: 1,
        linhas: [
          { sinal: 'tarefa', marcas: '$', texto: 'Pagar o boleto', nivel: 0, id: 't1' },
          { sinal: 'feita', texto: 'Mercado', nivel: 0, id: 't2' },
          { sinal: 'evento-feito', texto: 'Dentista', nivel: 0, id: 't3' },
          { sinal: 'tarefa', texto: 'Regar', nivel: 0, id: `r1~${TODAY}` },
        ],
      },
    })
  })
})

describe('"Agora"', () => {
  const app = 'https://nonegustavo.github.io/fitness/#'

  it('comes when it is asked for, the most urgent first', async () => {
    // 20:00 of a Saturday.
    const { put, ask, calls } = setup()
    put(record('workoutSessions', 's1'), { name: 'Pull Day', startedAt: NOW - 90 * MINUTE, date: TODAY })
    put(record('workoutSessions', 's0'), { name: 'Push Day', startedAt: 5, endedAt: 6, date: TODAY })
    put(record('activities', 'a1'), { sport: 'running', subSport: 'trail', date: TODAY, startTime: Date.parse('2026-12-26T12:00:00Z'), elapsedSec: 3600 })
    put(record('foodLogs', 'f1'), { date: '2026-12-25', meal: 'dinner', nutrients: { kcal: 700 } })
    put(record('foodLogs', 'f2'), { date: '2026-12-10', meal: 'breakfast', nutrients: { kcal: 300 } })
    put(record('waterLogs', GLASS), { date: TODAY, time: NOW, ml: 1500 })
    put(record('waterContainers', 'c1'), { name: 'Copo', ml: 710, favorite: 1, order: 1 })
    put(record('waterContainers', 'c2'), { name: 'Xícara', ml: 200, order: 0 })
    put(record('habits', 'h1'), { name: 'Leitura', kind: 'check', polarity: 'good', startDate: '2026-01-01', archived: 0, order: 0 })
    put(record('settings', 'settings'), { smartReminders: { dinner: '19:30' }, nutrition: { normal: {} }, weightGoal: {} })
    put(record('taskAgenda', '2026-12-28'), { items: [{ kind: 'gym', title: 'Push Day', status: 'planned', time: '18:30' }] })
    const { agora, mes } = await ask('?agora=1')
    expect(agora).toEqual([
      { sobre: 'treino', tipo: 'gym', quando: 'Agora', titulo: 'Pull Day em andamento', detalhe: 'Continue de onde parou', botao: { texto: 'Continuar', abre: `${app}/treinos/sessao/s1` } },
      { sobre: 'corrida', quando: 'Agora', titulo: 'Como foi a corrida?', detalhe: 'Corrida em trilha · comentário e esforço para o treinador', botao: { texto: 'Comentar', abre: `${app}/treinos/atividades/a1?comentar=1` } },
      { sobre: 'refeicao', quando: 'Agora', titulo: 'Registrar o jantar', detalhe: 'Nada registrado ainda', botao: { texto: 'Adicionar', abre: `${app}/alimentacao/adicionar?refeicao=dinner&data=${TODAY}` } },
      { sobre: 'agua', quando: 'Agora', titulo: 'Água abaixo do ritmo', detalhe: '1,5 L de 3 L; a esta hora seriam 2,6 L', botao: { texto: '710 ml', ml: 710 } },
      { sobre: 'habitos', quando: 'Agora', titulo: 'Falta 1 hábito: Leitura', detalhe: 'Ainda dá tempo hoje', botao: { texto: 'Marcar', abre: `${app}/habitos` } },
      { sobre: 'treino', tipo: 'gym', quando: 'Próximo treino', titulo: 'Segunda-feira: Push Day às 18:30', botao: { texto: 'Detalhes', abre: `${app}/calendario?dia=2026-12-28` } },
    ])
    expect(mes).toBeUndefined()

    // Without asking, none of it is read.
    calls.length = 0
    expect(await ask('')).not.toHaveProperty('agora')
    expect(calls.filter((each) => /activities|journal|workoutSessions|weights/.test(each))).toEqual([])
  })

  it('says so when nothing is left', async () => {
    const { put, ask } = setup()
    put(record('waterLogs', GLASS), { date: TODAY, time: NOW, ml: 3000 })
    expect((await ask('?agora=1')).agora).toEqual([])
  })

  it('brings the week’s new targets up on Sunday, from the four weeks before', async () => {
    // 20:00 of the next day.
    const { put, ask, calls } = setup(NOW + 24 * 60 * MINUTE)
    const day = (back: number) => new Date(NOW - back * 24 * 60 * MINUTE).toISOString().slice(0, 10)
    for (let back = 0; back < 28; back++) {
      for (const meal of ['lunch', 'snack']) put(record('foodLogs', `${meal}${back}`), { date: day(back), meal, nutrients: { kcal: 1150, protein: 70 } })
      put(record('weights', `w${back}`), { date: day(back), time: NOW - back * 24 * 60 * MINUTE, weightKg: 80 })
    }
    put(record('waterLogs', GLASS), { date: '2026-12-27', time: NOW, ml: 3000 })
    const settings = { nutrition: { normal: { kcal: 2300, protein: 150, carbs: 268, fat: 70 } }, weightGoal: { targetKg: 75, kgPerWeek: -0.2 } }
    put(record('settings', 'settings'), settings)
    // 2,300 kcal a day kept the weight: 200 g less a week take 220 kcal a day.
    expect((await ask('?agora=1')).agora).toEqual([
      { sobre: 'metas', quando: 'Agora', titulo: 'Revisar as metas da semana', detalhe: 'Proposta: 2.080 kcal por dia (−220), pelo seu gasto e a meta de peso', botao: { texto: 'Revisar', abre: `${app}/alimentacao` } },
    ])
    // Answered, it isn't made again.
    calls.length = 0
    put(record('settings', 'settings'), { ...settings, goalCheckIn: { week: '2026-12-27', status: 'dismissed' } })
    expect((await ask('?agora=1')).agora).toEqual([])
    expect(calls.filter((each) => each === 'GET records/foodLogs')).toHaveLength(1)
  })
})

describe('a month of the calendar', () => {
  it('has whole weeks, a dot for each bullet and what is on the page', async () => {
    const { put, ask } = setup()
    put(entry('t1'), task({ marks: ['$'], time: '09:00' }))
    put(entry('t2'), task({ text: 'Foi para **janeiro**', status: 'migrated', date: '2026-12-10' }))
    put(entry('t3'), task({ text: 'Embaixo dela', type: 'note', parentId: 't2', date: '2026-12-10' }))
    put(entry('t4'), task({ text: 'Fora do calendário', date: '2026-12-10', offCalendar: true, order: 1 }))
    put(entry('t5'), task({ text: 'Apagada', date: '2026-12-10' }), 1, true)
    put(entry('t6'), task({ text: 'Do mês', log: 'monthly', date: undefined, month: '2026-12' }))
    put(entry('t7'), task({ text: 'Ano novo', type: 'event', date: '2027-01-02' }))
    put(entry('t8'), task({ text: 'Fora das semanas', date: '2027-01-03' }))
    // Every day since the 25th. The one of the 27th is written, the one of the 28th was deleted there.
    put(entry('r1'), task({ text: 'Regar', date: '2026-12-25', status: 'done', repeat: { every: 'day', from: '2026-12-25' } }))
    put(entry('r1~2026-12-27'), task({ text: 'Regar', date: '2026-12-27', seriesId: 'r1' }))
    put(entry('r1~2026-12-28'), task({ text: 'Regar', date: '2026-12-28', seriesId: 'r1' }), 1, true)
    put(entry('r2'), task({ text: 'Quieta', date: '2026-12-25', repeat: { every: 'day', from: '2026-12-25', until: '2026-12-29' }, offCalendar: true }))

    const { mes } = await ask('?mes=2026-12')
    expect(mes).toMatchObject({ mes: '2026-12', abre: 'https://nonegustavo.github.io/nonetask/#/?dia=' })
    const days = new Map(mes!.dias.map(({ dia, ...rest }) => [dia, rest]))
    expect([mes!.dias.length, mes!.dias[0].dia, mes!.dias.at(-1)!.dia]).toEqual([35, '2026-11-29', '2027-01-02'])
    expect(days.get('2026-12-10')).toEqual({
      pontos: 2,
      linhas: [
        { sinal: 'migrada', texto: 'Foi para janeiro', nivel: 0, id: 't2' },
        { sinal: 'nota', texto: 'Embaixo dela', nivel: 1, id: 't3' },
        { sinal: 'tarefa', texto: 'Fora do calendário', nivel: 0, id: 't4' },
      ],
    })
    // Today's copies are on the page already, and count. The ones ahead are on the page, and don't: as in the app.
    const said = (day: string) => [days.get(day)!.pontos, ...days.get(day)!.linhas.map(({ texto }) => texto)]
    expect(said(TODAY)).toEqual([2, 'Pagar o boleto', 'Regar', 'Quieta'])
    expect(said('2026-12-25')).toEqual([1, 'Regar', 'Quieta'])
    expect(said('2026-12-27')).toEqual([1, 'Regar', 'Quieta'])
    expect(said('2026-12-28')).toEqual([0, 'Quieta'])
    expect(said('2026-12-30')).toEqual([0, 'Regar'])
    expect(said('2027-01-02')).toEqual([1, 'Ano novo', 'Regar'])
    expect(days.get(TODAY)!.linhas[0]).toEqual({ sinal: 'tarefa', marcas: '$', texto: 'Pagar o boleto', hora: '09:00', nivel: 0, id: 't1' })

    // Another month, long gone: nothing repeats on it by now.
    const old = (await ask('?mes=2026-02')).mes!
    expect([old.dias.length, old.dias[0].dia, old.dias.at(-1)!.dia, old.dias.flatMap(({ linhas }) => linhas)]).toEqual([28, '2026-02-01', '2026-02-28', []])
  })

  it('has to be a month', async () => {
    const { call, calls } = setup()
    for (const month of ['', '2026-13', '2026-1', '2026-12-01', 'dezembro']) expect((await call({}, `?mes=${month}`)).status, month).toBe(400)
    expect(calls).toEqual([])
  })
})

describe('a task', () => {
  it('is done and open again, as the app leaves it', async () => {
    const { put, get, mark, writes } = setup()
    put(entry('t1'), task({ priority: true, attach: [{ kind: 'link', url: 'https://x.test' }] }), NOW - 5 * MINUTE)
    const day = await mark({ tipo: 'tarefa', id: 't1', feito: true, em: NOW - 1000 })
    expect(day.tarefas).toMatchObject({ abertas: 0, feitas: 1, linhas: [{ id: 't1', sinal: 'feita' }] })
    const done = { ...task({ priority: true, attach: [{ kind: 'link', url: 'https://x.test' }], status: 'done' }), closedAt: NOW - 1000 }
    expect(get(entry('t1'))).toEqual({ data: done, updated_at: NOW - 1000, deleted: false })

    // Heard again, it is as it was.
    await mark({ tipo: 'tarefa', id: 't1', feito: true, em: NOW - 1000 })
    expect(writes()).toHaveLength(1)

    await mark({ tipo: 'tarefa', id: 't1', feito: false, em: NOW })
    const { closedAt: _closedAt, ...open } = done
    expect(get(entry('t1'))).toEqual({ data: { ...open, status: 'open' }, updated_at: NOW, deleted: false })
  })

  it('stays as the app left it after the mark, or when it isn’t there to be done', async () => {
    const { put, get, mark, writes } = setup()
    const away: Record<string, [Row['data'], number?, boolean?]> = {
      depois: [task({ text: 'Mudei o texto' }), NOW - MINUTE],
      cancelada: [task({ status: 'cancelled' })],
      mudou: [task({ status: 'migrated' })],
      apagada: [task(), 1, true],
      evento: [task({ type: 'event' })],
      nota: [task({ type: 'note' })],
    }
    for (const [id, row] of Object.entries(away)) put(entry(id), ...row)
    const before = Object.keys(away).map((id) => get(entry(id)))
    await mark(...[...Object.keys(away), 'nunca existiu'].map((id) => ({ tipo: 'tarefa', id, feito: true, em: NOW - 5 * MINUTE })))
    expect(Object.keys(away).map((id) => get(entry(id)))).toEqual(before)
    expect(writes()).toEqual([])
  })

  it('that was written by a clock a little ahead is still marked, with a newer time', async () => {
    const { put, get, mark } = setup()
    put(entry('t1'), task(), NOW + 10_000)
    await mark({ tipo: 'tarefa', id: 't1', feito: true, em: NOW })
    expect(get(entry('t1'))).toMatchObject({ data: { status: 'done', closedAt: NOW }, updated_at: NOW + 10_001 })
  })
})

describe('a repeating task no device has written yet', () => {
  const series = (values: Row['data'] = {}) => task({ text: 'Regar', date: '2026-12-01', status: 'done', closedAt: 9, attach: [], priority: true, repeat: { every: 'day', from: '2026-12-01' }, ...values })

  it('is written whole, as the app would, and done', async () => {
    const { put, get, mark } = setup()
    put(entry('t1'), task({ order: 6 }))
    put(entry('t2'), task({ order: 9, parentId: 't1' }))
    put(entry('r1'), series({ time: '08:00', note: { id: 'n', title: 'N' }, remindBefore: 0, offCalendar: true, marks: ['$'] }))
    const day = await mark({ tipo: 'tarefa', id: `r1~${TODAY}`, feito: true, em: NOW })
    expect(get(entry(`r1~${TODAY}`))).toEqual({
      data: {
        type: 'task', text: 'Regar', priority: true, marks: ['$'], time: '08:00', note: { id: 'n', title: 'N' }, offCalendar: true, remindBefore: 0,
        log: 'daily', date: TODAY, status: 'done', closedAt: NOW, order: 7, migrationCount: 0, seriesId: 'r1',
      },
      updated_at: NOW,
      deleted: false,
    })
    expect(day.tarefas.linhas.at(-1)).toMatchObject({ id: `r1~${TODAY}`, sinal: 'feita' })
    // And open again, now as any other.
    await mark({ tipo: 'tarefa', id: `r1~${TODAY}`, feito: false, em: NOW })
    expect(get(entry(`r1~${TODAY}`))?.data).toMatchObject({ status: 'open', order: 7 })
  })

  it('says what the series says now, also after its first bullet was deleted alone', async () => {
    const { put, get, mark } = setup()
    put(entry('r1'), series({ time: '08:00', repeat: { every: 'day', from: '2026-12-01', keepsGoing: true, look: { type: 'task', text: 'Regar as duas', marks: ['!'] } } }), 1, true)
    await mark({ tipo: 'tarefa', id: `r1~${TODAY}`, feito: true, em: NOW })
    expect(get(entry(`r1~${TODAY}`))?.data).toEqual({ type: 'task', text: 'Regar as duas', marks: ['!'], log: 'daily', date: TODAY, status: 'done', closedAt: NOW, order: 0, migrationCount: 0, seriesId: 'r1' })
  })

  it('is left alone when the series doesn’t have it', async () => {
    const { put, mark, writes } = setup()
    put(entry('parou'), series({ repeat: { every: 'day', from: '2026-12-01', until: '2026-12-20' } }))
    put(entry('apagada'), series(), 1, true)
    put(entry('evento'), series({ type: 'event' }))
    put(entry('não repete'), task())
    // 26 December 2026 is a Saturday, and the user set the day before as a holiday of their own.
    put(entry('útil'), series({ repeat: { every: 'weekdays', from: '2026-12-01' } }))
    put(entry('dia 24'), series({ date: '2026-11-24', repeat: { every: 'month', from: '2026-11-24', shift: 'previous' } }))
    put({ table: 'task_records', collection: 'settings', id: 'settings' }, { holidays: { own: [{ date: '2026-12-24' }] } })
    await mark(
      ...['parou', 'apagada', 'evento', 'não repete', 'útil', 'sumiu'].map((id) => ({ tipo: 'tarefa', id: `${id}~${TODAY}`, feito: true, em: NOW })),
      { tipo: 'tarefa', id: 'dia 24~2026-12-24', feito: true, em: NOW },
      { tipo: 'tarefa', id: 'útil~2026-13-45', feito: true, em: NOW },
      { tipo: 'tarefa', id: `útil~${TODAY}`, feito: false, em: NOW },
    )
    expect(writes()).toEqual([])
  })
})

describe('a habit', () => {
  const habit = (values: Row['data'] = {}): Row['data'] => ({ name: 'Leitura', kind: 'check', polarity: 'good', startDate: '2026-01-01', archived: 0, order: 0, ...values })
  const log = (id: string) => record('habitLogs', `${id}:${TODAY}`)
  const of = (id: string, feito: boolean, more = {}): Mark => ({ tipo: 'habito', id, dia: TODAY, feito, em: NOW, ...more })

  it('is done and undone, and a skip is taken back', async () => {
    const { put, get, mark, writes } = setup()
    put(record('habits', 'h1'), habit())
    put(record('habits', 'h2'), habit())
    put(log('h2'), { habitId: 'h2', date: TODAY, value: 0, skipped: 1, note: 'Chuva' })
    const day = await mark(of('h1', true), of('h2', true))
    expect(day.habitos).toMatchObject({ feitos: 2, itens: [{ id: 'h1', estado: 'feito', valor: 1 }, { id: 'h2', estado: 'feito' }] })
    expect(get(log('h1'))).toEqual({ data: { habitId: 'h1', date: TODAY, value: 1 }, updated_at: NOW, deleted: false })
    expect(get(log('h2'))).toEqual({ data: { habitId: 'h2', date: TODAY, value: 1 }, updated_at: NOW, deleted: false })
    await mark(of('h1', true))
    expect(writes()).toHaveLength(2)
    await mark(of('h1', false))
    expect(get(log('h1'))).toEqual({ data: { habitId: 'h1', date: TODAY, value: 0 }, updated_at: NOW + 1, deleted: false })
  })

  it('that counts goes to its goal, and gives back what there was', async () => {
    const { put, get, mark, writes } = setup()
    put(record('habits', 'h1'), habit({ kind: 'count', target: 8 }))
    put(log('h1'), { habitId: 'h1', date: TODAY, value: 3 })
    const value = () => get(log('h1'))?.data.value
    await mark(of('h1', true))
    expect(value()).toBe(8)
    await mark(of('h1', false, { valor: 3 }))
    expect(value()).toBe(3)
    // It isn't done already: nothing to undo.
    await mark(of('h1', false))
    expect([value(), writes().length]).toEqual([3, 2])
    // More than the goal stays, and what makes no sense to give back is nothing.
    put(log('h1'), { habitId: 'h1', date: TODAY, value: 11, skipped: 1 })
    await mark(of('h1', true))
    expect(value()).toBe(11)
    await mark(of('h1', false, { valor: 9 }))
    expect(value()).toBe(0)
  })

  it('that is gone, or was logged later in the app, stays as it is', async () => {
    const { put, mark, writes } = setup()
    put(record('habits', 'apagado'), habit(), 1, true)
    put(record('habits', 'h1'), habit())
    put(log('h1'), { habitId: 'h1', date: TODAY, value: 0 }, NOW)
    await mark(of('apagado', true), of('nunca', true), of('h1', true, { em: NOW - MINUTE }), of('h1', true, { dia: '2026-12-27' }), of('h1', true, { dia: 'hoje' }))
    expect(writes()).toEqual([])
  })
})

describe('a glass of water', () => {
  const glass = (more = {}): Mark => ({ tipo: 'agua', id: GLASS, ml: 250, hora: NOW - 1000, desfeito: false, em: NOW - 1000, ...more })

  it('is logged once, however many times it is heard, and goes away', async () => {
    const { get, mark, writes } = setup()
    expect((await mark(glass())).agua.ml).toBe(250)
    expect((await mark(glass())).agua.ml).toBe(250)
    expect(get(record('waterLogs', GLASS))).toEqual({ data: { date: TODAY, time: NOW - 1000, ml: 250 }, updated_at: NOW - 1000, deleted: false })
    expect((await mark(glass({ desfeito: true, em: NOW }))).agua.ml).toBe(0)
    expect(get(record('waterLogs', GLASS))).toMatchObject({ updated_at: NOW, deleted: true })
    // Heard late, the first one doesn't bring it back.
    expect((await mark(glass())).agua.ml).toBe(0)
    expect(writes()).toHaveLength(2)
  })

  it('taken back before it got here doesn’t come later', async () => {
    const { get, mark } = setup()
    expect((await mark(glass({ desfeito: true, em: NOW }))).agua.ml).toBe(0)
    expect((await mark(glass())).agua.ml).toBe(0)
    expect(get(record('waterLogs', GLASS))).toEqual({ data: { date: TODAY, time: NOW - 1000, ml: 250 }, updated_at: NOW, deleted: true })
  })

  it('goes on the day it was drunk', async () => {
    const { get, mark } = setup()
    const at = Date.parse('2026-12-26T02:59:00Z') // 23:59 of the day before
    await mark(glass({ hora: at, em: at }))
    expect(get(record('waterLogs', GLASS))?.data).toEqual({ date: '2026-12-25', time: at, ml: 250 })
  })

  it('has to make sense', async () => {
    const { mark, writes } = setup()
    const wrong = [{ ml: 0 }, { ml: 5001 }, { ml: '250' }, { id: 'w1' }, { hora: NaN }, { em: NOW - 8 * 86_400_000 }, { desfeito: undefined }, { tipo: 'chá' }]
    expect((await mark(...wrong.map((each) => ({ ...glass(), ...each })), null as never)).agua.ml).toBe(0)
    expect(writes()).toEqual([])
  })
})

describe('the call', () => {
  const marks = (count: number) => JSON.stringify({ marcas: Array.from({ length: count }, () => ({ tipo: 'tarefa', id: 't1', feito: true, em: NOW })) })

  it('needs the key, and does nothing without it', async () => {
    const { call, calls } = setup()
    for (const headers of [{}, { 'x-chave': 'outra' }, { 'x-chave': KEY_HASH }] as Record<string, string>[]) {
      expect((await call({ headers })).status).toBe(401)
      expect((await call({ method: 'POST', headers, body: marks(1) })).status).toBe(401)
    }
    expect((await call({ method: 'DELETE' })).status).toBe(405)
    expect(calls).toEqual([])
  })

  it('says when it doesn’t understand', async () => {
    const { call, calls } = setup()
    for (const body of ['', 'oi', '[]', '{}', '{"marcas":{}}', marks(101)]) expect((await call({ method: 'POST', body })).status, body.slice(0, 20)).toBe(400)
    expect(calls).toEqual([])
    expect((await call({ method: 'POST', body: marks(100) })).status).toBe(200)
  })

  it('looks again when a device writes the same record at the same moment', async () => {
    const { base, put, get, mark } = setup()
    put(entry('t1'), task(), 5)
    base.meanwhile = () => {
      base.meanwhile = undefined
      put(entry('t1'), task({ text: 'Outro texto' }), 6)
    }
    await mark({ tipo: 'tarefa', id: 't1', feito: true, em: NOW })
    expect(get(entry('t1'))).toMatchObject({ data: { text: 'Outro texto', status: 'done' }, updated_at: NOW })
    // The same for one that wasn't there.
    base.meanwhile = () => {
      base.meanwhile = undefined
      put(record('habitLogs', `h1:${TODAY}`), { habitId: 'h1', date: TODAY, value: 1 }, NOW)
    }
    put(record('habits', 'h1'), { name: 'Copos', kind: 'count', target: 2, polarity: 'good', startDate: '2026-01-01' })
    await mark({ tipo: 'habito', id: 'h1', dia: TODAY, feito: true, em: NOW })
    expect(get(record('habitLogs', `h1:${TODAY}`))).toMatchObject({ data: { value: 2 }, updated_at: NOW + 1 })
  })

  it('asks for the marks again when the database fails, without saying why', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { base, put, call } = setup()
    put(entry('t1'), task(), 5)
    let at = 5
    base.meanwhile = () => put(entry('t1'), task(), ++at)
    for (const fail of [() => {}, () => (base.broken = 503)]) {
      fail()
      const response = await call({ method: 'POST', body: marks(1) })
      expect(response.status).toBe(500)
      expect(await response.json()).toEqual({ erro: 'Não deu para falar com o banco agora' })
    }
    expect(log).toHaveBeenCalledTimes(2)
    log.mockRestore()
  })
})
