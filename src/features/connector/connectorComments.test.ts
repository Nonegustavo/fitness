import { describe, expect, it } from 'vitest'
import type { Activity, WorkoutSession } from '../../db/types'
import { awaitsWeather, commentChange, sameWorkout, type Workout } from '../../../supabase/functions/mcp/comments.ts'
import { coachMessage, matchActivity } from '../activities/activities'
import { wantsWeather } from '../activities/weatherQueue'

const MIN = 60_000
const activity = (more: Partial<Activity> = {}): Activity => ({
  id: 'a',
  updatedAt: 1,
  deleted: 0,
  dirty: 0,
  sport: 'running',
  title: 'Corrida Fartlek',
  date: '2026-12-29',
  startTime: 100 * MIN,
  elapsedSec: 3600,
  timerSec: 3600,
  laps: [],
  hasTrack: true,
  ...more,
})

describe('the workouts Claude comments, as the app sees them', () => {
  it('waits for the weather of the same activities as the app', () => {
    const subSports = [undefined, 'trail', 'street', 'treadmill', 'indoorRunning', 'indoorCycling', 'indoorWalking', 'indoorRowing', 'spin', 'virtualActivity']
    for (const subSport of subSports) {
      for (const more of [{}, { hasTrack: false }, { weather: { tempC: 25 } }]) {
        const row = activity({ ...(subSport && { subSport }), ...more })
        const workout: Workout = { collection: 'activities', id: 'a', data: { ...row } }
        expect(awaitsWeather(workout), JSON.stringify([subSport, more])).toBe(wantsWeather(row))
      }
    }
  })

  it('takes a gym workout and the watch’s copy as the same when the app does', () => {
    for (const [start, end] of [[100, 160], [130, 190], [131, 191], [150, 152], [159, 300], [160, 200], [10, 90], [0, 500]]) {
      const session = { id: 's', startedAt: start * MIN, endedAt: end * MIN } as WorkoutSession
      expect(sameWorkout({ ...session }, { ...activity() }), `${start}-${end}`).toBe(matchActivity(session, [activity()]) !== undefined)
    }
  })

  it('writes the fields the app reads', () => {
    const change = commentChange({ ...activity() }, { notes: 'Tranquilo.', effort: 4, discomfort: ['ankle'] })
    expect(coachMessage(change!.data as unknown as Activity)).toMatch(/\nTranquilo\.\nEsforço \(PSE\): 4\/10\nDesconforto: tornozelo$/)
  })
})
