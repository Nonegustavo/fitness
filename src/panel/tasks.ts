/**
 * The day's page of NoneTask (the user's bullet journal, another app on the same Supabase project), as the
 * side handle's panel shows it: read and written straight in NoneTask's table (`task_records`, pushed by
 * `push_task_records`), in the format the NoneTask app itself writes. The rapid logging below is a copy of
 * NoneTask's (src/features/journal/logic.ts there), so a line typed here means the same as there.
 */
import type { DayKey } from '../lib/dates'

export type BulletType = 'task' | 'event' | 'note'
export type BulletStatus = 'open' | 'done' | 'migrated' | 'scheduled' | 'cancelled'

/** What NoneTask keeps in `data` for a bullet (its fields not used here pass through untouched). */
export interface BulletData {
  type: BulletType
  text: string
  log: 'daily' | 'monthly' | 'future'
  date?: DayKey
  month?: string
  status: BulletStatus
  priority?: boolean
  inspiration?: boolean
  time?: string
  parentId?: string
  order: number
  migrationCount: number
  closedAt?: number
  [field: string]: unknown
}

/** A row of `task_records` in the collection `entries`. */
export interface BulletRow {
  id: string
  data: BulletData
  updated_at: number
}

/** What `push_task_records` takes: the newest `updated_at` of a record wins on the server. */
export interface BulletRecord {
  collection: 'entries'
  id: string
  data: BulletData
  updated_at: number
  deleted: boolean
}

/** One line of rapid logging. */
export interface QuickBullet {
  type: BulletType
  text: string
  priority?: boolean
  inspiration?: boolean
  time?: string
}

const SIGNS: Record<string, Partial<QuickBullet>> = {
  '.': { type: 'task' },
  '•': { type: 'task' },
  o: { type: 'event' },
  '○': { type: 'event' },
  '-': { type: 'note' },
  '–': { type: 'note' },
  '—': { type: 'note' },
  '*': { priority: true },
  '!': { inspiration: true },
}

const TIME = /^(\d{1,2})(?::(\d{2})|h(\d{2})?)(?=\s|$)/i

/**
 * Signs at the start (". " tarefa, "o " evento, "- " nota, "* " prioridade, "! " inspiração), then an
 * optional time ("14:30", "9h", "9h30"), then the text. Without a sign, a task.
 */
export function parseQuick(input: string): QuickBullet | undefined {
  let rest = input.trim()
  const entry: QuickBullet = { type: 'task', text: '' }
  let typed = false
  for (;;) {
    const sign = SIGNS[rest[0]]
    if (!sign || (rest.length > 1 && !/\s/.test(rest[1]))) break
    if (sign.type && typed) break
    typed ||= sign.type !== undefined
    Object.assign(entry, sign)
    rest = rest.slice(1).trimStart()
  }
  const time = TIME.exec(rest)
  if (time) {
    const hours = Number(time[1])
    const minutes = Number(time[2] ?? time[3] ?? 0)
    if (hours < 24 && minutes < 60) {
      entry.time = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
      rest = rest.slice(time[0].length).trimStart()
    }
  }
  entry.text = rest
  return entry.text ? entry : undefined
}

/** The sign drawn in front of a bullet, as in NoneTask. */
export function bulletSign(data: Pick<BulletData, 'type' | 'status'>): string {
  if (data.type === 'event') return '○'
  if (data.type === 'note') return '–'
  switch (data.status) {
    case 'done':
      return '×'
    case 'migrated':
      return '>'
    case 'scheduled':
      return '<'
    default:
      return '•'
  }
}

export interface BulletLine {
  row: BulletRow
  depth: number
}

/** The day's bullets in NoneTask's order: each one after its parent, children in their order. */
export function dayLines(rows: BulletRow[]): BulletLine[] {
  const ids = new Set(rows.map((row) => row.id))
  const byOrder = (a: BulletRow, b: BulletRow) => (a.data.order ?? 0) - (b.data.order ?? 0) || a.id.localeCompare(b.id)
  const children = new Map<string | undefined, BulletRow[]>()
  for (const row of rows) {
    const parent = row.data.parentId && ids.has(row.data.parentId) ? row.data.parentId : undefined
    children.set(parent, [...(children.get(parent) ?? []), row])
  }
  const lines: BulletLine[] = []
  const walk = (parent: string | undefined, depth: number) => {
    for (const row of [...(children.get(parent) ?? [])].sort(byOrder)) {
      lines.push({ row, depth })
      if (depth < 20) walk(row.id, depth + 1)
    }
  }
  walk(undefined, 0)
  return lines
}

/** A new bullet at the end of the day's page, as NoneTask adds one. */
export function newBullet(day: DayKey, quick: QuickBullet, rows: BulletRow[], id: string, now: number): BulletRecord {
  const order = rows.filter((row) => !row.data.parentId).reduce((max, row) => Math.max(max, Number(row.data.order) || 0), -1) + 1
  return {
    collection: 'entries',
    id,
    data: {
      type: quick.type,
      text: quick.text,
      log: 'daily',
      date: day,
      status: 'open',
      order,
      migrationCount: 0,
      ...(quick.priority && { priority: true }),
      ...(quick.inspiration && { inspiration: true }),
      ...(quick.time && { time: quick.time }),
    },
    updated_at: now,
    deleted: false,
  }
}

/** Only an open or done task changes with a tap: migrated, scheduled and dropped ones stay as they are. */
export const canToggle = (data: Pick<BulletData, 'type' | 'status'>): boolean =>
  data.type === 'task' && (data.status === 'open' || data.status === 'done')

/** Done ↔ open, as NoneTask's own tap does. The record goes whole, with a newer time than the one read. */
export function toggledBullet(row: BulletRow, now: number): BulletRecord {
  const { closedAt: _closedAt, ...rest } = row.data
  const data: BulletData = row.data.status === 'done' ? { ...rest, status: 'open' } : { ...rest, status: 'done', closedAt: now }
  return { collection: 'entries', id: row.id, data, updated_at: Math.max(now, row.updated_at + 1), deleted: false }
}
