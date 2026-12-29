-- The Claude connector (supabase/functions/mcp) also writes down what the user says of a workout
-- (comentar_treino): the comment, the effort and the discomfort, in the workout's own record. A token
-- given to another app, which carries the app's client_id, may now also change 'activities' and
-- 'workoutSessions' records that aren't deleted, into others that aren't deleted, and only in their
-- 'notes', 'effort' and 'discomfort': the trigger below refuses a change to anything else in them, so
-- the numbers of a run and the sets of a workout stay as the watch and the app recorded them.
-- It still can't add or delete a workout, or bring back or change a deleted one. The app's own sessions
-- have no client_id, so for them nothing changes. Runs after 20261225000000_oauth_edit_exercises.sql;
-- safe to run again.

-- Before the rule that opens the records, so they are never open without it.
create or replace function public.records_keep_workout()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.jwt()) ->> 'client_id' is not null
    and old.collection in ('activities', 'workoutSessions')
    and (
      new.id is distinct from old.id
      or jsonb_typeof(new.data) is distinct from 'object'
      or (new.data - array['notes', 'effort', 'discomfort']) is distinct from (old.data - array['notes', 'effort', 'discomfort'])
    )
  then
    raise exception 'only the comment, the effort and the discomfort of a workout may change' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists records_keep_workout on public.records;
create trigger records_keep_workout
  before update on public.records
  for each row execute function public.records_keep_workout();

-- Changing.
drop policy if exists "other apps only change analyses, workouts and food amounts" on public.records;
create policy "other apps only change analyses, workouts and food amounts" on public.records
  as restrictive
  for update to authenticated
  using (
    ((select auth.jwt()) ->> 'client_id') is null
    or collection in ('claudeAnalyses', 'eventTimes', 'foodPrefs')
    or (
      collection in ('workoutPlans', 'taskAgenda', 'workoutTemplates', 'exercises', 'activities', 'workoutSessions')
      and not deleted
    )
  )
  with check (
    ((select auth.jwt()) ->> 'client_id') is null
    or (
      collection in (
        'claudeAnalyses', 'eventTimes', 'workoutPlans', 'taskAgenda', 'foodPrefs', 'workoutTemplates', 'exercises',
        'activities', 'workoutSessions'
      )
      and not deleted
    )
    or (collection = 'workoutPlans' and (data ->> 'kind') is distinct from 'walk' and id not like 'walk-%')
  );
