import { describe, expect, it, vi } from 'vitest'

/** Each page of the app (the app itself and the side panel) runs its own copy of the module. */
async function page() {
  vi.resetModules()
  return import('./events')
}

describe('changes made in the side panel', () => {
  it('are told to the app, which says nothing back', async () => {
    const panel = await page()
    const app = await page()
    const inPanel = vi.fn()
    const inApp = vi.fn()
    panel.onLocalChange(inPanel)
    app.onLocalChange(inApp)
    panel.tellAppOfChanges()
    app.hearPanelChanges()

    panel.notifyLocalChange()
    await vi.waitFor(() => expect(inApp).toHaveBeenCalledTimes(1))

    app.notifyLocalChange()
    await new Promise((done) => setTimeout(done, 30))
    expect(inApp).toHaveBeenCalledTimes(2)
    expect(inPanel).toHaveBeenCalledTimes(1)
  })
})
