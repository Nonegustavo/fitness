import { describe, expect, it } from 'vitest'
import { dayTime } from '../../lib/dates'
import type { AgendaItem } from './agenda'
import { AGENDA_COLLECTION, agendaDays, changedDays } from './share'

const item = (key: string, date: string, time?: string): AgendaItem => ({
  key,
  date,
  kind: 'run',
  title: `Corrida ${key}`,
  status: 'planned',
  ...(time && { time: dayTime(date, time) }),
})

describe('agendaDays', () => {
  it('lists every day of the range, the empty ones too, with times as on the clock', () => {
    const days = agendaDays([item('a', '2026-12-14', '07:05'), item('b', '2026-12-14'), item('c', '2026-12-20')], '2026-12-13', '2026-12-15')
    expect([...days.keys()]).toEqual(['2026-12-13', '2026-12-14', '2026-12-15'])
    expect(days.get('2026-12-13')).toEqual([])
    expect(days.get('2026-12-14')).toEqual([
      { key: 'a', kind: 'run', title: 'Corrida a', status: 'planned', time: '07:05' },
      { key: 'b', kind: 'run', title: 'Corrida b', status: 'planned' },
    ])
  })
})

describe('changedDays', () => {
  it('sends only the days that changed since the last publish', () => {
    const days = agendaDays([item('a', '2026-12-14')], '2026-12-13', '2026-12-14')
    const first = changedDays(days, {}, 100)
    expect(first.records.map((record) => record.id)).toEqual(['2026-12-13', '2026-12-14'])
    expect(first.records[1]).toEqual({
      collection: AGENDA_COLLECTION,
      id: '2026-12-14',
      data: { date: '2026-12-14', items: [{ key: 'a', kind: 'run', title: 'Corrida a', status: 'planned' }], builtAt: 100 },
      updated_at: 100,
      deleted: false,
    })
    expect(changedDays(days, first.published, 200).records).toEqual([])

    const done = agendaDays([{ ...item('a', '2026-12-14'), status: 'done' }], '2026-12-13', '2026-12-14')
    expect(changedDays(done, first.published, 300).records.map((record) => record.id)).toEqual(['2026-12-14'])
  })

  it('forgets the days that left the range', () => {
    const days = agendaDays([], '2026-12-14', '2026-12-14')
    expect(Object.keys(changedDays(days, { '2026-12-01': '[]' }, 1).published)).toEqual(['2026-12-14'])
  })
})
