import { describe, expect, it } from 'vitest'
import { PhoneTokenError, readAnswer, tokenFromAnswer } from './phoneToken'

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjF9.c2lnbmF0dXJl'

describe('tokenFromAnswer', () => {
  it('reads the bare token, quoted or not', () => {
    expect(tokenFromAnswer(JWT)).toBe(JWT)
    expect(tokenFromAnswer(` "${JWT}"\n`)).toBe(JWT)
  })

  it('reads it wrapped in JSON, as text or already parsed', () => {
    expect(tokenFromAnswer(JSON.stringify({ access_token: JWT }))).toBe(JWT)
    expect(tokenFromAnswer({ token: JWT })).toBe(JWT)
  })

  it('refuses what is not a token', () => {
    expect(tokenFromAnswer('')).toBeUndefined()
    expect(tokenFromAnswer('<html>erro</html>')).toBeUndefined()
    expect(tokenFromAnswer('{quebrado')).toBeUndefined()
    expect(tokenFromAnswer({ error: 'x' })).toBeUndefined()
    expect(tokenFromAnswer(null)).toBeUndefined()
  })
})

describe('readAnswer', () => {
  it('hands back the token on success', () => {
    expect(readAnswer(200, JWT)).toBe(JWT)
  })

  it('says the key was refused on 401 and 403', () => {
    expect(() => readAnswer(401, '')).toThrow(/recusou a chave/)
    expect(() => readAnswer(403, '')).toThrow(PhoneTokenError)
  })

  it('names the status when Garmin refuses the phone too', () => {
    expect(() => readAnswer(500, '')).toThrow(/erro 500/)
    expect(() => readAnswer(429, '')).toThrow(/pausa/)
  })

  it('refuses an answer with no token', () => {
    expect(() => readAnswer(200, 'ok')).toThrow(/inesperada/)
  })
})
