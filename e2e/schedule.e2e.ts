import { expect, test } from '@playwright/test'
import { contextOptions, IGNORED, importSeed, offline, overflow, shown, SIZES } from './app'
import { buildSeed } from './seed'

/**
 * Choosing a workout's time by the weather: the sheet that changes a scheduled workout shows the
 * day's forecast hour by hour with the hour of its time picked, and tapping an hour fills the time.
 */

const seed = buildSeed()
const pad = (value: number) => String(value).padStart(2, '0')
const now = new Date()
const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
// The seed's days are this machine's (e2e/seed.ts), and tomorrow has "Pernas" at 18:30: all of its
// hours are ahead, whatever the time the test runs.
const day = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}`

for (const size of SIZES.slice(0, 2)) {
  test(`horário pela previsão: ${size.name}`, async ({ browser }) => {
    const context = await browser.newContext(contextOptions(size))
    await offline(context)
    const page = await context.newPage()
    const problems: string[] = []
    page.on('pageerror', (error) => problems.push(error.message))
    page.on('console', (message) => {
      const text = message.text()
      if (message.type() === 'error' && !IGNORED.some((pattern) => pattern.test(text))) problems.push(`console: ${text}`)
    })
    await importSeed(page, seed)

    await page.goto(`/#/calendario?dia=${day}`)
    await shown(page)
    await page.getByRole('button', { name: 'Alterar Pernas' }).click()
    const sheet = page.getByRole('dialog', { name: 'Alterar treino programado' })
    const hours = sheet.getByRole('list', { name: 'Previsão hora a hora' })
    const hour = (h: number) => hours.getByRole('button', { name: new RegExp(`^${h}h,`) })
    const time = sheet.locator('input[type="time"]')

    // The workout's own hour stands out, in view: 18:30 is in 18h.
    await expect(hour(18)).toHaveAttribute('aria-pressed', 'true')
    await expect(hour(18)).toBeInViewport()
    await expect(hours.locator('[aria-pressed="true"]')).toHaveCount(1)

    // An hour tapped becomes the time.
    await hour(7).click()
    await expect(time).toHaveValue('07:00')
    await expect(hour(7)).toHaveAttribute('aria-pressed', 'true')
    await expect(hour(18)).toHaveAttribute('aria-pressed', 'false')

    // A time typed picks its hour, brought into view.
    await time.fill('21:40')
    await expect(hour(21)).toHaveAttribute('aria-pressed', 'true')
    await expect(hour(21)).toBeInViewport()

    const wide = await overflow(page)
    expect(wide.page, `a página ficou mais larga que a tela (${wide.culprits.join(' | ')})`).toBeLessThanOrEqual(wide.width + 1)

    await sheet.getByRole('button', { name: 'Salvar' }).click()
    await expect(page.locator('main').getByText('Programado às 21:40')).toBeVisible()

    expect(problems).toEqual([])
    await context.close()
  })
}
