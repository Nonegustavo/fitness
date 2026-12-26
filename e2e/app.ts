import { expect, type BrowserContext, type Page } from '@playwright/test'
import type { Seed } from './seed'
import { forecastAnswer } from './weather'

/** What the screen tests open the app at: the phone's width and the computer's. */
export const SIZES = [
  { name: 'celular (375 px)', viewport: { width: 375, height: 812 }, phone: true },
  { name: 'computador (1280 px)', viewport: { width: 1280, height: 800 }, phone: false },
  { name: 'monitor largo (1920 px)', viewport: { width: 1920, height: 1080 }, phone: false },
]

/** A context of that size, in Brazil, without the fades and slides: what is checked is what the screens end up as. */
export const contextOptions = (size: (typeof SIZES)[number]) => ({
  viewport: size.viewport,
  hasTouch: size.phone,
  isMobile: size.phone,
  locale: 'pt-BR',
  timezoneId: 'America/Sao_Paulo',
  reducedMotion: 'reduce' as const,
})

/** Console noise that isn't the app's doing: requests the test refuses on purpose. */
export const IGNORED = [/Failed to load resource/, /net::ERR_/, /ERR_FAILED/]

export async function offline(context: BrowserContext) {
  // Nothing leaves the machine: the forecast gets a fixed answer, everything else outside is refused
  // (map tiles, exercise pictures, the server).
  await context.route(
    (url) => !['localhost', '127.0.0.1'].includes(url.hostname),
    (route) =>
      route.request().url().includes('api.open-meteo.com/v1/forecast')
        ? route.fulfill({ json: forecastAnswer() })
        : route.abort(),
  )
}

/**
 * The app is drawn in the system's font, and CI's Linux has a wider one than Windows or Android.
 * `E2E_FONT=Verdana npm run e2e` tries a wide font on this machine, before CI finds out.
 */
const FONT = process.env.E2E_FONT

export async function importSeed(page: Page, seed: Seed) {
  await page.goto('/#/ajustes?secao=backup')
  if (FONT) await page.addStyleTag({ content: `:root, button, input, select, textarea { font-family: ${FONT}, sans-serif !important }` })
  await page
    .locator('input[type="file"][accept*="json"]')
    .setInputFiles({ name: 'dados-de-teste.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(seed.file)) })
  await expect(page.getByText(/registros importados/)).toBeVisible({ timeout: 30_000 })
}

/** Waits for the screen to be on: its title drawn and the page past its fade-in. */
export async function shown(page: Page) {
  await page.locator('main h1').first().waitFor({ state: 'visible', timeout: 15_000 })
  // The page stays see-through until its data is there (useReveal); other things are see-through for
  // good (a segmented control's pill, a picture that never loads here), so only the title's page counts.
  await page.waitForFunction(
    () => {
      const title = document.querySelector('main h1')
      return !!title && !title.closest('.opacity-0')
    },
    undefined,
    { timeout: 15_000 },
  )
  // A beat for the cards that read after the first paint (charts, live queries).
  await page.waitForTimeout(350)
}

/** What on the page reaches past the screen's right edge, when the page itself has grown wider than it. */
export function overflow(page: Page) {
  return page.evaluate(() => {
    // The layout clips sideways overflow so nothing can widen the page; undo that to see what would have.
    // (On the phone, the part between the bars clips it too, as it scrolls on its own.)
    const clips = [...document.querySelectorAll<HTMLElement>('[data-screen], main[data-scroller]')]
    for (const element of clips) element.style.overflow = 'visible'
    // The pagers keep the neighbouring day or tab drawn off to the side, out of reach: not an overflow.
    const hidden = [...document.querySelectorAll<HTMLElement>('[inert]')]
    for (const element of hidden) element.style.display = 'none'
    const width = document.documentElement.clientWidth
    const page = document.documentElement.scrollWidth
    const scrolls = (element: Element | null): boolean => {
      for (let node = element; node && node !== document.body; node = node.parentElement) {
        const style = getComputedStyle(node)
        if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) return true
      }
      return false
    }
    const culprits =
      page <= width + 1
        ? []
        : [...document.querySelectorAll<HTMLElement>('main *, nav *, [role="dialog"] *')]
            .filter((element) => {
              const box = element.getBoundingClientRect()
              return box.width > 0 && box.right > width + 1 && !scrolls(element.parentElement)
            })
            .slice(0, 4)
            .map((element) => `${element.tagName.toLowerCase()}.${String(element.className).slice(0, 80)}`)
    for (const element of hidden) element.style.display = ''
    for (const element of clips) element.style.overflow = ''
    return { page, width, culprits }
  })
}
