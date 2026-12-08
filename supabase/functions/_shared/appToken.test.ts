import { describe, expect, it } from 'vitest'
import { isOtherAppToken } from './appToken.ts'

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
const jwt = (payload: unknown) => `${part({ alg: 'ES256', typ: 'JWT' })}.${part(payload)}.c2lnbmF0dXJl`

const USER = { sub: 'user-a', role: 'authenticated', aud: 'authenticated', session_id: 's-1' }

describe('isOtherAppToken', () => {
  it('lets the app’s own token through', () => {
    expect(isOtherAppToken(`Bearer ${jwt(USER)}`)).toBe(false)
    expect(isOtherAppToken(`Bearer ${jwt({ ...USER, client_id: null })}`)).toBe(false)
  })

  it('catches a token Supabase Auth gave another app, by its client_id', () => {
    expect(isOtherAppToken(`Bearer ${jwt({ ...USER, client_id: '9a3c1f52-0d4e-4b8a-9f61-2c7d5e8b1a40' })}`)).toBe(true)
    expect(isOtherAppToken(`bearer  ${jwt({ ...USER, client_id: 'claude' })} `)).toBe(true)
  })

  it('reads claims with accents and every base64url letter', () => {
    const payload = { ...USER, client_id: 'c', user_metadata: { name: 'João Conceição ÿ?>' } }
    const token = jwt(payload)
    expect(token.split('.')[1]).toMatch(/[-_]/)
    expect(isOtherAppToken(`Bearer ${token}`)).toBe(true)
  })

  it('leaves what isn’t a JWT to Supabase Auth', () => {
    for (const header of ['', 'Bearer', 'Bearer abc', 'Bearer a.b.c', 'Bearer a.%%%.c', `Basic ${jwt({ client_id: 'c' })}`, `Bearer x.${part([1])}.y`]) {
      expect(isOtherAppToken(header), header).toBe(false)
    }
  })
})
