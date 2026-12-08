/** How long the data must stay still before the summary is built again; each new change pushes it back. */
export const QUIET_MS = 5 * 60_000

/** What the schedule listens to, and the build it runs (see daySummary.ts). */
export interface SummaryTriggers {
  /** This device's writes to its data (not the ones pulled from the others). */
  onLocalChange(listener: () => void): void
  /** The app going to the background: the user may be on the way to Claude. */
  onHidden(listener: () => void): void
  onSyncChange(listener: () => void): void
  /** Signed in, with a sync already finished in this run of the app, so the other devices' data is here. */
  ready(): boolean
  /** Today's key: a new day gets its own summary even when nothing changed. */
  today(): string
  /** Builds the summary and saves it with `save`, whose own change comes back once and is ignored. */
  build(): Promise<void>
}

/**
 * When the day's summary is built again: a while after this device's data stops changing, at once when
 * the app goes to the background, and once per run of the app and per day (a day without changes still
 * gets one). Never before the first sync, nor twice at the same time. A build that fails waits for the
 * next change, sync or trip to the background instead of trying again in a loop.
 */
export function scheduleSummaries(triggers: SummaryTriggers, quietMs = QUIET_MS): void {
  let pending = true
  /** The day of the last summary built in this run. */
  let builtDay: string | undefined
  let building = false
  let timer: ReturnType<typeof setTimeout> | undefined
  // The build's own save comes back as a local change: the next one is skipped. If another write gets
  // in first, it's the one skipped, and the save's then counts: one build more, never one less.
  let ownWrite = 0

  const due = () => pending || builtDay !== triggers.today()

  const later = () => {
    clearTimeout(timer)
    timer = setTimeout(() => void run(), quietMs)
  }

  async function run() {
    clearTimeout(timer)
    timer = undefined
    if (building || !due() || !triggers.ready()) return
    building = true
    pending = false
    const day = triggers.today()
    ownWrite = 1
    let failed = false
    try {
      await triggers.build()
    } catch {
      failed = true
    } finally {
      ownWrite = 0
      building = false
    }
    if (failed) pending = true
    else {
      builtDay = day
      // Changed while it was being built.
      if (pending) later()
    }
  }

  triggers.onLocalChange(() => {
    if (ownWrite > 0) {
      ownWrite--
      return
    }
    pending = true
    if (!building) later()
  })
  triggers.onHidden(() => void run())
  // The first sync of the run (or the login) makes a waiting build possible, and the first one of a
  // new day starts that day's.
  triggers.onSyncChange(() => {
    if (due() && !building && timer === undefined && triggers.ready()) later()
  })
}
