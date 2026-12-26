import { describe, expect, it } from 'vitest'
import { DEFAULT_EXERCISES as APP_EXERCISES } from '../../db/defaultExercises'
import { MUSCLES as APP_MUSCLES } from '../training/catalog'
import { DEFAULT_EXERCISES, libraryOf, MUSCLES } from '../../../supabase/functions/mcp/library.ts'

describe('the exercise library', () => {
  it('starts with the app’s own exercises and names the muscles as the app does', () => {
    expect(DEFAULT_EXERCISES).toEqual(APP_EXERCISES.map(({ id, name, muscle, equipment, type }) => ({ id, name, muscle, equipment, type })))
    expect(MUSCLES).toEqual(APP_MUSCLES)
  })

  it('puts the synced ones in place of the app’s, and adds the user’s', () => {
    const library = libraryOf([
      { id: 'ex-prancha', data: { name: 'Prancha alta', muscle: 'abs', equipment: 'bodyweight', type: 'time' } },
      { id: 'minha', data: { name: 'Remada unilateral', muscle: 'back', equipment: 'machine', type: 'weight_reps' } },
    ])
    expect(library.size).toBe(DEFAULT_EXERCISES.length + 1)
    expect(library.get('ex-prancha')?.name).toBe('Prancha alta')
    expect(library.get('minha')).toEqual({ id: 'minha', name: 'Remada unilateral', muscle: 'back', equipment: 'machine', type: 'weight_reps' })
  })
})
