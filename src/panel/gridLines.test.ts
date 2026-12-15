import { describe, expect, it } from 'vitest'
import { lineFix } from './gridLines'

describe('lineFix', () => {
  it('leaves a line height that comes out as asked', () => {
    expect(lineFix(280, 280)).toBe(1)
  })
  it('makes up for a line the phone shrank or grew', () => {
    expect(28 * lineFix(250, 280) * (250 / 280)).toBeCloseTo(28, 1)
    expect(lineFix(322, 280)).toBeCloseTo(0.8696, 3)
  })
  it('ignores what cannot be a real measure', () => {
    expect(lineFix(0, 280)).toBe(1)
    expect(lineFix(5000, 280)).toBe(1)
  })
})
