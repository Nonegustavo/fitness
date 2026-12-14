import type { DayKey } from '../lib/dates'
import { newId } from '../lib/ids'
import { supabase } from '../sync/supabase'
import { newBullet, toggledBullet, type BulletRecord, type BulletRow, type QuickBullet } from './tasks'

/**
 * NoneTask's table, with this app's sign-in (the same user, in the same Supabase project). The NoneTask
 * app brings what changed here on its next sync, as it does with what Claude adds through its connector.
 */

export class PanelError extends Error {}

function client() {
  if (!supabase) throw new PanelError('O app está sem servidor configurado.')
  return supabase
}

async function signedIn() {
  const { data } = await client().auth.getSession()
  if (!data.session) throw new PanelError('Entre na sua conta no NoneFit para ver as tarefas do NoneTask.')
}

const OFFLINE = 'Sem conexão com o servidor agora. Tente de novo em instantes.'

/** The day's bullets of NoneTask, deleted ones left out. */
export async function readDay(day: DayKey): Promise<BulletRow[]> {
  await signedIn()
  const { data, error } = await client()
    .from('task_records')
    .select('id, data, updated_at')
    .eq('collection', 'entries')
    .eq('deleted', false)
    .eq('data->>log', 'daily')
    .eq('data->>date', day)
  if (error) throw new PanelError(OFFLINE)
  return (data ?? []) as BulletRow[]
}

async function push(record: BulletRecord): Promise<void> {
  await signedIn()
  const { error } = await client().rpc('push_task_records', { items: [record] })
  if (error) throw new PanelError(OFFLINE)
}

/** Adds a line at the end of the day's page; returns it as a row, to show at once. */
export async function addBullet(day: DayKey, quick: QuickBullet, rows: BulletRow[]): Promise<BulletRow> {
  const record = newBullet(day, quick, rows, newId(), Date.now())
  await push(record)
  return { id: record.id, data: record.data, updated_at: record.updated_at }
}

/** Done ↔ open. */
export async function toggleBullet(row: BulletRow): Promise<BulletRow> {
  const record = toggledBullet(row, Date.now())
  await push(record)
  return { id: record.id, data: record.data, updated_at: record.updated_at }
}

const CACHE = 'painel:tarefas'

/** The day's bullets as last read here, to show at once while the server answers. */
export function cachedDay(day: DayKey): BulletRow[] | undefined {
  try {
    const stored = JSON.parse(localStorage.getItem(CACHE) ?? 'null') as { day: DayKey; rows: BulletRow[] } | null
    return stored?.day === day ? stored.rows : undefined
  } catch {
    return undefined
  }
}

/** Keeps only one day: the panel shows today. */
export function rememberDay(day: DayKey, rows: BulletRow[]): void {
  try {
    localStorage.setItem(CACHE, JSON.stringify({ day, rows }))
  } catch {
    // Full or blocked storage: the next opening waits for the server.
  }
}
