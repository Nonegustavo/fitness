import { Capacitor } from '@capacitor/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { alertRestOver, getRestTimer, setRest, setRestAlertGate, stopRest, subscribeRestTimer } from './restTimer'

afterEach(() => {
  stopRest()
  setRestAlertGate(() => true)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('setRest', () => {
  it('takes the rest as the notification left it, once, and no rest already over', () => {
    const changes = vi.fn()
    const unsubscribe = subscribeRestTimer(changes)
    const rest = { endsAt: Date.now() + 60_000, totalSec: 90, label: 'Supino reto' }
    setRest(rest)
    setRest({ ...rest })
    expect(getRestTimer()).toEqual(rest)
    expect(changes).toHaveBeenCalledTimes(1)
    setRest({ ...rest, endsAt: Date.now() - 1 })
    expect(getRestTimer()).toBeNull()
    setRest(null)
    expect(changes).toHaveBeenCalledTimes(2)
    unsubscribe()
  })
})

describe('alertRestOver', () => {
  it('rings only when the gate lets it, asking about the rest that ended', () => {
    const vibrate = vi.fn()
    vi.stubGlobal('navigator', { vibrate })
    const rest = { endsAt: Date.now() + 1_000, totalSec: 60, label: 'Remada' }
    setRest(rest)
    const asked: number[] = []
    setRestAlertGate((endsAt) => {
      asked.push(endsAt)
      return false
    })
    alertRestOver()
    expect(vibrate).not.toHaveBeenCalled()
    setRestAlertGate(() => true)
    alertRestOver()
    expect(vibrate).toHaveBeenCalledTimes(1)
    expect(asked).toEqual([rest.endsAt])
  })

  it('sounds in the Android app also for a rest no tap here started, and stays silent in a browser', () => {
    const started = vi.fn()
    const param = { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }
    const node = { frequency: { value: 0 }, gain: param, connect: () => node, start: started, stop: vi.fn() }
    vi.stubGlobal('navigator', {})
    vi.stubGlobal(
      'AudioContext',
      class {
        currentTime = 0
        destination = {}
        resume = () => Promise.resolve()
        createOscillator = () => node
        createGain = () => node
      },
    )
    alertRestOver()
    expect(started).not.toHaveBeenCalled()
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
    alertRestOver()
    expect(started).toHaveBeenCalledTimes(2)
  })
})
