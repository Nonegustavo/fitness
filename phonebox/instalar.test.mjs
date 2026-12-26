import { describe, expect, it } from 'vitest'
import { changeSettings, widgetHtml, withoutPage, withPage } from './instalar.mjs'
import { PUSH_KEY } from './ponte.mjs'

/** PhoneBox's settings, cut short: what isn't ours has to come out as it went in. */
const settings = () => ({
  port: 8765,
  display: { theme: 'default', homePage: 'home' },
  pages: [
    { id: 'home', title: 'Home', icon: '🏠', enabled: true, widgets: [{ id: 'clock', type: 'clock', x: 0, y: 0, w: 6, h: 3 }] },
    { id: 'notas', title: 'Notas', icon: '🗒', enabled: false, widgets: [{ id: 'html', type: 'html', x: 0, y: 0, w: 4, h: 2, options: { html: '<p>minha' } }] },
  ],
})

describe('the page in PhoneBox', () => {
  it('goes after the others, on the whole screen, letting the swipe through', () => {
    const before = settings()
    const { pages, ...rest } = withPage(before, '<p>dia')
    expect({ ...rest, pages: pages.slice(0, -1) }).toEqual(settings())
    expect(pages.at(-1)).toMatchObject({ id: 'none', title: 'None', enabled: true })
    expect(pages.at(-1).widgets).toEqual([
      { id: 'dia', type: 'html', x: 0, y: 0, w: 12, h: 6, upright: { x: 0, y: 0, w: 6, h: 12 }, options: { html: '<p>dia', transparent: true, swipe: true } },
    ])
    expect(before).toEqual(settings())
  })

  it('keeps the name, the place and the size the user gave it when it is updated', () => {
    const { pages } = withPage(settings(), '<p>antes')
    const mine = pages.at(-1)
    const changed = {
      ...mine,
      title: 'Meu dia',
      widgets: [
        { ...mine.widgets[0], w: 8, options: { ...mine.widgets[0].options, transparent: false } },
        { id: 'clock', type: 'clock', x: 8, y: 0, w: 4, h: 2 },
      ],
    }
    const moved = { ...settings(), pages: [changed, ...settings().pages] }
    const after = withPage(moved, '<p>depois')
    expect(after.pages.map((page) => page.id)).toEqual(['none', 'home', 'notas'])
    expect(after.pages[0]).toEqual({
      ...changed,
      widgets: [{ ...changed.widgets[0], options: { html: '<p>depois', transparent: false, swipe: true } }, changed.widgets[1]],
    })
    // Another page's own HTML isn't touched.
    expect(after.pages.slice(1)).toEqual(settings().pages)
  })

  it('leaves without a trace', () => {
    expect(withoutPage(withPage(settings(), '<p>dia'))).toEqual(settings())
  })
})

describe('changing the settings', () => {
  const answer = (body, { status = 200, version = '41' } = {}) => new Response(JSON.stringify(body), { status, headers: { 'X-Config-Version': version } })

  it('writes over the version it read, and no other', async () => {
    const calls = []
    await changeSettings('http://box', withoutPage, async (url, init) => {
      calls.push([url, init])
      return answer(withPage(settings(), '<p>dia'))
    })
    const [, [url, save]] = calls
    expect([url, save.method, save.headers]).toEqual(['http://box/api/settings', 'PUT', { 'Content-Type': 'application/json', 'X-Config-Version': '41' }])
    expect(JSON.parse(save.body)).toEqual(settings())
  })

  it('says what PhoneBox answered when it refuses', async () => {
    const refuse = async (_url, init) => (init ? answer({ error: 'conflict' }, { status: 409 }) : answer(settings()))
    await expect(changeSettings('http://box', withoutPage, refuse)).rejects.toThrow('O PhoneBox não gravou a página (409): {"error":"conflict"}')
    await expect(changeSettings('http://box', withoutPage, async () => answer({}, { status: 500 }))).rejects.toThrow('O PhoneBox não mostrou os ajustes (500).')
  })
})

it('the widget goes whole: its fonts inside, and nothing to fetch', () => {
  const html = widgetHtml()
  expect(html.match(/@font-face/g)).toHaveLength(2)
  expect(html).not.toContain('/* fontes */')
  expect(html).not.toMatch(/https?:|<link|@import/)
  // It reads where the bridge writes.
  expect(html).toContain(`const KEY = '${PUSH_KEY}'`)
})
