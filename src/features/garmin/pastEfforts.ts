import { mutate } from '../../db/repo'
import { db } from '../../db/schema'
import type { Activity } from '../../db/types'
import { isRun } from '../running/running'

/** The runs from Garmin with no effort whose file wasn't looked at yet, newest first. */
export function runsWithoutEffort(activities: Activity[], checked: Iterable<number> = []): { id: string; garminId: number }[] {
  const seen = new Set(checked)
  return activities
    .filter((activity) => !activity.deleted && isRun(activity) && !activity.effort)
    .sort((a, b) => b.startTime - a.startTime)
    .flatMap(({ id, garminId }) => (garminId === undefined || seen.has(garminId) ? [] : [{ id, garminId }]))
}

/** Writes the watch's effort in a run that still has none, and nothing else; whether it did. */
export async function fillEffort(id: string, effort: number): Promise<boolean> {
  const run = await db.activities.get(id)
  if (!run || run.deleted || run.effort) return false
  await mutate(db.activities, id, (row) => ({ ...row, effort: row.effort || effort }))
  return true
}
