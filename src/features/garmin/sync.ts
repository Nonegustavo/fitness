import { useLiveQuery } from 'dexie-react-hooks'
import { useSyncExternalStore } from 'react'
import { notifyLocalChange } from '../../db/events'
import { alive, patch } from '../../db/repo'
import { db } from '../../db/schema'
import type { Activity } from '../../db/types'
import { dayKey, shiftDay, type DayKey } from '../../lib/dates'
import { onScreen, onScreenChange } from '../../lib/screen'
import { onWake } from '../../sync/background'
import { getSyncState, onSyncStateChange, syncNow } from '../../sync/controller'
import { supabase } from '../../sync/supabase'
import { runWeatherQueue } from '../activities/weatherQueue'
import { importCoachPlan } from '../sisrun/coachPlan'
import { syncWatch } from '../sisrun/watch'
import { currentError, lastSuccess, recordFailure, recordSuccess, type Outcome, type SourceError } from '../status/outcome'
import type { ParsedFit } from '../activities/fit'
import { garminCalendar, garminFile, garminGet, GarminError, orNull } from './api'
import { parseCalendar, type PlannedEvent } from './calendar'
import { editedInGarmin, garminWindow, withGarminTotals, type GarminActivitySummary } from './edits'
import { keepPastEvents } from './calendarHistory'
import { fillEffort, runsWithoutEffort } from './pastEfforts'
import { dayChunks, mergeHealth, saveHealth, type GarminDailySummary, type GarminHrv, type GarminSleep } from './health'
import { toPlannedWorkout, type GarminWorkout } from './workout'

/** On the first sync, how far back to look. Older days come with "Buscar meses anteriores". */
const FIRST_DAYS = 30
/** Each automatic fetch waits this long after the last one, on screen or woken in the background. */
const AUTO_EVERY_MS = 3_600_000
const PAGE = 50
/** Garmin's sleep and summary ranges top out around four weeks. */
const HEALTH_CHUNK_DAYS = 28
/** Coaches' plans (SisRUN, Garmin Coach) are runs, rides and swims. */
const WORKOUT_SPORTS = new Set(['running', 'cycling', 'swimming', 'walking'])

/**
 * This device's Garmin bookkeeping (local, not synced). `lastRunAt` is the last attempt, failed or
 * not (the automatic fetch waits 3 hours after it); `lastOkAt` and `lastError` say how it went.
 */
interface GarminMeta extends Outcome {
  lastRunAt?: number
  /** The day the last complete sync reached. */
  lastDay?: DayKey
  /** The oldest day already fetched. */
  historyFrom?: DayKey
  /** Activities with no .FIT original (manual entries, GPX uploads), not to download again. */
  skipped?: number[]
  /** Runs whose file was already looked at for the watch's effort (fillPastEfforts), by Garmin's id. */
  effortChecked?: number[]
}

const META_KEY = 'garmin'
const CALENDAR_KEY = 'garminCalendar'

export interface GarminState {
  phase: 'idle' | 'syncing' | 'error'
  progress?: string
  /** What the last run brought, or its error. */
  message?: string
  lastRunAt?: number
  /** The last fetch that worked, kept across restarts. */
  lastOkAt?: number
  /** The last fetch's problem when it failed after the last success, kept across restarts. */
  lastError?: SourceError
  historyFrom?: DayKey
}

let state: GarminState = { phase: 'idle' }
const listeners = new Set<() => void>()

function setState(changes: Partial<GarminState>) {
  state = { ...state, ...changes }
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useGarminState = (): GarminState => useSyncExternalStore(subscribe, () => state)

/** For code outside React (pulling Hoje down reads how the fetch went). */
export const getGarminState = (): GarminState => state

/** The workouts from the last calendar fetch, or null when no calendar is set up. */
export async function plannedEvents(): Promise<PlannedEvent[] | null> {
  const row = await db.meta.get(CALENDAR_KEY)
  return row ? (row.value as { events: PlannedEvent[] }).events : null
}

export const usePlannedEvents = (): PlannedEvent[] | null | undefined => useLiveQuery(plannedEvents)

const readMeta = async (): Promise<GarminMeta> => ((await db.meta.get(META_KEY))?.value as GarminMeta | undefined) ?? {}
const writeMeta = (meta: GarminMeta) => db.meta.put({ key: META_KEY, value: meta })

/** When this device last brought Garmin's data, for the daily analysis to say how fresh what it reads is. */
export const garminSyncedAt = async (): Promise<number | undefined> => lastSuccess(await readMeta())

/** What the state shows of the meta's outcome. */
const outcomeOf = (meta: GarminMeta): Pick<GarminState, 'lastRunAt' | 'lastOkAt' | 'lastError' | 'historyFrom'> => ({
  lastRunAt: meta.lastRunAt,
  lastOkAt: lastSuccess(meta),
  lastError: currentError(meta),
  historyFrom: meta.historyFrom,
})

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * An activity's file from Garmin, read; undefined when Garmin has no file for it (a manual entry). The
 * file is always as the watch recorded it: when the activity was edited in Garmin Connect since (cut at
 * the finish, say), only the part Garmin keeps is read, with the numbers Garmin worked out after the edit.
 */
async function readFromGarmin(id: number, summary: GarminActivitySummary): Promise<ParsedFit | undefined> {
  const file = await fileFromGarmin(id)
  if (!file) return undefined
  const { parseFit, entry } = file
  const parsed = parseFit(entry.bytes, entry.name)
  if (!editedInGarmin(parsed.activity, summary)) return parsed
  const window = garminWindow(summary)
  const kept = window ? parseFit(entry.bytes, entry.name, window) : parsed
  return { ...kept, activity: withGarminTotals(kept.activity, summary) }
}

/** An activity's .fit from Garmin, with what reads it; undefined when Garmin has no file for it. */
async function fileFromGarmin(id: number) {
  let bytes: Uint8Array
  try {
    bytes = await garminFile(id)
  } catch (error) {
    if (error instanceof GarminError && error.status === 404) return undefined
    throw error
  }
  // The FIT SDK is large; it only loads when there is something to read.
  const [fit, parser] = await Promise.all([import('../activities/importFit'), import('../activities/fit')])
  // Usually a zip with the .fit inside; a zip of a GPX upload has none.
  const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b
  const entry = fit.fitEntries(zipped ? `${id}.zip` : `${id}.fit`, bytes)[0]
  if (!entry) throw new Error('Sem .fit no arquivo.')
  return { parseFit: parser.parseFit, entry }
}

/** An activity read again from Garmin, over the one the app has: what the user said about it stays. */
async function saveAgain(stored: Activity, parsed: ParsedFit, title: string | undefined): Promise<void> {
  const { saveParsed } = await import('../activities/importFit')
  // The same record, even when the app had it from a file that gave it another id.
  await saveParsed(
    { activity: { ...parsed.activity, id: stored.id }, stream: { ...parsed.stream, id: stored.id } },
    { garminId: stored.garminId, title: title ?? stored.title, workout: stored.workout },
  )
}

/**
 * Downloads the activities Garmin has in the range that the app doesn't, oldest first, and reads
 * again the ones edited in Garmin Connect since they came.
 */
async function importActivities(from: DayKey, to: DayKey, meta: GarminMeta): Promise<{ imported: number; updated: number }> {
  const listed: GarminActivitySummary[] = []
  for (let start = 0; ; start += PAGE) {
    const page =
      (await garminGet<GarminActivitySummary[]>('/activitylist-service/activities/search/activities', {
        start,
        limit: PAGE,
        startDate: from,
        endDate: to,
        sortOrder: 'asc',
      })) ?? []
    listed.push(...page)
    if (page.length < PAGE) break
  }

  const known = alive(await db.activities.toArray())
  const skipped = new Set(meta.skipped ?? [])
  let imported = 0
  let updated = 0

  try {
    for (const [i, item] of listed.entries()) {
      const id = item.activityId
      if (typeof id !== 'number' || skipped.has(id)) continue
      const title = item.activityName?.trim() || undefined
      const stored = known.find((activity) => activity.garminId === id)
      if (stored && !editedInGarmin(stored, item)) continue
      setState({ progress: `Atividades: ${i + 1} de ${listed.length}` })

      // Imported by hand before: link it to Garmin instead of downloading it again (an edit made in
      // Garmin Connect comes with the next sync).
      const begin = item.beginTimestamp
      const same = stored || begin === undefined ? undefined : known.find((activity) => Math.abs(activity.startTime - begin) < 60_000)
      if (same) {
        await patch(db.activities, same.id, {
          garminId: id,
          title: same.title ?? title,
          workout: same.workout ?? (await plannedWorkout(id, same.sport)),
        })
        continue
      }

      try {
        const parsed = await readFromGarmin(id, item)
        if (!parsed) skipped.add(id)
        else if (stored) {
          await saveAgain(stored, parsed, title)
          updated++
        } else {
          const { saveParsed } = await import('../activities/importFit')
          await saveParsed(parsed, { garminId: id, title, workout: await plannedWorkout(id, parsed.activity.sport) })
          imported++
        }
      } catch (error) {
        if (error instanceof GarminError) throw error
        // A file that can't be read isn't downloaded again.
        skipped.add(id)
      }
      // Be gentle with Garmin's limits.
      await pause(300)
    }
  } finally {
    meta.skipped = [...skipped]
    if (imported + updated > 0) notifyLocalChange()
  }
  return { imported, updated }
}

export type GarminRefresh = 'updated' | 'same' | 'gone'

/**
 * Checks one activity against Garmin and reads it again if it was edited in Garmin Connect (cut, a new
 * distance), also long after it came: the sync only looks at the last few days. 'gone' when Garmin
 * doesn't list it (or has no file for it) anymore.
 */
export async function refreshFromGarmin(activity: Activity): Promise<GarminRefresh> {
  const id = activity.garminId
  if (id === undefined) return 'gone'
  const listed =
    (await garminGet<GarminActivitySummary[]>('/activitylist-service/activities/search/activities', {
      start: 0,
      limit: PAGE,
      startDate: activity.date,
      endDate: activity.date,
    })) ?? []
  const summary = listed.find((item) => item.activityId === id)
  if (!summary) return 'gone'
  if (!editedInGarmin(activity, summary)) return 'same'
  const parsed = await readFromGarmin(id, summary)
  if (!parsed) return 'gone'
  await saveAgain(activity, parsed, summary.activityName?.trim() || undefined)
  notifyLocalChange()
  return 'updated'
}

/** The structured workout the watch followed, for sports where coaches send them. */
async function plannedWorkout(activityId: number, sport: Activity['sport']) {
  if (!WORKOUT_SPORTS.has(sport)) return undefined
  return toPlannedWorkout(await orNull(garminGet<GarminWorkout[]>(`/activity-service/activity/${activityId}/workouts`)))
}

/** Sleep, HRV and daily summaries (resting heart rate, stress, Body Battery, steps) per day. */
async function importHealth(from: DayKey, to: DayKey): Promise<number> {
  let changed = 0
  for (const [start, end] of dayChunks(from, to, HEALTH_CHUNK_DAYS)) {
    setState({ progress: `Sono e recuperação: ${start.slice(8)}/${start.slice(5, 7)} a ${end.slice(8)}/${end.slice(5, 7)}` })
    const [sleeps, hrv, summaries] = await Promise.all([
      orNull(garminGet<GarminSleep[]>('/sleep-service/sleep/dailySleepSummariesByDate', { startDate: start, endDate: end })),
      orNull(garminGet<{ hrvSummaries?: GarminHrv[] }>(`/hrv-service/hrv/daily/${start}/${end}`)),
      orNull(garminGet<{ data?: GarminDailySummary[] }>('/usersummary-service/v2/dailysummaries', { startDate: start, endDate: end })),
    ])
    changed += await saveHealth(mergeHealth(sleeps ?? [], hrv?.hrvSummaries ?? [], summaries?.data ?? []))
  }
  return changed
}

/** The planned workouts, if the calendar link is set up; a flaky calendar never fails the sync. */
async function importCalendar(): Promise<void> {
  try {
    const events = parseCalendar(await garminCalendar())
    await keepPastEvents(await plannedEvents(), events, dayKey()).catch(() => undefined)
    await db.meta.put({ key: CALENDAR_KEY, value: { fetchedAt: Date.now(), events } })
  } catch (error) {
    if (error instanceof GarminError && error.missing === 'calendar') await db.meta.delete(CALENDAR_KEY)
  }
}

let running = false

async function run(range: (meta: GarminMeta, today: DayKey) => [DayKey, DayKey], done: (meta: GarminMeta, from: DayKey, today: DayKey) => void) {
  if (!supabase || !getSyncState().email || running) return
  running = true
  setState({ phase: 'syncing', progress: 'Conectando ao Garmin…', message: undefined })
  const meta = await readMeta()
  try {
    const today = dayKey()
    const [from, to] = range(meta, today)
    const activities = await importActivities(from, to, meta)
    const days = await importHealth(from, to)
    await importCalendar()
    done(meta, from, today)
    const { imported, updated } = activities
    const parts = [
      imported === 1 ? '1 atividade nova' : `${imported} atividades novas`,
      ...(updated > 0 ? [updated === 1 ? '1 atividade editada no Garmin atualizada' : `${updated} atividades editadas no Garmin atualizadas`] : []),
      days === 1 ? '1 dia de sono e recuperação atualizado' : `${days} dias de sono e recuperação atualizados`,
    ]
    const now = Date.now()
    const worked = recordSuccess({ ...meta, lastRunAt: now }, now)
    await writeMeta(worked)
    setState({ phase: 'idle', progress: undefined, message: parts.join(' · '), ...outcomeOf(worked) })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const garmin = error instanceof GarminError ? error : undefined
    // Even a failed run waits for the next window, so an error doesn't hammer Garmin. The error is kept
    // too, so it still shows after a restart and the last success stays the last success.
    const now = Date.now()
    const failed = recordFailure(
      { ...meta, lastRunAt: now },
      { at: now, message, ...(garmin?.status !== undefined && { status: garmin.status }), ...(garmin?.missing && { missing: garmin.missing }) },
    )
    await writeMeta(failed)
    setState({ phase: 'error', progress: undefined, message, ...outcomeOf(failed) })
  } finally {
    running = false
    // The weather of what came (and of the last 60 days, the first time), slowly in the background.
    void runWeatherQueue()
  }
}

/**
 * Brings what's new since the last sync (the last 30 days the first time). Right after, in the
 * background and whether Garmin worked or not: on Android, the alert about new SisRUN workouts in the
 * calendar that came; the coach's plan from SisRUN, when that calendar has a SisRUN workout not read
 * yet; and the Android watch brought up to date with it.
 */
export function syncGarmin(): Promise<void> {
  return run(
    (meta, today) => [meta.lastDay ? shiftDay(meta.lastDay, -2) : shiftDay(today, -FIRST_DAYS), today],
    (meta, from, today) => {
      meta.lastDay = today
      if (!meta.historyFrom || from < meta.historyFrom) meta.historyFrom = from
    },
  ).finally(
    () =>
      void syncWatch({ check: true })
        .then(() => importCoachPlan())
        .then(() => syncWatch()),
  )
}

/** Fetches the `days` before the oldest day already in the app. */
export function importOlder(days = 90): Promise<void> {
  return run(
    (meta, today) => {
      const oldest = meta.historyFrom ?? shiftDay(today, -FIRST_DAYS)
      return [shiftDay(oldest, -days), shiftDay(oldest, -1)]
    },
    (meta, from) => {
      meta.historyFrom = from
    },
  )
}

/** The runs that may still get the watch's effort from their file; undefined while loading. */
export const usePastEfforts = (): number | undefined =>
  useLiveQuery(async () => runsWithoutEffort(await db.activities.toArray(), (await readMeta()).effortChecked).length)

/**
 * Reads again, from Garmin, the file of each run that has no effort, and writes only the effort answered
 * on the watch. For the runs that came before the app read it: a file never changes, so each one is looked
 * at once, and a pass cut short goes on from where it stopped.
 */
export async function fillPastEfforts(): Promise<void> {
  if (!supabase || !getSyncState().email || running) return
  running = true
  setState({ phase: 'syncing', progress: 'Preparando…', message: undefined })
  const meta = await readMeta()
  const checked = new Set(meta.effortChecked ?? [])
  let filled = 0
  let read = 0
  try {
    // What was said on another device has to be here first: the newest version of the whole run stays.
    await syncNow()
    if (getSyncState().lastSyncAt === undefined) throw new Error('Espere a sincronização terminar e tente de novo.')
    const runs = runsWithoutEffort(await db.activities.toArray(), checked)
    // Loaded first, so failing to load isn't taken for a file that can't be read.
    await Promise.all([import('../activities/importFit'), import('../activities/fit')])
    for (const [i, { id, garminId }] of runs.entries()) {
      setState({ progress: `Esforço das corridas: ${i + 1} de ${runs.length}` })
      try {
        const file = await fileFromGarmin(garminId)
        const effort = file?.parseFit(file.entry.bytes, file.entry.name).activity.effort
        if (effort !== undefined && (await fillEffort(id, effort))) filled++
      } catch (error) {
        // Garmin not answering stops the pass; a file that can't be read is only passed over.
        if (error instanceof GarminError) throw error
      }
      checked.add(garminId)
      read++
      // Be gentle with Garmin's limits.
      await pause(300)
    }
    setState({ phase: 'idle', progress: undefined, message: filledText(filled, read) })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    setState({ phase: 'error', progress: undefined, message: read > 0 ? `${filledText(filled, read)} Parou antes do fim: ${message}` : message })
  } finally {
    await writeMeta({ ...meta, effortChecked: [...checked] })
    running = false
  }
}

const filledText = (filled: number, read: number): string =>
  `Esforço preenchido em ${filled} de ${read} ${read === 1 ? 'corrida' : 'corridas'}.`

let autoTimer: ReturnType<typeof setTimeout> | undefined

async function syncIfDue(): Promise<void> {
  if (Date.now() - ((await readMeta()).lastRunAt ?? 0) >= AUTO_EVERY_MS) await syncGarmin()
}

/**
 * Syncs on its own, at most every hour, while the app is open and signed in, and also with the app in the
 * background, when the Android service wakes it (src/sync/background.ts), so Claude reads the run and the
 * night without the app being opened.
 */
export function startGarminSync(): void {
  if (!supabase) return
  void readMeta().then((meta) => setState(outcomeOf(meta)))
  const check = () => {
    if (!getSyncState().email || !onScreen()) return
    // The Android watch for new SisRUN workouts keeps running (and up to date) after an update or a reboot.
    void syncWatch()
    clearTimeout(autoTimer)
    // A few seconds after opening, so the regular sync brings what the other device imported first.
    autoTimer = setTimeout(() => void syncIfDue(), 8_000)
  }
  onSyncStateChange(check)
  onScreenChange(check)
  check()
  onWake(async () => {
    // Offline it would fail, and a failure waits an hour too: with the app opened meanwhile, it wouldn't fetch.
    if (getSyncState().email && navigator.onLine) await syncIfDue()
  })
}
