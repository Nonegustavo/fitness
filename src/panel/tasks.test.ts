import { describe, expect, it } from 'vitest'
import { bulletMarks, canToggle, dayLines, hideDoneLines, signShape, toggledBullet, type BulletData, type BulletRow } from './tasks'

const row = (id: string, data: Partial<BulletData>, updated_at = 1000): BulletRow => ({
  id,
  data: { type: 'task', text: id, log: 'daily', date: '2026-12-14', status: 'open', order: 0, migrationCount: 0, ...data },
  updated_at,
})

describe('dayLines', () => {
  it('puts each bullet after its parent, children in order', () => {
    const lines = dayLines([row('b', { order: 1 }), row('a', { order: 0 }), row('c', { parentId: 'a', order: 0 }), row('d', { parentId: 'gone', order: 2 })])
    expect(lines.map((line) => `${line.depth}${line.row.id}`)).toEqual(['0a', '1c', '0b', '0d'])
  })
})

describe('hideDoneLines', () => {
  it('leaves done tasks and events off, but keeps a done one with something open under it', () => {
    const lines = dayLines([
      row('a', { order: 0, status: 'done' }),
      row('b', { order: 1 }),
      row('c', { order: 2, type: 'event', status: 'done' }),
      row('d', { order: 3, status: 'done' }),
      row('d1', { parentId: 'd', order: 0 }),
      row('n', { order: 4, type: 'note', status: 'done' }),
    ])
    expect(hideDoneLines(lines).map((line) => line.row.id)).toEqual(['b', 'd', 'd1', 'n'])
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
    expect(canToggle({ type: 'event', status: 'open' })).toBe(true)
    expect(canToggle({ type: 'note', status: 'open' })).toBe(false)
  })
})

describe('signShape', () => {
  it('draws each kind and state as NoneTask does', () => {
    expect(signShape({ type: 'task', status: 'open' })).toBe('task')
    expect(signShape({ type: 'task', status: 'done' })).toBe('done')
    expect(signShape({ type: 'task', status: 'migrated' })).toBe('migrated')
    expect(signShape({ type: 'task', status: 'cancelled' })).toBe('cancelled')
    expect(signShape({ type: 'event', status: 'open' })).toBe('event')
    expect(signShape({ type: 'event', status: 'done' })).toBe('done-event')
    expect(signShape({ type: 'note', status: 'open' })).toBe('note')
  })
})

describe('bulletMarks', () => {
  it('puts * and ! first, then the other signifiers', () => {
    expect(bulletMarks({ priority: true, inspiration: true, marks: ['?', '*'] })).toEqual(['*', '!', '?'])
    expect(bulletMarks({})).toEqual([])
  })
})
