import { expect, test } from '@playwright/test'
import { contextOptions, IGNORED, importSeed, offline, overflow, shown, SIZES } from './app'
import { screens } from './routes'
import { buildSeed } from './seed'

/**
 * Opens every screen of the app with a few weeks of made-up data, at the phone's width and at the
 * computer's, and fails on what has slipped through before: an error on the page, something wider
 * than the screen (which on the phone pushes the bottom bar out of view), a screen that never shows.
 */

const seed = buildSeed()

for (const size of SIZES) {
  test(`todas as telas: ${size.name}`, async ({ browser }) => {
    const context = await browser.newContext(contextOptions(size))
    await offline(context)
    const page = await context.newPage()
    let current = 'importar os dados'
    const problems: string[] = []
    page.on('pageerror', (error) => problems.push(`${current}: ${error.message}`))
    page.on('console', (message) => {
      if (message.type() !== 'error') return
      const text = message.text()
      if (!IGNORED.some((pattern) => pattern.test(text))) problems.push(`${current}: console: ${text}`)
    })

    await importSeed(page, seed)

    for (const { address } of screens(seed.ids)) {
      current = address
      await test.step(address, async () => {
        await page.goto(`/#${address}`)
        await shown(page)
        // The app's own error screen (a route that threw) has no layout around it.
        expect.soft(await page.getByText('Algo deu errado').count(), `${address}: a tela de erro apareceu`).toBe(0)
        const wide = await overflow(page)
        expect.soft(wide.page, `${address}: a página ficou mais larga que a tela (${wide.culprits.join(' | ')})`).toBeLessThanOrEqual(wide.width + 1)
        if (size.phone) {
          // The bottom bar sits at the bottom of the screen, wherever the page is.
          const bar = await page.locator('nav[data-bottom-bar]').boundingBox()
          expect.soft(bar && Math.round(bar.y + bar.height), `${address}: a barra de baixo saiu do lugar`).toBe(size.viewport.height)
          expect.soft(bar && Math.round(bar.width), `${address}: a barra de baixo não tem a largura da tela`).toBe(size.viewport.width)
        }
      })
    }

    expect.soft(problems, 'erros nas telas').toEqual([])
    await context.close()
  })
}
