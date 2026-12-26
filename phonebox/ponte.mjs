// Takes the user's day (the function supabase/functions/phonebox) to the PhoneBox on this computer, which
// shows it on the old phone on the desk (widget.html). The Task Scheduler runs it every few minutes, from
// the copy that instalar.mjs leaves outside the repository. By hand it says what happened:
//        node %USERPROFILE%\.none-phonebox\ponte.mjs
import { readFileSync } from 'node:fs'

/** Where the day goes in PhoneBox (POST /api/push/<key>): widget.html reads it from there. */
export const PUSH_KEY = 'none.dia'

/** PhoneBox keeps what it is given through restarts. A day without news, and it forgets the day it has. */
const TTL_SEC = 24 * 60 * 60

/** The reason of a failed call: fetch itself only says "fetch failed", with the reason inside. */
const reason = (error) => error.cause?.message || error.cause?.code || error.message

/**
 * Reads the day and gives it to PhoneBox, saying what was done. With PhoneBox closed, nothing is read. What
 * goes wrong is thrown, and the phone keeps showing what it had, with the time it is from.
 */
export async function bridge({ funcao, chave, phonebox }, request = fetch) {
  const target = `${phonebox}/api/push/${PUSH_KEY}`
  try {
    await request(target, { signal: AbortSignal.timeout(5_000) })
  } catch {
    return 'O PhoneBox está fechado: nada a fazer.'
  }

  let answer
  try {
    // The key goes to the function and nowhere it might redirect to.
    answer = await request(funcao, { headers: { 'X-Chave': chave }, redirect: 'error', signal: AbortSignal.timeout(20_000) })
  } catch (error) {
    throw new Error(`Não consegui falar com o servidor: ${reason(error)}`)
  }
  const body = await answer.text()
  if (!answer.ok) throw new Error(`O servidor respondeu ${answer.status}: ${body.slice(0, 200)}`)
  const { dia } = JSON.parse(body)
  if (typeof dia !== 'string') throw new Error('O servidor respondeu, mas não com o resumo do dia.')

  const push = await request(`${target}?ttl=${TTL_SEC}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: AbortSignal.timeout(5_000),
  })
  if (!push.ok) throw new Error(`O PhoneBox não aceitou o resumo (${push.status}): ${(await push.text()).slice(0, 200)}`)
  return `Resumo de ${dia} entregue ao PhoneBox.`
}

if (import.meta.main) {
  try {
    console.log(await bridge(JSON.parse(readFileSync(new URL('./config.json', import.meta.url), 'utf8'))))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
