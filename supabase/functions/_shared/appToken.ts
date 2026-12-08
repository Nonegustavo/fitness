// The project's functions serve the app. A token that Supabase Auth's OAuth server gave another app
// (the Claude connector, supabase/functions/mcp) is the user's token too, so Supabase Auth accepts it,
// but it carries the app's client_id: the functions refuse it, as the database's policies let it read
// only the day summaries and add only food and water logs (supabase/migrations/2026120*_oauth_*.sql).
// The claims are read without checking the signature: Supabase Auth checks it right after, and a forged
// token gets no further.

/** The claims of a JWT, or undefined when it isn't one. */
function claims(token: string): Record<string, unknown> | undefined {
  const payload = token.split('.')[1]
  if (!payload) return undefined
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(payload.length / 4) * 4, '=')
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes))
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

/**
 * Whether the Authorization header ("Bearer <jwt>") carries a token given to another app. A token that
 * can't be read isn't one: Supabase Auth refuses it anyway, and the app's own keeps working if the
 * format ever changes.
 */
export function isOtherAppToken(authorization: string): boolean {
  const token = /^Bearer\s+(\S+)\s*$/i.exec(authorization)?.[1]
  const clientId = token === undefined ? undefined : claims(token)?.client_id
  return clientId !== undefined && clientId !== null
}
