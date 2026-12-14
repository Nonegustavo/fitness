const listeners = new Set<() => void>()

/** Subscribes to local writes (the sync scheduler listens here). */
export function onLocalChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function notifyLocalChange(): void {
  for (const listener of listeners) listener()
}

/** The side panel (src/panel) is a page of its own over the same database, with no sync running in it. */
const PANEL_CHANNEL = 'fitness.painel'

/** In the panel's page: each write made there is told to the app's page. */
export function tellAppOfChanges(): void {
  const channel = new BroadcastChannel(PANEL_CHANNEL)
  onLocalChange(() => channel.postMessage('changed'))
}

/** In the app's page: what's written in the panel counts as written here, so it's sent like the rest. */
export function hearPanelChanges(): void {
  if (typeof BroadcastChannel === 'undefined') return
  new BroadcastChannel(PANEL_CHANNEL).onmessage = notifyLocalChange
}
