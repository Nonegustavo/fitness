import { onLocalChange } from '../../db/events'
import { save } from '../../db/repo'
import { db } from '../../db/schema'
import { dayKey } from '../../lib/dates'
import { getSyncState, onSyncStateChange, syncNow } from '../../sync/controller'
import { supabase } from '../../sync/supabase'
import { contextFor } from './daily'
import { scheduleSummaries } from './summarySchedule'

/** Builds today's summary, the text "Copiar resumo" copies without the instructions, and sends it. */
async function buildSummary(): Promise<void> {
  const day = dayKey()
  const text = await contextFor(day, false)
  await save(db.daySummaries, { id: day, text, builtAt: Date.now() })
  // Now, not after the usual pause: the app may be on its way to the background.
  void syncNow()
}

/**
 * Keeps the day's summary in the synced `daySummaries` table, where the Claude connector
 * (supabase/functions/mcp) reads it on the server. It is built here, from everything on the device:
 * the coach's plan, the running records and how fresh each source is only exist on the devices.
 */
export function startDaySummaries(): void {
  if (!supabase) return
  scheduleSummaries({
    onLocalChange,
    // The page's own visibility on purpose: hidden again after working in the background (src/sync/background.ts),
    // what that brought goes into the summary too.
    onHidden: (listener) =>
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') listener()
      }),
    onSyncChange: onSyncStateChange,
    ready: () => {
      const { email, lastSyncAt } = getSyncState()
      return !!email && lastSyncAt !== undefined
    },
    today: () => dayKey(),
    build: buildSummary,
  })
}
