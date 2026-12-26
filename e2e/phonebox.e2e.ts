import { expect, test, type Browser } from '@playwright/test'
import { widgetHtml } from '../phonebox/instalar.mjs'

/**
 * The None apps' page on the old phone on the desk (phonebox/widget.html), in a frame like the one PhoneBox gives
 * it: sandboxed, with only window.phonebox, which hands over what the bridge pushed.
 */

/** A stand-in for the start of PhoneBox's frame (HTML_PRELUDE in its widgets/pc.js, 0.13). */
const FRAME = `<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="dark">
<style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}</style>
<script>window.phonebox={on:function(kind,fn){addEventListener('message',function(e){if(e.data.kind===kind)fn(e.data.value)})}}</script>`

/** The old phone's screen (a POCO X3) less what PhoneBox keeps around a page. */
const LYING = { name: 'deitado', width: 826, height: 366 }
const UPRIGHT = { name: 'em pé', width: 359, height: 820 }

/** Saturday, 26 December 2026, 10:45 in Brasília. */
const NOW = Date.UTC(2026, 11, 26, 13, 45)

const DAY = {
  dia: '2026-12-26',
  treino: {
    proximo: { tipo: 'run', titulo: 'Leve 6 km', quando: 'Amanhã, 07:00', hoje: false },
    feitos: [{ tipo: 'gym', titulo: 'Treino B' }],
  },
  agua: { ml: 1250, metaMl: 3000, texto: '1,25 L', meta: '3 L' },
  habitos: {
    feitos: 1,
    total: 2,
    itens: [
      { nome: 'Leitura', estado: 'aberto', detalhe: '10/30 páginas', hora: '22:00' },
      { nome: 'Creatina', estado: 'feito', hora: '07:30' },
      { nome: 'Alongamento', estado: 'pulado' },
    ],
  },
  tarefas: {
    abertas: 1,
    feitas: 2,
    linhas: [
      { sinal: 'evento', texto: 'Almoço', hora: '12:30', nivel: 0 },
      { sinal: 'tarefa', marcas: '*', texto: 'Trocar <b>a lâmpada</b>', nivel: 1 },
    ],
  },
}

const LONG = 'Levar o carro para a revisão e https://exemplo.com.br/um-endereco-bem-comprido-que-nao-tem-onde-quebrar'
const FULL = {
  ...DAY,
  treino: { proximo: { ...DAY.treino.proximo, titulo: LONG }, feitos: Array(3).fill({ tipo: 'gym', titulo: LONG }) },
  agua: { ml: 12500, metaMl: 3000, texto: '12,5 L', meta: '3 L' },
  habitos: { feitos: 0, total: 14, itens: Array(14).fill({ nome: LONG, estado: 'aberto', detalhe: '3/8 copos · 1/3 na semana', hora: '07:30' }) },
  tarefas: { abertas: 30, feitas: 0, linhas: Array(30).fill({ sinal: 'tarefa', marcas: '*!?', texto: LONG, hora: '14:00', nivel: 3 }) },
}

async function open(browser: Browser, size: typeof LYING) {
  const context = await browser.newContext({ viewport: size, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' })
  await context.clock.install({ time: NOW })
  const page = await context.newPage()
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  await page.setContent('<iframe sandbox="allow-scripts" style="position:fixed;inset:0;width:100%;height:100%;border:0"></iframe>')
  await page.evaluate(
    (html) =>
      new Promise((done) => {
        const frame = document.querySelector('iframe')!
        frame.onload = done
        frame.srcdoc = html
      }),
    FRAME + widgetHtml(),
  )
  return {
    context,
    problems,
    widget: page.frameLocator('iframe'),
    frame: page.frames()[1],
    /** What PhoneBox tells its widgets when something is pushed: all it has, each with the time it came. */
    push: (data: unknown, at: number) =>
      page.evaluate((value) => document.querySelector('iframe')!.contentWindow!.postMessage({ kind: 'push', value }, '*'), {
        'outra.chave': { data: 1, at },
        ...(data ? { 'none.dia': { data, at } } : {}),
      }),
  }
}

test('PhoneBox: o dia dos dois apps', async ({ browser }) => {
  const { context, problems, widget, push } = await open(browser, LYING)
  const block = (name: string) => widget.locator('section', { has: widget.getByRole('heading', { name }) })
  await push(DAY, NOW)

  await expect(widget.getByRole('heading', { level: 1 })).toHaveText('sábado, 26 de dezembro')
  await expect(widget.getByText('atualizado às 10:45')).toBeVisible()
  await expect(block('Treino')).toContainText('Leve 6 kmAmanhã, 07:00')
  await expect(block('Treino').locator('p', { has: widget.getByRole('img', { name: 'feito' }) })).toHaveText('Treino B')
  await expect(block('Água')).toContainText('1,25 Lde 3 L')
  await expect(widget.getByRole('meter', { name: 'Água' })).toHaveAttribute('aria-valuenow', '1250')
  await expect(block('Hábitos').getByRole('heading')).toHaveText('Hábitos 1 de 2')
  // The time only for what is still to do.
  await expect(block('Hábitos').getByRole('listitem')).toHaveText(['Leitura22:00 · 10/30 páginas', 'Creatina', 'Alongamento'])
  await expect(block('Hábitos').getByRole('img')).toHaveCount(3)
  await expect(block('Tarefas').getByRole('heading')).toHaveText('Tarefas 1 aberta')
  // What the user wrote is text, whatever it looks like.
  await expect(block('Tarefas').getByRole('listitem')).toHaveText(['12:30 Almoço', '*Trocar <b>a lâmpada</b>'])

  const nothing = { ...DAY, treino: { feitos: [] }, habitos: { feitos: 0, total: 0, itens: [] }, tarefas: { abertas: 0, feitas: 2, linhas: [] } }
  await push(nothing, NOW)
  await expect(block('Treino')).toContainText('Nenhum treino marcado.')
  await expect(block('Hábitos')).toContainText('Nenhum hábito para hoje.')
  await expect(block('Tarefas')).toContainText('Tudo concluído por hoje.')
  await push({ ...nothing, tarefas: { abertas: 0, feitas: 0, linhas: [] } }, NOW)
  await expect(block('Tarefas')).toContainText('Nada anotado para hoje ainda.')

  expect(problems).toEqual([])
  await context.close()
})

test('PhoneBox: o que parou de chegar não passa por novo', async ({ browser }) => {
  const { context, problems, widget, push } = await open(browser, LYING)
  await push(undefined, NOW)
  await expect(widget.getByText('Esperando os dados do computador.')).toBeVisible()

  await push(DAY, NOW)
  await expect(widget.getByText('Leitura')).toBeVisible()
  await context.clock.fastForward('09:00')
  await expect(widget.getByText('atualizado às 10:45')).toBeVisible()
  await context.clock.fastForward('02:00')
  await expect(widget.getByText('sem atualizar desde 10:45')).toBeVisible()
  await expect(widget.getByText('Leitura')).toBeVisible()

  // Past midnight, the day on screen is yesterday's.
  await context.clock.fastForward('13:30:00')
  await expect(widget.getByText('Esperando o dia de hoje. O último resumo chegou em 26/12, às 10:45.')).toBeVisible()
  await expect(widget.getByText('Leitura')).toBeHidden()
  await push({ ...DAY, dia: '2026-12-27' }, NOW + 14 * 3_600_000)
  await expect(widget.getByRole('heading', { level: 1 })).toHaveText('domingo, 27 de dezembro')
  await expect(widget.getByText('atualizado às 00:45')).toBeVisible()

  expect(problems).toEqual([])
  await context.close()
})

for (const size of [LYING, UPRIGHT]) {
  test(`PhoneBox: um dia cheio cabe na tela, ${size.name}`, async ({ browser }) => {
    const { context, problems, widget, frame, push } = await open(browser, size)
    await push(FULL, NOW)
    await expect(widget.getByText('30 abertas')).toBeVisible()
    const { fonts, page, blocks } = await frame.evaluate(async () => {
      await document.fonts.ready
      const root = document.documentElement
      return {
        fonts: [...document.fonts].map((font) => font.status),
        page: [root.scrollWidth, root.scrollHeight],
        blocks: [...document.querySelectorAll('section')].map((section) => {
          const { top, bottom, left, right, height } = section.getBoundingClientRect()
          const inside = section.querySelector('.scroll') ?? section
          return { name: section.id, top, bottom, left, right, height, wide: inside.scrollWidth - inside.clientWidth }
        }),
      }
    })
    expect(fonts).toEqual(['loaded', 'loaded'])
    expect(page).toEqual([size.width, size.height])
    for (const block of blocks) {
      expect.soft(block, `${block.name} passou da tela ou ficou espremido`).toMatchObject({ wide: 0 })
      expect.soft(Math.min(block.top, block.left, size.height - block.bottom, size.width - block.right), block.name).toBeGreaterThanOrEqual(0)
      expect.soft(block.height, `${block.name} ficou espremido`).toBeGreaterThan(110)
    }
    expect(problems).toEqual([])
    await context.close()
  })
}
