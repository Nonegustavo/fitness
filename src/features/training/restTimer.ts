import { Capacitor } from '@capacitor/core'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { storedValue } from '../../lib/stored'

export interface RestTimer {
  endsAt: number
  totalSec: number
  label: string
}

const listeners = new Set<() => void>()
const changed = () => {
  for (const listener of listeners) listener()
}

// Kept in localStorage so a reload or a trip to another screen doesn't lose the countdown, and so the app and
// the side panel count the same rest.
const timer = storedValue<RestTimer>('fitness.restTimer', changed, (saved) => (saved.endsAt > Date.now() ? saved : null))

function setTimer(next: RestTimer | null) {
  timer.set(next)
  changed()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useRestTimer = (): RestTimer | null => useSyncExternalStore(subscribe, timer.get)

/** The rest running and what's left of it, ticking; null without one. Over at 0, until something stops it. */
export function useRestCountdown(): { timer: RestTimer; leftSec: number; progress: number } | null {
  const rest = useRestTimer()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!rest) return
    setNow(Date.now())
    const tick = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(tick)
  }, [rest])
  if (!rest) return null
  const leftMs = rest.endsAt - now
  return {
    timer: rest,
    leftSec: Math.max(0, Math.ceil(leftMs / 1000)),
    progress: Math.min(Math.max(1 - leftMs / (rest.totalSec * 1000), 0), 1),
  }
}

/** The same, outside React: the Android app's notification follows it. */
export const getRestTimer = (): RestTimer | null => timer.get()
export const subscribeRestTimer = subscribe

/** Call from the tap that checks a set: browsers only allow sound after a user gesture. */
export function startRest(totalSec: number, label: string): void {
  unlockAudio()
  setTimer({ endsAt: Date.now() + totalSec * 1000, totalSec, label })
}

export function addRest(deltaSec: number): void {
  const rest = timer.get()
  if (!rest) return
  setTimer({ ...rest, endsAt: rest.endsAt + deltaSec * 1000, totalSec: Math.max(rest.totalSec + deltaSec, 1) })
}

export const stopRest = (): void => setTimer(null)

/**
 * The rest as the Android notification or the side panel started, lengthened or skipped it. No sound unlock:
 * it doesn't come from a tap in the app. A rest already over leaves no timer.
 */
export function setRest(rest: RestTimer | null): void {
  const next = rest && rest.endsAt > Date.now() ? { endsAt: rest.endsAt, totalSec: rest.totalSec, label: rest.label } : null
  const current = timer.get()
  if (next?.endsAt === current?.endsAt && next?.totalSec === current?.totalSec && next?.label === current?.label) return
  setTimer(next)
}

// Whether the bar rings for a rest that ended at a given time. The Android app answers no when it was
// off screen then, as a notification already rang (training/workoutNotification.ts).
let ringsInApp: (endsAt: number) => boolean = () => true

export function setRestAlertGate(gate: (endsAt: number) => boolean): void {
  ringsInApp = gate
}

let audio: AudioContext | undefined

/** Call from a tap: browsers only let a page make sound after a user gesture. */
export function unlockAudio(): void {
  try {
    audio ??= new AudioContext()
    void audio.resume()
  } catch {
    audio = undefined
  }
}

/** The end of the rest: rings, unless the notification already did. */
export function alertRestOver(): void {
  const rest = timer.get()
  if (rest && !ringsInApp(rest.endsAt)) return
  ringAlert()
}

/** Two short beeps and a vibration (the end of a rest, or of a timed set). */
export function ringAlert(): void {
  navigator.vibrate?.([200, 100, 200])
  // The Android app's page needs no tap for a sound, and the rest may have started away from it (the side
  // panel, the notification).
  if (!audio && Capacitor.isNativePlatform()) unlockAudio()
  if (!audio) return
  for (const [offset, frequency] of [
    [0, 880],
    [0.3, 1320],
  ]) {
    const oscillator = audio.createOscillator()
    const gain = audio.createGain()
    const start = audio.currentTime + offset
    oscillator.frequency.value = frequency
    oscillator.connect(gain).connect(audio.destination)
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(0.3, start + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.2)
    oscillator.start(start)
    oscillator.stop(start + 0.22)
  }
}
