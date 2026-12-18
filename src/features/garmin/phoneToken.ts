import { Capacitor, CapacitorHttp } from '@capacitor/core'

/**
 * Since December 2026 Garmin answers 500 when its 24-hour access token is asked for from a cloud
 * server (the `garmin` function, on Supabase), while the same request from a home or mobile
 * connection works, and the token then works from the cloud. So when the function says it couldn't
 * get one (`needsToken`), the Android app asks Garmin itself, over the phone's own connection, and
 * hands the token to the function, which keeps it as it keeps its own.
 *
 * The key comes from the function only for this request and is never stored on the phone. The
 * request goes through Capacitor's native HTTP (part of the Capacitor runtime, no new APK): Garmin
 * doesn't answer browsers, so the computer can't do this and leans on the token the phone got.
 */

const TOKEN_URL = 'https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token'

/** Whether this device can ask Garmin directly. */
export const canAskFromPhone = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('CapacitorHttp')

/** The token in Garmin's answer: the bare JWT, or quoted, or wrapped in JSON (as the function reads it). */
export function tokenFromAnswer(data: unknown): string | undefined {
  let value: unknown = data
  if (typeof value === 'string') {
    const text = value.trim()
    if (text.startsWith('{')) {
      try {
        value = JSON.parse(text)
      } catch {
        return undefined
      }
    } else value = text.replace(/^"|"$/g, '')
  }
  if (value !== null && typeof value === 'object') {
    const object = value as { access_token?: unknown; token?: unknown }
    value = object.access_token ?? object.token
  }
  return typeof value === 'string' && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(value) ? value : undefined
}

/** What went wrong when the phone asked Garmin, in the app's words. */
export class PhoneTokenError extends Error {
  constructor(
    message: string,
    readonly garminStatus?: number,
  ) {
    super(message)
  }
}

/** Garmin's answer to the phone's request, turned into the token or an error. */
export function readAnswer(status: number, data: unknown): string {
  if (status === 401 || status === 403) {
    throw new PhoneTokenError('O Garmin recusou a chave. Confira GARMIN_API_KEY nos segredos do Supabase; ela pode ter vencido.', status)
  }
  if (status === 429) throw new PhoneTokenError('O Garmin pediu uma pausa. Tente de novo mais tarde.', status)
  if (status < 200 || status >= 300) {
    throw new PhoneTokenError(`O Garmin não deu acesso nem pedido pelo celular (erro ${status}). Se o celular usa VPN, desligue e tente de novo.`, status)
  }
  const token = tokenFromAnswer(data)
  if (!token) throw new PhoneTokenError('Resposta inesperada do Garmin ao pedir acesso.')
  return token
}

/** Asks Garmin for a token with the key, over the phone's connection. */
export async function askGarmin(key: string): Promise<string> {
  let response: { status: number; data: unknown }
  try {
    response = await CapacitorHttp.post({
      url: TOKEN_URL,
      headers: { Authorization: `ApiKey ${key}` },
      responseType: 'text',
      connectTimeout: 20_000,
      readTimeout: 20_000,
    })
  } catch {
    throw new PhoneTokenError('O celular não conseguiu falar com o Garmin. Confira a internet.')
  }
  return readAnswer(response.status, response.data)
}
