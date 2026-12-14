import { describe, expect, it } from 'vitest'
import { chosenWidgets, DEFAULT_WIDGETS, toggleWidget, widgetInfo, WIDGETS } from './widgets'

const ids = (stored: string[] | undefined) => chosenWidgets(stored).map((widget) => widget.id)

describe('panel widgets', () => {
  it('shows the default ones until arranged, and none when all were taken out', () => {
    expect(ids(undefined)).toEqual(DEFAULT_WIDGETS)
    expect(ids([])).toEqual([])
  })

  it('keeps the order, skipping repeats and what a newer version added', () => {
    expect(ids(['water', 'workout', 'water', 'something-new', 'tasks'])).toEqual(['water', 'workout', 'tasks'])
  })

  it('adds at the end and takes out', () => {
    expect(toggleWidget(undefined, 'water')).toEqual([...DEFAULT_WIDGETS, 'water'])
    expect(toggleWidget(['tasks', 'habits'], 'tasks')).toEqual(['habits'])
    expect(toggleWidget(['something-new', 'tasks'], 'food')).toEqual(['tasks', 'food'])
  })

  it('has each default among the widgets', () => {
    for (const id of DEFAULT_WIDGETS) expect(widgetInfo(id).id).toBe(id)
    expect(new Set(WIDGETS.map((widget) => widget.id)).size).toBe(WIDGETS.length)
  })
})
