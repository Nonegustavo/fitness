import { describe, expect, it } from 'vitest'
import { HIDDEN_SYNC_EVERY_MS, hiddenSyncDue } from './background'

describe('hiddenSyncDue', () => {
  it('syncs a hidden app only while the service keeps it alive', () => {
    expect(hiddenSyncDue(HIDDEN_SYNC_EVERY_MS, 0, false)).toBe(false)
    expect(hiddenSyncDue(HIDDEN_SYNC_EVERY_MS, 0, true)).toBe(true)
  })

  it('waits the interval between hidden syncs', () => {
    expect(hiddenSyncDue(10_000 + HIDDEN_SYNC_EVERY_MS - 1, 10_000, true)).toBe(false)
    expect(hiddenSyncDue(10_000 + HIDDEN_SYNC_EVERY_MS, 10_000, true)).toBe(true)
  })
})
