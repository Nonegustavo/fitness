import { describe, expect, it } from 'vitest'
import { asTheme, currentTheme, resolveTheme, THEME_COLORS } from './theme'

describe('the app theme', () => {
  it('follows the device when the choice is the system', () => {
    expect(resolveTheme('system', true)).toBe('light')
    expect(resolveTheme('system', false)).toBe('dark')
  })

  it('keeps a light or dark choice whatever the device says', () => {
    expect(resolveTheme('light', false)).toBe('light')
    expect(resolveTheme('dark', true)).toBe('dark')
  })

  it('reads anything else stored as the system', () => {
    expect(asTheme('light')).toBe('light')
    expect(asTheme('dark')).toBe('dark')
    expect(asTheme('system')).toBe('system')
    expect(asTheme(undefined)).toBe('system')
    expect(asTheme(null)).toBe('system')
    expect(asTheme('sepia')).toBe('system')
  })

  it('paints the bar with the plane of each look', () => {
    expect(THEME_COLORS).toEqual({ dark: '#15161a', light: '#f4f3ef' })
  })

  it('is dark where there is no page', () => {
    expect(currentTheme()).toBe('dark')
  })
})
