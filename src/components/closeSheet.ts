/** Closes the innermost open sheet, as Escape does; false when there is none. Android's Back asks for it. */
export function closeTopSheet(): boolean {
  if (!document.querySelector('[role="dialog"]')) return false
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  return true
}
