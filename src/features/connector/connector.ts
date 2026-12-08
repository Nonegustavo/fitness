// The Claude connector, on the app's side: the screen where Claude's sign-in asks for access
// (Supabase Auth's OAuth 2.1 server sends it here) and the address to add in Claude. The server side
// is supabase/functions/mcp.
import { describeSyncError, errorText, type SyncProblem } from '../../sync/errors'

/** The connector's screen. */
export const CONNECTOR_ROUTE = '/analise/conector'

/** The address added in Claude: the project's `mcp` function. */
export const connectorAddress = (supabaseUrl: string): string => `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/mcp`

/**
 * Supabase Auth sends the consent to the Site URL plus the Authorization Path, with
 * `?authorization_id=…` after it, but the app's screens are in the hash. The address to put in place
 * before the router reads it; undefined when this isn't one (or the hash already has it).
 */
export function consentAddress({ pathname, search }: { pathname: string; search: string }): string | undefined {
  const params = new URLSearchParams(search)
  const id = params.get('authorization_id')
  if (!id) return undefined
  params.delete('authorization_id')
  const rest = params.toString()
  return `${pathname}${rest ? `?${rest}` : ''}#${CONNECTOR_ROUTE}?authorization_id=${encodeURIComponent(id)}`
}

/** Where the answer goes back to, for the screen to name it. */
export function redirectHost(redirectUri: string): string {
  try {
    return new URL(redirectUri).host
  } catch {
    return redirectUri
  }
}

/** Claude's own sign-in callback (claude.ai, claude.com): anything else gets a warning on the screen. */
export function isClaude(redirectUri: string): boolean {
  try {
    const { protocol, hostname } = new URL(redirectUri)
    return protocol === 'https:' && /(^|\.)claude\.(ai|com)$/.test(hostname)
  } catch {
    return false
  }
}

/** A failed answer to Supabase Auth, in Portuguese. */
export function consentProblem(error: unknown): SyncProblem {
  const raw = errorText(error ?? '').trim()
  if (/not found|expired/i.test(raw)) {
    return { message: 'Este pedido expirou ou já foi respondido. Volte ao Claude e conecte de novo.', detail: raw }
  }
  if (/origin/i.test(raw)) {
    return { message: 'O Supabase só aceita a resposta no endereço do site (o Site URL nos ajustes de Auth).', detail: raw }
  }
  return describeSyncError(error ?? '', 'Não deu para responder ao Claude.')
}
