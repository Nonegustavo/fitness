// Supabase Edge Function: the app's door to the Garmin Connect Personal API. Garmin doesn't
// answer browsers (no CORS), and the personal key must stay private, so it lives in the
// project's secrets (GARMIN_API_KEY). Only the signed-in owner can call this, and only for
// the reads the app needs. GARMIN_CALENDAR_URL, optional, is the published Garmin Connect
// calendar (iCal) with the planned workouts.
//
// Since December 2026 Garmin answers 500 when the 24-hour access token is asked for from a cloud
// server, while the same request from a home or mobile connection works, and the token then works
// from the cloud. So when the function can't get a token, it says so (`needsToken`), and the
// Android app asks Garmin for one over the phone's connection (src/features/garmin/phoneToken.ts):
// it gets the key from here (`tokenKey`, only while there is no fresh token), and hands the token
// back (`saveToken`), which is kept like the function's own.
import { isOtherAppToken } from '../_shared/appToken.ts'

const BASE = 'https://personal.connectapi.garmin.com'
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token'

const ALLOWED = [
  /^\/activitylist-service\/activities\/search\/activities$/,
  /^\/activity-service\/activity\/\d+\/workouts$/,
  /^\/download-service\/files\/activity\/\d+$/,
  /^\/sleep-service\/sleep\/dailySleepSummariesByDate$/,
  /^\/hrv-service\/hrv\/daily\/\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2}$/,
  /^\/usersummary-service\/v2\/dailysummaries$/,
]

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

/** The signed-in user calling, with the headers that act as them on the project's API. */
interface Caller {
  id: string
  headers: { Authorization: string; apikey: string }
}

/** Same check as analyze-meal: the caller must be a signed-in user of this project, in the app. */
async function signedInCaller(req: Request): Promise<Caller | undefined> {
  const authorization = req.headers.get('Authorization')
  const apikey = req.headers.get('apikey')
  if (!authorization || !apikey || isOtherAppToken(authorization)) return undefined
  try {
    const response = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/user`, {
      headers: { Authorization: authorization, apikey },
    })
    if (!response.ok) return undefined
    const user = (await response.json()) as { id?: unknown }
    return typeof user.id === 'string' ? { id: user.id, headers: { Authorization: authorization, apikey } } : undefined
  } catch {
    return undefined
  }
}

class GarminError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly garminStatus?: number,
    /** The phone can ask Garmin for the token instead (see the top of this file). */
    readonly needsToken = false,
  ) {
    super(message)
  }
}

/** The JWT's expiry (ms), read from its payload. */
function expiry(jwt: string): number | undefined {
  try {
    const payload = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return typeof payload.exp === 'number' ? payload.exp * 1000 : undefined
  } catch {
    return undefined
  }
}

interface Token {
  value: string
  expiresAt: number
}

const fresh = (t: Token | undefined): t is Token => !!t && t.expiresAt - 5 * 60_000 > Date.now()

const tokenTable = () => `${Deno.env.get('SUPABASE_URL')}/rest/v1/garmin_token`

// The access token lasts 24 h. The function starts cold on most calls, so besides this copy in
// memory the token is kept in the caller's own row of garmin_token (see its migration). If that
// table fails, the function still works, only asking Garmin for a new token more often.
let token: Token | undefined

async function storedToken(caller: Caller): Promise<Token | undefined> {
  try {
    const response = await fetch(`${tokenTable()}?select=token,expires_at`, { headers: caller.headers })
    if (!response.ok) return undefined
    const [row] = (await response.json()) as { token?: string; expires_at?: string }[]
    return row?.token && row.expires_at ? { value: row.token, expiresAt: Date.parse(row.expires_at) } : undefined
  } catch {
    return undefined
  }
}

async function storeToken(caller: Caller, value: Token): Promise<void> {
  try {
    await fetch(`${tokenTable()}?on_conflict=user_id`, {
      method: 'POST',
      headers: { ...caller.headers, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ user_id: caller.id, token: value.value, expires_at: new Date(value.expiresAt).toISOString() }),
    })
  } catch {
    // The copy in memory still serves this call.
  }
}

/** The token in a Garmin answer: the bare JWT, or quoted, or wrapped in JSON. */
function parseToken(text: string): Token | undefined {
  const trimmed = text.trim()
  let value: unknown
  try {
    value = trimmed.startsWith('{') ? (JSON.parse(trimmed).access_token ?? JSON.parse(trimmed).token) : trimmed.replace(/^"|"$/g, '')
  } catch {
    return undefined
  }
  if (typeof value !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(value)) return undefined
  return { value, expiresAt: expiry(value) ?? Date.now() + 23 * 3_600_000 }
}

/** What the function says when Garmin won't give it a token and the phone can ask instead. */
const NEEDS_PHONE =
  'O Garmin não está dando acesso pedido da nuvem. Abra o NoneFit no celular: ele pede o acesso pela internet do aparelho.'

async function accessToken(key: string, caller: Caller, renew = false, used?: string): Promise<string> {
  if (!renew) {
    if (fresh(token)) return token.value
  }
  // Read the kept token also when renewing: the phone may have just saved a new one.
  const stored = await storedToken(caller)
  if (fresh(stored) && stored.value !== used) {
    token = stored
    return stored.value
  }
  if (renew && used) {
    // Garmin turned the kept token down: mark it spent, so the phone may ask for a new one.
    token = undefined
    if (stored?.value === used) await storeToken(caller, { value: used, expiresAt: Date.now() })
  }
  let response: Response
  try {
    response = await fetch(`${BASE}${TOKEN_PATH}`, { method: 'POST', headers: { Authorization: `ApiKey ${key}` } })
  } catch (error) {
    console.error('Garmin: falha ao pedir acesso', error)
    throw new GarminError(NEEDS_PHONE, 502, undefined, true)
  }
  if (!response.ok) await logFailure('token', response)
  if (response.status === 401 || response.status === 403) {
    throw new GarminError('O Garmin recusou a chave. Confira GARMIN_API_KEY nos segredos do Supabase; ela pode ter vencido.', 502, response.status)
  }
  if (response.status === 429) throw upstream(429)
  if (!response.ok) throw new GarminError(NEEDS_PHONE, 502, response.status, true)
  const parsed = parseToken(await response.text())
  if (!parsed) throw new GarminError('Resposta inesperada do Garmin ao pedir acesso.', 502)
  token = parsed
  await storeToken(caller, token)
  return parsed.value
}

/** Keeps a token the phone got from Garmin. Only a token that reads as one and is still valid. */
async function saveTokenFromPhone(caller: Caller, value: unknown): Promise<Response> {
  const parsed = typeof value === 'string' ? parseToken(value) : undefined
  if (!parsed || !fresh(parsed)) return json({ error: 'Esse acesso do Garmin não é válido.' }, 400)
  token = parsed
  await storeToken(caller, parsed)
  return json({ ok: true, expiresAt: new Date(parsed.expiresAt).toISOString() })
}

/**
 * The key, for the phone to ask Garmin for a token over its own connection. Only while there is no
 * fresh token, so a working sync never hands it out.
 */
async function keyForPhone(caller: Caller, key: string): Promise<Response> {
  const stored = await storedToken(caller)
  if (fresh(stored)) return json({ error: 'O acesso do Garmin ainda vale.', fresh: true }, 409)
  return json({ key })
}

function upstream(status: number, step?: string): GarminError {
  if (status === 429) return new GarminError('O Garmin pediu uma pausa. Tente de novo mais tarde.', 429, status)
  if (status === 400) return new GarminError('O Garmin recusou o pedido; o período pode ser longo demais.', 502, status)
  if (status === 404) return new GarminError('O Garmin não tem esse dado.', 404, status)
  return new GarminError(`O Garmin respondeu com erro (${status})${step ? ` ${step}` : ''}.`, 502, status)
}

/**
 * Writes Garmin's refusal to the function's logs (Supabase › Edge Functions › garmin › Logs): the
 * step, the status and the start of Garmin's answer, which never carries the key or the token.
 */
async function logFailure(step: string, response: Response): Promise<void> {
  const text = await response
    .clone()
    .text()
    .catch(() => '')
  console.error(`Garmin falhou (${step}): ${response.status} ${response.statusText} ${text.slice(0, 500)}`)
}

async function garmin(path: string, query: Record<string, unknown>, key: string, caller: Caller): Promise<Response> {
  const url = new URL(path, BASE)
  for (const [name, value] of Object.entries(query)) {
    if (['string', 'number', 'boolean'].includes(typeof value)) url.searchParams.set(name, String(value))
  }
  let used: string | undefined
  const get = async (renew: boolean) => {
    used = await accessToken(key, caller, renew, used)
    return fetch(url, { headers: { Authorization: `Bearer ${used}`, Accept: 'application/json, */*' } })
  }
  let response = await get(false)
  // A token revoked or expired early: ask for a new one once.
  if (response.status === 401) response = await get(true)
  if (response.status === 204) return json(null)
  if (!response.ok) {
    await logFailure(path, response)
    throw upstream(response.status)
  }
  const type = response.headers.get('Content-Type') ?? ''
  if (type.includes('json')) return json(await response.json())
  // Files (the .FIT inside a zip): octet-stream, so the app's client hands them over as a Blob.
  return new Response(await response.arrayBuffer(), {
    headers: { ...CORS, 'Content-Type': 'application/octet-stream' },
  })
}

const noCalendar = () => json({ error: 'O link do calendário do Garmin não está nos segredos.', missing: 'calendar' }, 404)

async function calendar(): Promise<Response> {
  const url = Deno.env.get('GARMIN_CALENDAR_URL')
  if (!url) return noCalendar()
  const response = await fetch(url, { headers: { Accept: 'text/calendar, */*' } })
  if (!response.ok) throw upstream(response.status)
  return new Response(await response.text(), { headers: { ...CORS, 'Content-Type': 'text/plain; charset=utf-8' } })
}

/**
 * The published calendar's link itself, for the Android app to check the calendar in the background
 * (and tell when the coach sends new workouts) with no session. Only to the signed-in owner, as
 * everything here; the link only reads the calendar.
 */
function calendarLink(): Response {
  const url = Deno.env.get('GARMIN_CALENDAR_URL')
  return url ? json({ url }) : noCalendar()
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405)
  const caller = await signedInCaller(req)
  if (!caller) return json({ error: 'Entre na sua conta para usar o Garmin.' }, 401)

  const body = (await req.json().catch(() => ({}))) as {
    path?: unknown
    query?: unknown
    calendar?: unknown
    calendarLink?: unknown
    tokenKey?: unknown
    saveToken?: unknown
  }
  try {
    if (body.calendar === true) return await calendar()
    if (body.calendarLink === true) return calendarLink()
    const key = Deno.env.get('GARMIN_API_KEY')
    if (!key) return json({ error: 'Falta a chave GARMIN_API_KEY nos segredos das funções do Supabase.', missing: 'key' }, 500)
    if (body.saveToken !== undefined) return await saveTokenFromPhone(caller, body.saveToken)
    if (body.tokenKey === true) return await keyForPhone(caller, key)
    const path = typeof body.path === 'string' ? body.path : ''
    if (!ALLOWED.some((pattern) => pattern.test(path))) return json({ error: 'Consulta não permitida.' }, 400)
    const query = typeof body.query === 'object' && body.query !== null ? (body.query as Record<string, unknown>) : {}
    return await garmin(path, query, key, caller)
  } catch (error) {
    if (error instanceof GarminError) {
      return json({ error: error.message, garminStatus: error.garminStatus, needsToken: error.needsToken || undefined }, error.status)
    }
    console.error('Garmin: falha ao conectar', error)
    return json({ error: 'Não foi possível falar com o Garmin.' }, 502)
  }
})
