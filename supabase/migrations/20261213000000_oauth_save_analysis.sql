-- The Claude connector (supabase/functions/mcp) also saves the day's analysis that Claude writes in a
-- conversation (registrar_analise), one per day, in the 'claudeAnalyses' collection. A token given to
-- another app, which carries the app's client_id, may now add these records and change them: saving the
-- day again replaces the day's analysis (an upsert, through push_records). It still adds only food logs,
-- water logs and analyses, changes nothing else, deletes nothing, and can't save a record as deleted.
-- The app's own sessions have no client_id, so for them nothing changes. Runs after
-- 20261209000000_oauth_read_and_log.sql; safe to run again.

-- Adding: food and water logs and the day's analyses, none already deleted.
drop policy if exists "other apps only add food and water logs" on public.records;
drop policy if exists "other apps only add food and water logs and analyses" on public.records;
create policy "other apps only add food and water logs and analyses" on public.records
  as restrictive
  for insert to authenticated
  with check (
    ((select auth.jwt()) ->> 'client_id') is null
    or (collection in ('foodLogs', 'waterLogs', 'claudeAnalyses') and not deleted)
  );

-- Changing: the day's analyses only, and only into another analysis that isn't deleted.
drop policy if exists "other apps don't change records" on public.records;
drop policy if exists "other apps only change the analyses" on public.records;
create policy "other apps only change the analyses" on public.records
  as restrictive
  for update to authenticated
  using (((select auth.jwt()) ->> 'client_id') is null or collection = 'claudeAnalyses')
  with check (
    ((select auth.jwt()) ->> 'client_id') is null
    or (collection = 'claudeAnalyses' and not deleted)
  );
