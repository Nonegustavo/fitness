import { describe, expect, it } from 'vitest'
import type { EdgePanelStatus } from '../../panel/native'
import type { HealthLevel, SourceHealth, SourceId } from '../status/health'
import { panelText, remindersText, sourcesText } from './groups'

const source = (id: SourceId, name: string, level: HealthLevel, text = ''): SourceHealth => ({ id, name, level, text })

describe('the lines of Ajustes', () => {
  it('counts the reminders that are on', () => {
    expect(remindersText(undefined)).toBe('Nenhum ligado')
    expect(remindersText({ lunch: '14:00', water: undefined })).toBe('1 ligado')
    expect(remindersText({ lunch: '14:00', water: true, photos: { everyWeeks: 4, weekday: 0, time: '09:00' } })).toBe('3 ligados')
  })

  it('names the sources in use, or the one that needs a look', () => {
    const photos = source('photos', 'Fotos', 'ok')
    expect(sourcesText([source('garmin', 'Garmin', 'off'), photos])).toBe('Nenhuma ligada ainda')
    expect(sourcesText([source('garmin', 'Garmin', 'ok'), source('sisrun', 'SisRUN', 'ok'), photos])).toBe('Garmin e SisRUN')
    expect(sourcesText([source('garmin', 'Garmin', 'error', 'A última busca falhou'), source('sisrun', 'SisRUN', 'ok')])).toBe(
      'Garmin: a última busca falhou',
    )
  })

  it('says how the side panel is', () => {
    const status: EdgePanelStatus = { enabled: true, permission: true, side: 'left', xiaomi: false }
    expect(panelText(undefined, 5)).toBe('Desligado')
    expect(panelText({ ...status, enabled: false }, 5)).toBe('Desligado')
    expect(panelText({ ...status, permission: false }, 5)).toBe('Falta a permissão do Android')
    expect(panelText(status, 5)).toBe('Ligado · 5 widgets')
    expect(panelText(status, 1)).toBe('Ligado · 1 widget')
  })
})
