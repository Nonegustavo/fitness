import { expect, test, type Page } from '@playwright/test'
import { contextOptions, IGNORED, importSeed, offline, overflow, shown, SIZES } from './app'
import { buildSeed } from './seed'

/**
 * The side handle's panel (painel.html), a page of its own over the app's database: a workout done from it
 * shows in the app, and the other way around; the widgets fold, and are added and taken out in the panel itself.
 */

// A button that isn't there fails the test soon, not at its end.
test.use({ actionTimeout: 15_000 })

const widget = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

test('painel: treino, hábitos, água e edição, junto com o app', async ({ browser }) => {
  const context = await browser.newContext(contextOptions(SIZES[0]))
  await offline(context)
  const app = await context.newPage()
  const panel = await context.newPage()
  const problems: string[] = []
  for (const [name, page] of [['app', app], ['painel', panel]] as const) {
    page.on('pageerror', (error) => problems.push(`${name}: ${error.message}`))
    page.on('console', (message) => {
      if (message.type() === 'error' && !IGNORED.some((pattern) => pattern.test(message.text()))) problems.push(`${name}: ${message.text()}`)
    })
  }
  await importSeed(app, buildSeed())
  await app.goto('/#/')
  await shown(app)

  await panel.goto('/painel.html')
  const workout = widget(panel, 'Treino')
  await test.step('começa o treino e conclui uma série no painel; o app mostra o treino e o descanso', async () => {
    await workout.getByRole('button', { name: 'Escolher outro' }).click()
    await panel.getByRole('dialog', { name: 'Começar qual treino?' }).getByRole('button', { name: /Pernas/ }).click()
    // The warm-up first; what follows is checked on the first working set.
    await workout.getByRole('button', { name: 'Concluir aquecimento' }).click()
    await workout.getByRole('button', { name: 'Concluir série' }).waitFor()
    await panel.waitForTimeout(700)
    const reps = workout.getByRole('textbox', { name: 'Mudar as repetições' })
    const before = Number(await reps.inputValue())
    // Two quick taps count two, before the database brings the first back.
    await workout.getByRole('button', { name: 'Aumentar as repetições' }).dblclick()
    await expect(reps).toHaveValue(String(before + 2))
    await workout.getByRole('button', { name: 'Concluir série' }).click()
    await expect(workout.getByRole('button', { name: /^Ver a série 1/ })).toContainText(`×${before + 2}`)
    await expect(workout.getByRole('timer', { name: 'Descanso' })).toBeVisible()
    await expect(app.getByRole('timer', { name: 'Descanso' })).toBeVisible()
    await expect(app.getByText(/em andamento/i).first()).toBeVisible()
  })

  await test.step('o descanso pulado no app some do painel; a série feita se vê sem desmarcar, e a desmarcada volta', async () => {
    await app.getByRole('timer', { name: 'Descanso' }).getByRole('button', { name: 'Pular' }).click()
    await expect(workout.getByRole('timer', { name: 'Descanso' })).toBeHidden()
    await expect(workout.getByText(/^Próximo descanso:/)).toBeVisible()
    await workout.getByRole('button', { name: /^Ver a série 1/ }).click()
    const check = workout.getByRole('button', { name: 'Desmarcar série 1' })
    await expect(check).toHaveAttribute('aria-pressed', 'true')
    const rir = workout.getByRole('group', { name: 'Repetições na reserva da série 1' }).getByRole('button', { name: '2', exact: true })
    await rir.click()
    await expect(rir).toHaveAttribute('aria-pressed', 'true')
    await check.click()
    await expect(workout.getByRole('button', { name: 'Concluir série' })).toHaveAttribute('aria-pressed', 'false')
    await panel.getByRole('button', { name: 'Desfazer' }).click()
    await expect(check).toBeVisible()
  })

  await test.step('recolhe um widget, que continua recolhido ao reabrir', async () => {
    const title = widget(panel, 'Hábitos').getByRole('button', { name: /^Hábitos/ })
    await expect(title).toHaveAttribute('aria-expanded', 'true')
    await title.click()
    await expect(title).toHaveAttribute('aria-expanded', 'false')
    await panel.reload()
    await expect(widget(panel, 'Hábitos').getByRole('button', { name: /^Hábitos/ })).toHaveAttribute('aria-expanded', 'false')
  })

  await test.step('adiciona e tira widgets no próprio painel', async () => {
    await expect(widget(panel, 'Água')).toBeHidden()
    await panel.getByRole('button', { name: 'Editar painel' }).click()
    await panel.getByRole('button', { name: 'Adicionar Água' }).click()
    await panel.getByRole('button', { name: 'Tirar Agora' }).click()
    await panel.getByRole('button', { name: 'Pronto' }).click()
    await expect(widget(panel, 'Agora')).toBeHidden()
    await widget(panel, 'Água').getByRole('button', { name: /^Adicionar Copo/ }).click()
    await expect(panel.getByText(/^\+250 ml de água/)).toBeVisible()
  })

  await test.step('mostra o sono, o clima, os próximos treinos, a prontidão e o peso', async () => {
    await panel.getByRole('button', { name: 'Editar painel' }).click()
    // The shortcuts below have buttons of the same names (Sono, Clima, Peso).
    const widgets = panel.locator('section').filter({ hasText: 'Widgets, nesta ordem' })
    for (const name of ['Sono', 'Clima', 'Próximos treinos', 'Prontidão', 'Peso']) {
      await widgets.getByRole('button', { name: `Adicionar ${name}`, exact: true }).click()
    }
    await panel.getByRole('button', { name: 'Pronto' }).click()
    await expect(widget(panel, 'Sono').getByRole('link', { name: 'Detalhes do sono' })).toBeVisible()
    await expect(widget(panel, 'Clima').getByText(/^-?\d+°$/).first()).toBeVisible()
    await expect(widget(panel, 'Próximos treinos').getByRole('link', { name: 'Calendário' })).toBeVisible()
    await expect(widget(panel, 'Prontidão').getByRole('link', { name: 'Recuperação' })).toBeVisible()
    await expect(widget(panel, 'Peso').getByText(/^\d+,\dkg$/).first()).toBeVisible()
  })

  const wide = await overflow(panel)
  expect.soft(wide.page, `o painel ficou mais largo que a tela (${wide.culprits.join(' | ')})`).toBeLessThanOrEqual(wide.width + 1)
  expect.soft(problems, 'erros nas páginas').toEqual([])
  await context.close()
})
