-- The Claude connector (supabase/functions/mcp) also creates and edits gym templates (salvar_ficha) and
-- plans, changes and takes gym workouts off a day (planejar_treino). A token given to another app, which
-- carries the app's client_id, may now also:
-- - add 'workoutTemplates' records, and 'workoutPlans' ones that aren't walks, none already deleted;
-- - change 'workoutTemplates' records that aren't deleted, into others that aren't deleted;
-- - mark a 'workoutPlans' record that isn't a walk as deleted, as the app's own unschedule does.
-- It still can't delete a template or a walk, bring back or change a deleted record, touch a finished
-- workout ('workoutSessions') or remove any row. The app's own sessions have no client_id, so for them
-- nothing changes. Runs after 20261215000000_oauth_remember_food_amounts.sql; safe to run again.
-- (Policy names have at most 63 characters: Postgres cuts longer ones.)

-- Adding.
drop policy if exists "other apps only add logs, analyses, workout times and food amounts" on public.records;
drop policy if exists "other apps only add logs, analyses and workouts" on public.records;
create policy "other apps only add logs, analyses and workouts" on public.records
  as restrictive
  for insert to authenticated
  with check (
    ((select auth.jwt()) ->> 'client_id') is null
    or (
      not deleted
      and (
        collection in ('foodLogs', 'waterLogs', 'claudeAnalyses', 'eventTimes', 'foodPrefs', 'workoutTemplates')
        or (collection = 'workoutPlans' and (data ->> 'kind') is distinct from 'walk' and id not like 'walk-%')
      )
    )
  );

-- Changing.
drop policy if exists "other apps only change analyses, the workout schedule and food amounts" on public.records;
drop policy if exists "other apps only change analyses, workouts and food amounts" on public.records;
create policy "other apps only change analyses, workouts and food amounts" on public.records
  as restrictive
  for update to authenticated
  using (
    ((select auth.jwt()) ->> 'client_id') is null
    or collection in ('claudeAnalyses', 'eventTimes', 'foodPrefs')
    or (collection in ('workoutPlans', 'taskAgenda', 'workoutTemplates') and not deleted)
  )
  with check (
    ((select auth.jwt()) ->> 'client_id') is null
    or (
      collection in ('claudeAnalyses', 'eventTimes', 'workoutPlans', 'taskAgenda', 'foodPrefs', 'workoutTemplates')
      and not deleted
    )
    or (collection = 'workoutPlans' and (data ->> 'kind') is distinct from 'walk' and id not like 'walk-%')
  );
