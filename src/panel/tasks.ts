/**
 * The day's page of NoneTask (the user's bullet journal, another app on the same Supabase project), as the
 * side handle's panel shows it: read straight from NoneTask's table (`task_records`), and a task checked
 * off here is pushed back by `push_task_records`, in the format the NoneTask app itself writes. New
 * bullets are added in NoneTask itself.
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
  /** The signifiers other than * and ! (NoneTask's own and the ones added in its Ajustes). */
  marks?: string[]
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

/**
 * How a bullet's sign looks, as in NoneTask (src/features/journal/Sign.tsx there): the kind and what
 * became of it.
 */
export type SignShape = 'task' | 'done' | 'migrated' | 'scheduled' | 'cancelled' | 'event' | 'done-event' | 'note'

export function signShape(data: Pick<BulletData, 'type' | 'status'>): SignShape {
  if (data.type === 'note') return 'note'
  if (data.type === 'event') return data.status === 'done' ? 'done-event' : 'event'
  switch (data.status) {
    case 'done':
    case 'migrated':
    case 'scheduled':
    case 'cancelled':
      return data.status
    default:
      return 'task'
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

/** Only an open or done task or event changes with a tap: migrated, scheduled and dropped ones stay as they are. */
export const canToggle = (data: Pick<BulletData, 'type' | 'status'>): boolean =>
  data.type !== 'note' && (data.status === 'open' || data.status === 'done')

/**
 * The lines left when done bullets are hidden, as NoneTask hides them: a done task or event goes, unless
 * something under it still shows.
 */
export function hideDoneLines(lines: BulletLine[]): BulletLine[] {
  const shown = new Array<boolean>(lines.length)
  for (let i = lines.length - 1; i >= 0; i--) {
    const { row, depth } = lines[i]
    if (!(row.data.status === 'done' && row.data.type !== 'note')) {
      shown[i] = true
      continue
    }
    let below = false
    for (let j = i + 1; j < lines.length && lines[j].depth > depth; j++) below ||= shown[j]
    shown[i] = below
  }
  return lines.filter((_, i) => shown[i])
}

/** Done ↔ open, as NoneTask's own tap does. The record goes whole, with a newer time than the one read. */
export function toggledBullet(row: BulletRow, now: number): BulletRecord {
  const { closedAt: _closedAt, ...rest } = row.data
  const data: BulletData = row.data.status === 'done' ? { ...rest, status: 'open' } : { ...rest, status: 'done', closedAt: now }
  return { collection: 'entries', id: row.id, data, updated_at: Math.max(now, row.updated_at + 1), deleted: false }
}

/** The signifiers written before a bullet's sign, in NoneTask's order: *, !, then the others. */
export function bulletMarks(data: Pick<BulletData, 'priority' | 'inspiration' | 'marks'>): string[] {
  const others = Array.isArray(data.marks) ? data.marks.filter((mark): mark is string => typeof mark === 'string' && mark !== '*' && mark !== '!') : []
  return [...(data.priority ? ['*'] : []), ...(data.inspiration ? ['!'] : []), ...others]
}
