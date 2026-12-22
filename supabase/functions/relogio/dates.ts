// Days in Brasília, where the user lives (the same as supabase/functions/mcp/dates.ts, kept here so the
// function deploys on its own).

export const TIME_ZONE = 'America/Sao_Paulo'

/** The day (AAAA-MM-DD) that `date` falls on in `timeZone`. */
export const dayIn = (date: Date, timeZone = TIME_ZONE): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)

export const isDayKey = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value

/** `day` moved by `days` (back when negative). */
export function shiftDay(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
