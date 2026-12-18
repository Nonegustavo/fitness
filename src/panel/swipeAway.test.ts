import { describe, expect, it } from 'vitest'
import { swipesAway } from './swipeAway'

const WIDTH = 345

describe('swipesAway', () => {
  it('fica quando solto devagar antes de um terço da largura', () => {
    expect(swipesAway(80, 0.1, WIDTH)).toBe(false)
  })

  it('sai quando solto devagar depois de um terço da largura', () => {
    expect(swipesAway(130, 0, WIDTH)).toBe(true)
  })

  it('sai com um arrasto rápido e curto para a borda', () => {
    expect(swipesAway(30, 0.6, WIDTH)).toBe(true)
  })

  it('volta quando arremessado de volta para o meio da tela, mesmo longe', () => {
    expect(swipesAway(200, -0.6, WIDTH)).toBe(false)
  })

  it('um toque que escorregou não é um arrasto', () => {
    expect(swipesAway(8, 0.9, WIDTH)).toBe(false)
  })

  it('sem sair do lugar, fica', () => {
    expect(swipesAway(0, 0.9, WIDTH)).toBe(false)
  })
})
