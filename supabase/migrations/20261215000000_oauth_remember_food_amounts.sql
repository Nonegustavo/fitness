-- The Claude connector (supabase/functions/mcp) logs a food the user already has in the app (a favorite,
-- one of their foods or a TACO one) with the food's own values, and then remembers the amount as the
-- food's last one, as logging it in the app does (logFood's updatePref): one 'foodPrefs' record per food,
-- with its favorite mark, last amount and last use, which may not exist yet. A token given to another
-- app, which carries the app's client_id, may now also add and change 'foodPrefs' records, none saved
-- as deleted (a preference the app took off comes back when Claude saves one, as the app's own
-- updatePref would do). It still deletes nothing and touches no other new collection. The app's own
-- sessions have no client_id, so for them nothing changes. Runs after
-- 20261214000000_oauth_schedule_workouts.sql; safe to run again.

-- Adding: food and water logs, the day's analyses, the Garmin workouts' times and the foods'
-- preferences, none already deleted.
drop policy if exists "other apps only add logs, analyses and workout times" on public.records;
drop policy if exists "other apps only add logs, analyses, workout times and food amounts" on public.records;
create policy "other apps only add logs, analyses, workout times and food amounts" on public.records
  as restrictive
  for insert to authenticated
  with check (
    ((select auth.jwt()) ->> 'client_id') is null
    or (collection in ('foodLogs', 'waterLogs', 'claudeAnalyses', 'eventTimes', 'foodPrefs') and not deleted)
  );

-- Changing: the analyses, the workouts' times and plans, the published agenda and the foods'
-- preferences, into a record of the same kind that isn't deleted.
drop policy if exists "other apps only change analyses and the workout schedule" on public.records;
drop policy if exists "other apps only change analyses, the workout schedule and food amounts" on public.records;
create policy "other apps only change analyses, the workout schedule and food amounts" on public.records
  as restrictive
  for update to authenticated
  using (
    ((select auth.jwt()) ->> 'client_id') is null
    or collection in ('claudeAnalyses', 'eventTimes', 'foodPrefs')
    or (collection in ('workoutPlans', 'taskAgenda') and not deleted)
  )
  with check (
    ((select auth.jwt()) ->> 'client_id') is null
    or (collection in ('claudeAnalyses', 'eventTimes', 'workoutPlans', 'taskAgenda', 'foodPrefs') and not deleted)
  );
