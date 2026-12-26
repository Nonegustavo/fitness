-- The Claude connector (supabase/functions/mcp) also creates and edits gym exercises (salvar_exercicio):
-- the name, the muscle group, the equipment, the notes and the load step. A token given to another app,
-- which carries the app's client_id, may now also:
-- - add 'exercises' records, none already deleted;
-- - change 'exercises' records that aren't deleted, into others that aren't deleted.
-- It still can't delete an exercise, bring back or change a deleted one, or remove any row. The app's own
-- sessions have no client_id, so for them nothing changes. Runs after
-- 20261224000000_oauth_edit_workouts.sql; safe to run again.

-- Adding.
drop policy if exists "other apps only add logs, analyses and workouts" on public.records;
create policy "other apps only add logs, analyses and workouts" on public.records
  as restrictive
  for insert to authenticated
  with check (
    ((select auth.jwt()) ->> 'client_id') is null
    or (
      not deleted
      and (
        collection in ('foodLogs', 'waterLogs', 'claudeAnalyses', 'eventTimes', 'foodPrefs', 'workoutTemplates', 'exercises')
        or (collection = 'workoutPlans' and (data ->> 'kind') is distinct from 'walk' and id not like 'walk-%')
      )
    )
  );

-- Changing.
drop policy if exists "other apps only change analyses, workouts and food amounts" on public.records;
create policy "other apps only change analyses, workouts and food amounts" on public.records
  as restrictive
  for update to authenticated
  using (
    ((select auth.jwt()) ->> 'client_id') is null
    or collection in ('claudeAnalyses', 'eventTimes', 'foodPrefs')
    or (collection in ('workoutPlans', 'taskAgenda', 'workoutTemplates', 'exercises') and not deleted)
  )
  with check (
    ((select auth.jwt()) ->> 'client_id') is null
    or (
      collection in ('claudeAnalyses', 'eventTimes', 'workoutPlans', 'taskAgenda', 'foodPrefs', 'workoutTemplates', 'exercises')
      and not deleted
    )
    or (collection = 'workoutPlans' and (data ->> 'kind') is distinct from 'walk' and id not like 'walk-%')
  );
