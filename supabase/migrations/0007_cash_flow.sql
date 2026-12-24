-- Cash Flow Statement capture.
--
-- A monthly Cash Flow workbook (tab "CASH FLOW") is a three-section statement:
--   OPERATING / INVESTMENT / FUNDING ACTIVITIES, each with inflow lines, a
--   "Cash Inflow" total, outflow lines (parenthesised negatives), a "Cash
--   Outflow" total and a "CASH FLOW FROM (TO) ..." activity subtotal; then
--   NET CASH FLOW INCREASE (DECREASE) and CASH & CASH EQUIVALENTS beginning /
--   ending. Columns: A label, B amount (Rp), C %, F last-year amount, G %.
-- It reconciles: beginning + net = ending = BS-Rp "Cash And Bank". Stored
-- verbatim (computed values) so the statement shows and re-exports without the
-- source file. Populated by the ingest Edge Function from the scraper CSV.
-- Safe to re-run (idempotent per hotel-month).

create table if not exists cf_lines (
  id          bigint generated always as identity primary key,
  hotel_id    uuid not null references hotels (id) on delete cascade,
  period      date not null,                 -- first day of the reporting month
  section     text,                          -- 'OPERATING' | 'INVESTMENT' | 'FUNDING' | null (summary lines)
  line_item   text not null,                 -- the row label, verbatim
  flow        text not null default 'line',  -- section|inflow|outflow|inflow_total|outflow_total|activity|net|beginning|ending
  row_index   int  not null,                 -- source row number (order + uniqueness)
  amount      numeric,                        -- col B: actual current (Rp)
  pct         numeric,                        -- col C: % of its group
  amount_ly   numeric,                        -- col F: last year (Rp)
  pct_ly      numeric,                        -- col G: last-year %
  is_total    boolean not null default false, -- totals / subtotals / net / balances
  created_at  timestamptz not null default now(),
  unique (hotel_id, period, row_index)
);
create index if not exists cf_lines_lookup_idx on cf_lines (hotel_id, period);

-- Same access model as the other data tables: signed-in users read; only the
-- service role (the ingest function) writes.
alter table cf_lines enable row level security;

grant select on cf_lines to authenticated;
grant select, insert, update, delete on cf_lines to service_role;

drop policy if exists "read for authenticated" on cf_lines;
create policy "read for authenticated" on cf_lines
  for select to authenticated using (true);
