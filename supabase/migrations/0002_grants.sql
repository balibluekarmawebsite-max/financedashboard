-- Table-level privileges (Postgres needs GRANTs in addition to RLS policies).
-- Run after 0001_init.sql. Safe to re-run.

grant usage on schema public to anon, authenticated;

-- Logged-in users may read all data (RLS policies still filter what they see).
grant select on all tables in schema public to authenticated;
grant insert, update on public.commentary to authenticated;
grant update on public.profiles to authenticated;

-- Reference data (hotel names + metric definitions — no financial figures) is
-- readable before login, so the shell can render. Financial tables stay locked.
grant select on public.hotels, public.metric_catalog to anon;
create policy "public read" on public.hotels         for select to anon using (true);
create policy "public read" on public.metric_catalog for select to anon using (true);

-- New tables added later default to authenticated-readable.
alter default privileges in schema public grant select on tables to authenticated;

-- service_role (used by the parser) bypasses RLS and is granted by Supabase by default.
