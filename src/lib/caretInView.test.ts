import { describe, expect, it } from 'vitest'
import { lineAt, scrollNeeded } from './caretInView'

describe('scrollNeeded', () => {
  it('leaves a line already in sight where it is', () => {
    expect(scrollNeeded({ top: 300, bottom: 328 }, 60, 500)).toBe(0)
  })

  it('brings a line under the keyboard up, with room under it', () => {
    expect(scrollNeeded({ top: 600, bottom: 628 }, 60, 500)).toBe(144)
  })

  it('brings a line under a bar up above the bar', () => {
    // The bar starts at 400 on a screen whose keyboard starts at 500.
    expect(scrollNeeded({ top: 420, bottom: 448 }, 60, 400)).toBe(64)
  })

  it("doesn't push the line's top past the top edge", () => {
    expect(scrollNeeded({ top: 100, bottom: 700 }, 60, 500)).toBe(40)
  })

  it('brings a line above the top edge down', () => {
    expect(scrollNeeded({ top: 20, bottom: 48 }, 60, 500)).toBe(-56)
  })
})

describe('lineAt', () => {
  it('counts the line breaks before the position', () => {
    expect(lineAt('um\ndois\ntrês', 0)).toBe(0)
    expect(lineAt('um\ndois\ntrês', 3)).toBe(1)
    expect(lineAt('um\ndois\ntrês', 99)).toBe(2)
  })
})
