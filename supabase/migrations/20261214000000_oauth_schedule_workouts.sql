-- The Claude connector (supabase/functions/mcp) also sets the time of the planned workouts
-- (agendar_horario): a Garmin workout's time in 'eventTimes' (one record per workout and day, which
-- may not exist yet), a gym workout's or a walk's in its 'workoutPlans' row, and the day's published
-- agenda in 'taskAgenda' so NoneTask shows it before the app is opened again. A token given to another
-- app, which carries the app's client_id, may now:
-- - add 'eventTimes' records (with food logs, water logs and analyses), none already deleted;
-- - change 'eventTimes' records (with the analyses), and 'workoutPlans' and 'taskAgenda' records that
--   aren't deleted, into records of the same kind that aren't deleted. A Garmin workout's time the app
--   took off (a deleted record) comes back when Claude sets one, as the app's own setEventTime would do;
--   a deleted plan stays deleted.
-- It still adds no workout plan and no agenda day, deletes nothing, can't save a record as deleted and
-- can't touch any other collection. The app's own sessions have no client_id, so for them nothing
-- changes. Runs after 20261213000000_oauth_save_analysis.sql; safe to run again.

-- Adding: food and water logs, the day's analyses and the Garmin workouts' times, none already deleted.
drop policy if exists "other apps only add food and water logs and analyses" on public.records;
drop policy if exists "other apps only add logs, analyses and workout times" on public.records;
create policy "other apps only add logs, analyses and workout times" on public.records
  as restrictive
  for insert to authenticated
  with check (
    ((select auth.jwt()) ->> 'client_id') is null
    or (collection in ('foodLogs', 'waterLogs', 'claudeAnalyses', 'eventTimes') and not deleted)
  );

-- Changing: the analyses, the workouts' times and plans and the published agenda, into a record of the
-- same kind that isn't deleted.
drop policy if exists "other apps only change the analyses" on public.records;
drop policy if exists "other apps only change analyses and the workout schedule" on public.records;
create policy "other apps only change analyses and the workout schedule" on public.records
  as restrictive
  for update to authenticated
  using (
    ((select auth.jwt()) ->> 'client_id') is null
    or collection in ('claudeAnalyses', 'eventTimes')
    or (collection in ('workoutPlans', 'taskAgenda') and not deleted)
  )
  with check (
    ((select auth.jwt()) ->> 'client_id') is null
    or (collection in ('claudeAnalyses', 'eventTimes', 'workoutPlans', 'taskAgenda') and not deleted)
  );

-- A record keeps its kind: another app can't turn a workout plan into an agenda day, say. (The app's
-- own sessions never change a record's collection either; the sync writes each one under its own.)
create or replace function public.records_keep_collection()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.collection is distinct from old.collection and (select auth.jwt()) ->> 'client_id' is not null then
    raise exception 'a record keeps its collection' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists records_keep_collection on public.records;
create trigger records_keep_collection
  before update on public.records
  for each row execute function public.records_keep_collection();
