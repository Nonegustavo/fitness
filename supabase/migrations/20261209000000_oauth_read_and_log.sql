-- The Claude connector (supabase/functions/mcp) reads the user's records as the app keeps them
-- (ler_registros) and logs what the user ate and drank (registrar_refeicao and registrar_agua). A token
-- given to another app, which carries the app's client_id, may now read all of the user's own records
-- and add food and water logs ('foodLogs', 'waterLogs') as new records of the user's own. It still
-- changes and deletes nothing (20261208000000_oauth_clients.sql), so it can't touch a record that
-- exists, not even one it added, and the Garmin token and the photos stay closed to it. The app's own
-- sessions have no client_id, so for them nothing changes. Runs after 20261208000000_oauth_clients.sql;
-- safe to run again.

-- Reading: all of the user's records ("records are private" keeps it to the user's own).
drop policy if exists "other apps only read the day summaries" on public.records;

-- Adding: food and water logs only, and none already deleted.
drop policy if exists "other apps don't add records" on public.records;
drop policy if exists "other apps only add food and water logs" on public.records;
create policy "other apps only add food and water logs" on public.records
  as restrictive
  for insert to authenticated
  with check (
    ((select auth.jwt()) ->> 'client_id') is null
    or (collection in ('foodLogs', 'waterLogs') and not deleted)
  );
