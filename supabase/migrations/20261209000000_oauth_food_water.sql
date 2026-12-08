-- The Claude connector also logs what the user ate and drank (registrar_refeicao and registrar_agua in
-- supabase/functions/mcp). A token given to another app, which carries the app's client_id, may now
-- add food and water logs ('foodLogs', 'waterLogs') as new records of the user's own. It still reads
-- only the day summaries, and changes and deletes nothing (20261208000000_oauth_clients.sql), so it
-- can't touch a record that exists, not even one it added. The app's own sessions have no client_id,
-- so for them nothing changes. Safe to run again.

drop policy if exists "other apps don't add records" on public.records;
drop policy if exists "other apps only add food and water logs" on public.records;
create policy "other apps only add food and water logs" on public.records
  as restrictive
  for insert to authenticated
  with check (
    ((select auth.jwt()) ->> 'client_id') is null
    or (collection in ('foodLogs', 'waterLogs') and not deleted)
  );
