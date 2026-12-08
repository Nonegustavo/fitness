-- Other apps signed in through Supabase Auth's OAuth 2.1 server (the Claude connector, see
-- supabase/functions/mcp) get the user's own kind of token, with the app's client_id in it: the
-- policies before this one would let it read and write everything the user can. These restrictive
-- policies, which every row must also pass, narrow such a token down to reading the day summaries
-- the app saves (the 'daySummaries' collection). The app's own sessions have no client_id, so for
-- them nothing changes.

-- records: an app reads only the summaries, and writes nothing (push_records runs as the caller).
drop policy if exists "other apps only read the day summaries" on public.records;
create policy "other apps only read the day summaries" on public.records
  as restrictive
  for select to authenticated
  using (((select auth.jwt()) ->> 'client_id') is null or collection = 'daySummaries');

drop policy if exists "other apps don't add records" on public.records;
create policy "other apps don't add records" on public.records
  as restrictive
  for insert to authenticated
  with check (((select auth.jwt()) ->> 'client_id') is null);

drop policy if exists "other apps don't change records" on public.records;
create policy "other apps don't change records" on public.records
  as restrictive
  for update to authenticated
  using (((select auth.jwt()) ->> 'client_id') is null)
  with check (((select auth.jwt()) ->> 'client_id') is null);

drop policy if exists "other apps don't delete records" on public.records;
create policy "other apps don't delete records" on public.records
  as restrictive
  for delete to authenticated
  using (((select auth.jwt()) ->> 'client_id') is null);

-- The Garmin token and the plate photos: nothing.
drop policy if exists "other apps don't see the garmin token" on public.garmin_token;
create policy "other apps don't see the garmin token" on public.garmin_token
  as restrictive
  for all to authenticated
  using (((select auth.jwt()) ->> 'client_id') is null)
  with check (((select auth.jwt()) ->> 'client_id') is null);

drop policy if exists "fotos: nada para outros apps" on storage.objects;
create policy "fotos: nada para outros apps" on storage.objects
  as restrictive
  for all to authenticated
  using (((select auth.jwt()) ->> 'client_id') is null)
  with check (((select auth.jwt()) ->> 'client_id') is null);
