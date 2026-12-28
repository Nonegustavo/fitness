// Days and times in Brasília, where the user lives. The app files everything under the local day and
// time of the user's devices (src/lib/dates.ts), and the server runs in UTC.

export const TIME_ZONE = 'America/Sao_Paulo'

/** The day (AAAA-MM-DD) that `date` falls on in `timeZone`. */
export const dayIn = (date: Date, timeZone = TIME_ZONE): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)

export function isDayKey(value: string): boolean {
  const date = new Date(`${value}T12:00:00Z`)
  // A month 13 gives no date at all, and 30 February gives one in March.
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

/** "HH:MM", from 00:00 to 23:59. */
export const isClock = (value: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(value)

/** "08/12/2026" */
export const dayText = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`

const brasilia = new Intl.DateTimeFormat('pt-BR', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** The time (HH:MM) that `ms` falls on in Brasília. */
export const clock = (ms: number): string => brasilia.format(ms)

/** `day` moved by `days` (back when negative). */
export function shiftDay(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** How far the clock of `timeZone` is ahead of UTC at the instant `ms` (behind, so negative, in Brasília). */
function offset(ms: number, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
      .formatToParts(ms)
      .map((part) => [part.type, part.value]),
  )
  const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second)
  return local - Math.floor(ms / 1000) * 1000
}

/**
 * The instant of `time` (HH:MM) on `day` in `timeZone`: what the app's dayTime() gives on a device set
 * to Brasília's time.
 */
export function zonedTime(day: string, time: string, timeZone = TIME_ZONE): number {
  const [year, month, date] = day.split('-').map(Number)
  const [hours, minutes] = time.split(':').map(Number)
  const asUtc = Date.UTC(year, month - 1, date, hours, minutes)
  // A second look settles the times next to a change of the offset (summer time, where there is one).
  return asUtc - offset(asUtc - offset(asUtc, timeZone), timeZone)
}
