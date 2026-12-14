/**
 * A small value kept in localStorage and shared by the app's two pages (the app and the side panel), such as
 * the rest running: each page holds it in memory and hears when the other changes it.
 */
export interface Stored<T> {
  get(): T | null
  /** Keeps the value, here and for the other page; null forgets it. */
  set(value: T | null): void
}

/**
 * `changed` is called when the other page changes the value, also when it did while this one was suspended.
 * `read` says what a value found in the storage still counts for (a rest already over, for nothing).
 */
export function storedValue<T>(key: string, changed: () => void, read: (value: T) => T | null = (value) => value): Stored<T> {
  const raw = (): string | null => {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  }
  const parse = (text: string | null): T | null => {
    try {
      const value = JSON.parse(text ?? 'null') as T | null
      return value === null ? null : read(value)
    } catch {
      return null
    }
  }

  let text = raw()
  let current = parse(text)

  // Told apart by the text, not the value: one that merely ended stays as it is here until this page drops it.
  const follow = () => {
    const now = raw()
    if (now === text) return
    text = now
    current = parse(now)
    changed()
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (event) => {
      if (event.key === key || event.key === null) follow()
    })
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') follow()
    })
  }

  return {
    get: () => current,
    set(value) {
      current = value
      text = value === null ? null : JSON.stringify(value)
      try {
        if (text === null) localStorage.removeItem(key)
        else localStorage.setItem(key, text)
      } catch {
        // Storage blocked: the value still works for this page.
      }
    },
  }
}
