import { describe, expect, it } from 'vitest'
import { DEFAULT_EXERCISES as APP_EXERCISES } from '../../db/defaultExercises'
import { EQUIPMENT as APP_EQUIPMENT, MUSCLES as APP_MUSCLES } from '../training/catalog'
import { LOAD_STEP as APP_LOAD_STEP } from '../training/stats'
import { DEFAULT_EXERCISES, EQUIPMENT, libraryOf, LOAD_STEP, MUSCLES } from '../../../supabase/functions/mcp/library.ts'

describe('the exercise library', () => {
  it('starts with the app’s own exercises and names the muscles as the app does', () => {
    expect(DEFAULT_EXERCISES).toEqual(APP_EXERCISES.map(({ id, name, muscle, equipment, type }) => ({ id, name, muscle, equipment, type })))
    expect(MUSCLES).toEqual(APP_MUSCLES)
    expect(EQUIPMENT).toEqual(APP_EQUIPMENT)
    expect(LOAD_STEP).toEqual(APP_LOAD_STEP)
  })

  it('puts the synced ones in place of the app’s, and adds the user’s', () => {
    const library = libraryOf([
      { id: 'ex-prancha', data: { name: 'Prancha alta', muscle: 'abs', equipment: 'bodyweight', type: 'time' } },
      { id: 'minha', data: { name: 'Remada unilateral', muscle: 'back', equipment: 'machine', type: 'weight_reps' } },
    ])
    expect(library.size).toBe(DEFAULT_EXERCISES.length + 1)
    expect(library.get('ex-prancha')?.name).toBe('Prancha alta')
    expect(library.get('minha')).toEqual({ id: 'minha', name: 'Remada unilateral', muscle: 'back', equipment: 'machine', type: 'weight_reps' })
    // The load step and the notes come along when told.
    const told = libraryOf([{ id: 'm', data: { name: 'Leg press', muscle: 'quads', equipment: 'machine', type: 'weight_reps', loadStepKg: 10, notes: 'pés altos' } }])
    expect(told.get('m')).toMatchObject({ loadStepKg: 10, notes: 'pés altos' })
  })
})
