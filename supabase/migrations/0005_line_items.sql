-- Full-fidelity P&L line items.
--
-- The `metrics` table keeps 13 headline numbers for the dashboard. This table
-- keeps EVERYTHING: every labeled line of every department sheet and the
-- consolidation, with all value columns, so the complete monthly P&L can be
-- reproduced exactly as uploaded. Populated by load_line_items.py from
-- extract_full.py. Safe to re-run.

create table if not exists line_items (
  id          bigint generated always as identity primary key,
  hotel_id    uuid not null references hotels (id) on delete cascade,
  period      date not null,                 -- first day of the reporting month
  sheet       text not null,                 -- e.g. 'F&B', 'SPA', 'CONSILIDATION (IDR)'
  section     text,                          -- the section header above the line
  line_item   text not null,                 -- the row label, verbatim
  row_index   int  not null,                 -- source row number (keeps order + uniqueness)
  actual      numeric,
  budget      numeric,
  variance    numeric,
  last_month  numeric,
  last_year   numeric,
  ytd_actual  numeric,
  ytd_budget  numeric,
  created_at  timestamptz not null default now(),
  unique (hotel_id, period, sheet, row_index)
);

create index if not exists line_items_lookup_idx
  on line_items (hotel_id, period, sheet);

-- Same access model as the other data tables: signed-in users read; only the
-- service role (the loader) writes. service_role write privilege comes from the
-- default privileges granted in 0003_service_role_grants.sql, but grant it
-- explicitly too so this migration stands alone.
alter table line_items enable row level security;

grant select on line_items to authenticated;
grant select, insert, update, delete on line_items to service_role;

drop policy if exists "read for authenticated" on line_items;
create policy "read for authenticated" on line_items
  for select to authenticated using (true);
