import { FunctionError, invokeFunction } from '../../sync/functions'
import { askGarmin, canAskFromPhone, PhoneTokenError } from './phoneToken'

/** A failed Garmin call. The message reads well as is; `missing` names the secret to add. */
export class GarminError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly missing?: 'key' | 'calendar',
    /** The function couldn't get Garmin's access token; the phone can ask for it (./phoneToken.ts). */
    readonly needsToken = false,
  ) {
    super(message)
  }
}

/** A whole activity file can take a while on a phone's connection; past this, the sync gives up for now. */
const TIMEOUT_MS = 60_000

/** One call to the `garmin` function (supabase/functions), which holds the personal API key. */
async function callOnce<T>(body: object): Promise<T> {
  try {
    return await invokeFunction<T>('garmin', body, {
      unconfigured: 'Configure a sincronização para usar o Garmin.',
      fallback: 'O Garmin não respondeu.',
      timeoutMs: TIMEOUT_MS,
    })
  } catch (error) {
    if (!(error instanceof FunctionError)) throw error
    const missing = error.payload.missing
    throw new GarminError(
      error.message,
      error.status,
      missing === 'key' || missing === 'calendar' ? missing : undefined,
      error.payload.needsToken === true,
    )
  }
}

let renewing: Promise<void> | undefined

/**
 * Gets Garmin's access token over the phone's connection and hands it to the function (see
 * ./phoneToken.ts). One at a time: the sync's parallel calls all wait for the same request.
 */
export function renewFromPhone(): Promise<void> {
  renewing ??= (async () => {
    try {
      let key: string | undefined
      try {
        key = (await callOnce<{ key?: string }>({ tokenKey: true })).key
      } catch (error) {
        // 409: another call already brought a fresh token.
        if (error instanceof GarminError && error.status === 409) return
        throw error
      }
      if (!key) throw new GarminError('O servidor não entregou a chave do Garmin.')
      const token = await askGarmin(key)
      await callOnce({ saveToken: token })
    } catch (error) {
      if (error instanceof PhoneTokenError) throw new GarminError(error.message, 502)
      throw error
    }
  })().finally(() => {
    renewing = undefined
  })
  return renewing
}

/** Calls the function; when it couldn't get Garmin's token and this is the phone, asks for it here once and tries again. */
async function call<T>(body: object): Promise<T> {
  try {
    return await callOnce<T>(body)
  } catch (error) {
    if (!(error instanceof GarminError) || !error.needsToken || !canAskFromPhone()) throw error
    await renewFromPhone()
    return callOnce<T>(body)
  }
}

export const garminGet = <T>(path: string, query?: Record<string, string | number>) => call<T | null>({ path, query })

/** The activity's original file, which Garmin sends inside a zip. */
export async function garminFile(activityId: number): Promise<Uint8Array> {
  const blob = await call<Blob>({ path: `/download-service/files/activity/${activityId}` })
  return new Uint8Array(await blob.arrayBuffer())
}

/** The published Garmin Connect calendar, as iCal text. */
export const garminCalendar = () => call<string>({ calendar: true })

/** The published calendar's link, for the Android app's check in the background (src/features/sisrun/watch.ts). */
export const garminCalendarLink = () => call<{ url?: string }>({ calendarLink: true })

/** Turns "no data" (404) into null, so one missing piece doesn't fail a whole sync. */
export async function orNull<T>(request: Promise<T>): Promise<T | null> {
  try {
    return await request
  } catch (error) {
    if (error instanceof GarminError && error.status === 404) return null
    throw error
  }
}
