import { useSyncExternalStore } from 'react'
import { storedValue } from '../lib/stored'
import type { WidgetId } from './widgets'

const listeners = new Set<() => void>()
const changed = () => {
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The widgets folded by their title. On this phone only: it's how the panel was left, not a setting. */
const stored = storedValue<string[]>('fitness.painelRecolhidos', changed)
const NONE: string[] = []

export const isFolded = (id: WidgetId): boolean => (stored.get() ?? NONE).includes(id)

export const useFolded = (id: WidgetId): boolean => useSyncExternalStore(subscribe, () => isFolded(id))

export function setFolded(id: WidgetId, folded: boolean): void {
  const others = (stored.get() ?? NONE).filter((other) => other !== id)
  stored.set(folded ? [...others, id] : others)
  changed()
}
