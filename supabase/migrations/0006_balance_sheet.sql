-- Full-fidelity Balance Sheet capture.
--
-- A monthly Balance Sheet workbook has three layers:
--   Macro (COA trial-balance input) -> Sched A.1..A.23 (grouped detail)
--   -> BS-Rp / BS-US$ (the two-sided statement).
-- Everything but Macro is formulas; we store the computed values of all three
-- so the statement, its schedules and the accounts can be shown and re-exported
-- without the source file. Populated by load_balance_sheet.py from
-- extract_bs.py. Safe to re-run (idempotent per hotel-month).

-- 1) The statement itself: BS-Rp (IDR) and BS-US$ (USD), two-sided.
create table if not exists bs_lines (
  id          bigint generated always as identity primary key,
  hotel_id    uuid not null references hotels (id) on delete cascade,
  period      date not null,                 -- first day of the reporting month
  currency    text not null,                 -- 'IDR' | 'USD'
  side        text not null,                 -- 'asset' | 'liability'
  section     text,                          -- e.g. '1. CURRENT ASSETS'
  line_item   text not null,                 -- the row label, verbatim
  sch_ref     text,                          -- schedule it pulls from, e.g. 'A.1'
  row_index   int  not null,                 -- source row number (order + uniqueness)
  this_month  numeric,
  last_month  numeric,
  is_total    boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (hotel_id, period, currency, side, row_index)
);
create index if not exists bs_lines_lookup_idx on bs_lines (hotel_id, period, currency);

-- 2) The 23 supporting schedules (A.1..A.23), IDR detail.
create table if not exists bs_schedule_items (
  id              bigint generated always as identity primary key,
  hotel_id        uuid not null references hotels (id) on delete cascade,
  period          date not null,
  schedule        text not null,             -- 'A.1' .. 'A.23'
  schedule_title  text,                      -- e.g. 'CASH & BANK'
  section         text,                      -- section header within the schedule
  line_item       text not null,
  row_index       int  not null,
  current_month   numeric,
  last_month      numeric,
  is_total        boolean not null default false,
  created_at      timestamptz not null default now(),
  unique (hotel_id, period, schedule, row_index)
);
create index if not exists bs_schedule_lookup_idx on bs_schedule_items (hotel_id, period, schedule);

-- 3) The Macro COA trial balance (the only real input layer).
create table if not exists bs_accounts (
  id            bigint generated always as identity primary key,
  hotel_id      uuid not null references hotels (id) on delete cascade,
  period        date not null,
  coa_group     text,                        -- e.g. '0110 - CASH & BANK'
  coa_code      text,                        -- e.g. '110-10-001'
  description   text,
  row_index     int  not null,
  current_month numeric,
  last_month    numeric,
  last_year     numeric,
  created_at    timestamptz not null default now(),
  unique (hotel_id, period, row_index)
);
create index if not exists bs_accounts_lookup_idx on bs_accounts (hotel_id, period);

-- Same access model as the other data tables: signed-in users read; only the
-- service role (the loader) writes.
alter table bs_lines           enable row level security;
alter table bs_schedule_items  enable row level security;
alter table bs_accounts        enable row level security;

grant select on bs_lines, bs_schedule_items, bs_accounts to authenticated;
grant select, insert, update, delete on bs_lines, bs_schedule_items, bs_accounts to service_role;

drop policy if exists "read for authenticated" on bs_lines;
create policy "read for authenticated" on bs_lines
  for select to authenticated using (true);

drop policy if exists "read for authenticated" on bs_schedule_items;
create policy "read for authenticated" on bs_schedule_items
  for select to authenticated using (true);

drop policy if exists "read for authenticated" on bs_accounts;
create policy "read for authenticated" on bs_accounts
  for select to authenticated using (true);
