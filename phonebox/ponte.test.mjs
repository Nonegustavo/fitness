import { execFile } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { bridge } from './ponte.mjs'

const DAY = JSON.stringify({ dia: '2026-12-26', agua: { ml: 1250, texto: '1,25 L' }, habitos: { itens: [{ nome: 'Meditação' }] } })

const cleanups = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

/** A server on this machine that answers with `answer` and keeps what it was asked. */
async function server(answer) {
  const asked = []
  const http = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    asked.push({ call: `${req.method} ${req.url}`, headers: req.headers, body })
    const { status = 200, headers = {}, text = '' } = answer(req)
    res.writeHead(status, headers).end(text)
  })
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve))
  const stop = () => new Promise((resolve) => (http.close(resolve), http.closeAllConnections()))
  cleanups.push(stop)
  return { url: `http://127.0.0.1:${http.address().port}`, asked, stop }
}

/** PhoneBox with nothing in it yet, and the function with the day. */
const phoneBox = () => server((req) => (req.method === 'GET' ? { status: 404 } : { text: '{}' }))
const summary = (answer = { text: DAY }) => server(() => answer)

const config = (server, box) => ({ funcao: `${server.url}/functions/v1/phonebox`, chave: 'chave-de-teste', phonebox: box.url })

describe('the bridge', () => {
  it('gives PhoneBox the day as the function wrote it', async () => {
    const [fit, box] = await Promise.all([summary(), phoneBox()])
    expect(await bridge(config(fit, box))).toBe('Resumo de 2026-12-26 entregue ao PhoneBox.')
    expect(fit.asked.map(({ call, headers }) => [call, headers['x-chave']])).toEqual([['GET /functions/v1/phonebox', 'chave-de-teste']])
    const push = box.asked.at(-1)
    expect(push.call).toBe('POST /api/push/none.dia?ttl=86400')
    expect(push.headers['content-type']).toBe('application/json')
    expect(push.body).toBe(DAY)
    // The key is the function's business only.
    expect(JSON.stringify(box.asked)).not.toContain('chave-de-teste')
  })

  it('reads nothing with PhoneBox closed', async () => {
    const [fit, box] = await Promise.all([summary(), phoneBox()])
    await box.stop()
    expect(await bridge(config(fit, box))).toBe('O PhoneBox está fechado: nada a fazer.')
    expect(fit.asked).toEqual([])
  })

  it('leaves what PhoneBox has when the function fails, and says why', async () => {
    const box = await phoneBox()
    const failures = [
      [{ status: 401, text: '{"erro":"Chave inválida"}' }, 'O servidor respondeu 401: {"erro":"Chave inválida"}'],
      [{ text: '{"outra":"coisa"}' }, 'O servidor respondeu, mas não com o resumo do dia.'],
      [{ text: '<html>' }, /JSON/],
    ]
    for (const [answer, message] of failures) await expect(bridge(config(await summary(answer), box))).rejects.toThrow(message)
    const gone = await summary()
    await gone.stop()
    await expect(bridge(config(gone, box))).rejects.toThrow('Não consegui falar com o servidor: ')
    expect(box.asked.every(({ call }) => call.startsWith('GET '))).toBe(true)
  })

  it('takes the key nowhere else', async () => {
    const [elsewhere, box] = await Promise.all([summary(), phoneBox()])
    const moved = await summary({ status: 302, headers: { Location: elsewhere.url } })
    await expect(bridge(config(moved, box))).rejects.toThrow('Não consegui falar com o servidor: ')
    expect(elsewhere.asked).toEqual([])
  })

  it('says when PhoneBox refuses the day', async () => {
    const box = await server((req) => (req.method === 'GET' ? {} : { status: 413, text: 'too large' }))
    await expect(bridge(config(await summary(), box))).rejects.toThrow('O PhoneBox não aceitou o resumo (413): too large')
  })
})

it('runs on its own next to its config, as the scheduled task runs it', async () => {
  const [fit, refused, box] = await Promise.all([summary(), summary({ status: 500, text: 'fora do ar' }), phoneBox()])
  const folder = mkdtempSync(join(tmpdir(), 'none-phonebox-'))
  cleanups.push(() => rmSync(folder, { recursive: true, force: true }))
  copyFileSync(fileURLToPath(new URL('./ponte.mjs', import.meta.url)), join(folder, 'ponte.mjs'))
  const run = (settings) => {
    writeFileSync(join(folder, 'config.json'), JSON.stringify(settings))
    return new Promise((resolve) => execFile(process.execPath, [join(folder, 'ponte.mjs')], (error, out, err) => resolve([error?.code ?? 0, (out + err).trim()])))
  }
  expect(await run(config(fit, box))).toEqual([0, 'Resumo de 2026-12-26 entregue ao PhoneBox.'])
  expect(await run(config(refused, box))).toEqual([1, 'O servidor respondeu 500: fora do ar'])
})
