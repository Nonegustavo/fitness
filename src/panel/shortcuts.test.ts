import { describe, expect, it } from 'vitest'
import { chosenShortcuts, DEFAULT_SHORTCUTS, MAX_SHORTCUTS, moveShortcut, SHORTCUTS, shortcutLink, toggleShortcut } from './shortcuts'

describe('panel shortcuts', () => {
  it('has unique ids, and defaults that exist', () => {
    expect(new Set(SHORTCUTS.map((s) => s.id)).size).toBe(SHORTCUTS.length)
    expect(chosenShortcuts(undefined).map((s) => s.id)).toEqual(DEFAULT_SHORTCUTS)
  })

  it('skips unknown and repeated ids, up to the limit', () => {
    expect(chosenShortcuts(['x', 'fit.water', 'fit.water']).map((s) => s.id)).toEqual(['fit.water'])
    expect(chosenShortcuts(SHORTCUTS.map((s) => s.id))).toHaveLength(MAX_SHORTCUTS)
  })

  it('adds at the end, takes out, and moves', () => {
    expect(toggleShortcut(['fit.water'], 'cash.cards')).toEqual(['fit.water', 'cash.cards'])
    expect(toggleShortcut(['fit.water', 'cash.cards'], 'fit.water')).toEqual(['cash.cards'])
    expect(moveShortcut(['a', 'fit.water', 'cash.cards'], 'cash.cards', -1)).toEqual(['cash.cards', 'fit.water'])
    expect(moveShortcut(['fit.water', 'cash.cards'], 'fit.water', -1)).toEqual(['fit.water', 'cash.cards'])
  })

  it('builds each app’s link', () => {
    expect(shortcutLink('fit', 'agua')).toBe('fitness://app/agua')
    expect(shortcutLink('cash', 'gastos?novo=1')).toBe('nonecash://app/gastos?novo=1')
    expect(shortcutLink('task', '?anotar=1')).toBe('nonetask://app/?anotar=1')
  })
})
