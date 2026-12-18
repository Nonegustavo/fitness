import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FunctionError } from '../../sync/functions'

const invoke = vi.fn()
const ask = vi.fn()
let native = true

vi.mock('../../sync/functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../sync/functions')>()),
  invokeFunction: (...args: unknown[]) => invoke(...args),
}))
vi.mock('./phoneToken', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./phoneToken')>()),
  askGarmin: (key: string) => ask(key),
  canAskFromPhone: () => native,
}))

const { garminGet, GarminError } = await import('./api')

const needsToken = () => new FunctionError('O Garmin não está dando acesso pedido da nuvem.', 502, { needsToken: true })

beforeEach(() => {
  invoke.mockReset()
  ask.mockReset()
  native = true
})

describe('garmin calls when the cloud gets no token', () => {
  it('asks Garmin from the phone, saves the token and tries again', async () => {
    invoke
      .mockRejectedValueOnce(needsToken())
      .mockResolvedValueOnce({ key: 'chave' })
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce([{ activityId: 1 }])
    ask.mockResolvedValue('a.b.c')

    expect(await garminGet('/x')).toEqual([{ activityId: 1 }])
    expect(ask).toHaveBeenCalledWith('chave')
    expect(invoke.mock.calls.map((call) => call[1])).toEqual([{ path: '/x' }, { tokenKey: true }, { saveToken: 'a.b.c' }, { path: '/x' }])
  })

  it('asks only once for calls made together', async () => {
    let first = true
    invoke.mockImplementation(async (_name: string, body: Record<string, unknown>) => {
      if (body.tokenKey) return { key: 'chave' }
      if (body.saveToken) {
        first = false
        return { ok: true }
      }
      if (first) throw needsToken()
      return body.path
    })
    ask.mockResolvedValue('a.b.c')

    expect(await Promise.all([garminGet('/a'), garminGet('/b')])).toEqual(['/a', '/b'])
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('goes on when another call already brought a fresh token', async () => {
    invoke
      .mockRejectedValueOnce(needsToken())
      .mockRejectedValueOnce(new FunctionError('O acesso do Garmin ainda vale.', 409, { fresh: true }))
      .mockResolvedValueOnce('ok')
    expect(await garminGet('/x')).toBe('ok')
    expect(ask).not.toHaveBeenCalled()
  })

  it('keeps the error on the computer, which cannot ask Garmin', async () => {
    native = false
    invoke.mockRejectedValueOnce(needsToken())
    await expect(garminGet('/x')).rejects.toMatchObject({ needsToken: true })
    expect(ask).not.toHaveBeenCalled()
  })

  it('reports Garmin refusing the phone too', async () => {
    const { PhoneTokenError } = await import('./phoneToken')
    invoke.mockRejectedValueOnce(needsToken()).mockResolvedValueOnce({ key: 'chave' })
    ask.mockRejectedValue(new PhoneTokenError('O Garmin não deu acesso nem pedido pelo celular (erro 500).', 500))
    const error = await garminGet('/x').catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(GarminError)
    expect((error as Error).message).toMatch(/nem pedido pelo celular/)
    expect(invoke).toHaveBeenCalledTimes(2)
  })
})
