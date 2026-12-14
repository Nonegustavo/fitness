import { describe, expect, it } from 'vitest'
import { bulletSign, canToggle, dayLines, newBullet, parseQuick, toggledBullet, type BulletData, type BulletRow } from './tasks'

const row = (id: string, data: Partial<BulletData>, updated_at = 1000): BulletRow => ({
  id,
  data: { type: 'task', text: id, log: 'daily', date: '2026-12-14', status: 'open', order: 0, migrationCount: 0, ...data },
  updated_at,
})

describe('parseQuick', () => {
  it('reads signs, the time and the text like NoneTask', () => {
    expect(parseQuick('Comprar pão')).toEqual({ type: 'task', text: 'Comprar pão' })
    expect(parseQuick('o 14h30 Dentista')).toEqual({ type: 'event', text: 'Dentista', time: '14:30' })
    expect(parseQuick('* - lembrar')).toEqual({ type: 'note', text: 'lembrar', priority: true })
    expect(parseQuick('9h Reunião')).toEqual({ type: 'task', text: 'Reunião', time: '09:00' })
    expect(parseQuick('-5 kg')).toEqual({ type: 'task', text: '-5 kg' })
    expect(parseQuick('o médico')).toEqual({ type: 'event', text: 'médico' })
    expect(parseQuick('   ')).toBeUndefined()
  })
})

describe('dayLines', () => {
  it('puts each bullet after its parent, children in order', () => {
    const lines = dayLines([row('b', { order: 1 }), row('a', { order: 0 }), row('c', { parentId: 'a', order: 0 }), row('d', { parentId: 'gone', order: 2 })])
    expect(lines.map((line) => `${line.depth}${line.row.id}`)).toEqual(['0a', '1c', '0b', '0d'])
  })
})

describe('newBullet', () => {
  it('goes at the end of the page, open, in NoneTask’s format', () => {
    const record = newBullet('2026-12-14', { type: 'event', text: 'Dentista', time: '14:30' }, [row('a', { order: 3 }), row('c', { parentId: 'a', order: 9 })], 'id-1', 5000)
    expect(record).toEqual({
      collection: 'entries',
      id: 'id-1',
      data: { type: 'event', text: 'Dentista', log: 'daily', date: '2026-12-14', status: 'open', order: 4, migrationCount: 0, time: '14:30' },
      updated_at: 5000,
      deleted: false,
    })
  })
})

describe('toggledBullet', () => {
  it('marks a task done, and open again', () => {
    const done = toggledBullet(row('a', { extra: 'kept' }), 5000)
    expect(done.data).toMatchObject({ status: 'done', closedAt: 5000, extra: 'kept' })
    expect(done.updated_at).toBe(5000)
    const open = toggledBullet({ id: 'a', data: done.data, updated_at: 9000 }, 5000)
    expect(open.data.status).toBe('open')
    expect(open.data).not.toHaveProperty('closedAt')
    // Never older than what was read: the server keeps the newest.
    expect(open.updated_at).toBe(9001)
  })

  it('only open or done tasks change', () => {
    expect(canToggle({ type: 'task', status: 'open' })).toBe(true)
    expect(canToggle({ type: 'task', status: 'migrated' })).toBe(false)
    expect(canToggle({ type: 'event', status: 'open' })).toBe(false)
    expect(bulletSign({ type: 'task', status: 'done' })).toBe('×')
  })
})
