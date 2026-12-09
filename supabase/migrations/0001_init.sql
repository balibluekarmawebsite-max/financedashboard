-- Blue Karma Finance Intelligence — core schema (Phase 0)
-- Postgres / Supabase. Mirrors the data model in docs/PROJECT_PLAN.md §5.
-- Metric catalog ROWS are seeded in Phase 1 from the real P&L workbook; the
-- TABLES here are stable and do not depend on the sample file.

-- ──────────────────────────────────────────────────────────────────────────
-- Enums
-- ──────────────────────────────────────────────────────────────────────────
create type confidence_level as enum ('HIGH', 'REVIEW', 'LOW');
create type upload_status     as enum ('processing', 'draft', 'final', 'rejected');
create type finding_status    as enum ('open', 'acknowledged', 'resolved');
create type finding_severity  as enum ('info', 'warning', 'critical');
create type app_role          as enum ('owner', 'manager', 'analyst');

-- ──────────────────────────────────────────────────────────────────────────
-- Identity: profile row per Supabase auth user, carrying the app role
-- ──────────────────────────────────────────────────────────────────────────
create table profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  full_name   text,
  role        app_role not null default 'analyst',
  created_at  timestamptz not null default now()
);

-- ──────────────────────────────────────────────────────────────────────────
-- Hotels (the three properties, extensible)
-- ──────────────────────────────────────────────────────────────────────────
create table hotels (
  id           uuid primary key default gen_random_uuid(),
  code         text unique not null,          -- BKDS / BKDU / BKV
  name         text not null,
  brand        text,
  location     text,
  rooms        int,
  currency     text not null default 'IDR',
  tax_profile  jsonb,                          -- service %, tax %, gross/net rules (F7)
  created_at   timestamptz not null default now()
);

-- ──────────────────────────────────────────────────────────────────────────
-- Metric catalog — the backbone (one row per USALI metric). Seeded Phase 1.
-- higher_is_better drives ALL colour/band logic centrally (fixes U3).
-- ──────────────────────────────────────────────────────────────────────────
create table metric_catalog (
  metric_key        text primary key,         -- e.g. 'room_revenue', 'gop_margin'
  label             text not null,
  section           text not null,            -- Rooms / Revenue / F&B / Profitability ...
  segment           text,                     -- department / revenue segment grouping
  unit              text not null default 'IDR', -- IDR | PCT | NUM | RATIO
  usali_ref         text,
  higher_is_better  boolean not null default true,
  display_order     int not null default 0
);

-- ──────────────────────────────────────────────────────────────────────────
-- Uploads — one row per submitted workbook (versioned per hotel+period)
-- ──────────────────────────────────────────────────────────────────────────
create table uploads (
  id              uuid primary key default gen_random_uuid(),
  hotel_id        uuid not null references hotels (id) on delete cascade,
  period          date not null,              -- first day of the reporting month
  source_filename text not null,
  storage_path    text,                       -- Supabase Storage key of the raw file
  version         int not null default 1,
  status          upload_status not null default 'processing',
  quality_score   numeric(5,2),               -- 0..100
  confidence      confidence_level,
  metric_count    int,
  uploaded_by     uuid references profiles (id),
  created_at      timestamptz not null default now(),
  unique (hotel_id, period, version)
);

-- ──────────────────────────────────────────────────────────────────────────
-- Metrics — extracted values, each keeping its source cell (enables U2 + F4)
-- ──────────────────────────────────────────────────────────────────────────
create table metrics (
  id          bigint generated always as identity primary key,
  upload_id   uuid not null references uploads (id) on delete cascade,
  hotel_id    uuid not null references hotels (id) on delete cascade,
  period      date not null,
  metric_key  text not null references metric_catalog (metric_key),
  value       numeric,
  source_sheet text,
  source_cell  text,
  created_at  timestamptz not null default now()
);
create index metrics_lookup_idx on metrics (hotel_id, period, metric_key);

-- ──────────────────────────────────────────────────────────────────────────
-- Budgets (BP 2027 as first-class source, F5)
-- ──────────────────────────────────────────────────────────────────────────
create table budgets (
  id          bigint generated always as identity primary key,
  hotel_id    uuid not null references hotels (id) on delete cascade,
  period      date not null,
  metric_key  text not null references metric_catalog (metric_key),
  value       numeric,
  source      text not null default 'BP2027',
  unique (hotel_id, period, metric_key, source)
);

-- ──────────────────────────────────────────────────────────────────────────
-- Audit findings (5-layer pipeline, Phase 3)
-- ──────────────────────────────────────────────────────────────────────────
create table audit_findings (
  id           uuid primary key default gen_random_uuid(),
  upload_id    uuid not null references uploads (id) on delete cascade,
  hotel_id     uuid not null references hotels (id) on delete cascade,
  layer        int not null check (layer between 1 and 5),
  severity     finding_severity not null,
  rule_code    text not null,
  message      text not null,
  source_cell  text,
  status       finding_status not null default 'open',
  created_at   timestamptz not null default now(),
  resolved_by  uuid references profiles (id),
  resolved_at  timestamptz
);

-- ──────────────────────────────────────────────────────────────────────────
-- Human commentary override (U6)
-- ──────────────────────────────────────────────────────────────────────────
create table commentary (
  id          uuid primary key default gen_random_uuid(),
  hotel_id    uuid references hotels (id) on delete cascade,  -- null = portfolio
  period      date not null,
  author      uuid references profiles (id),
  body        text not null,
  pinned      boolean not null default false,
  created_at  timestamptz not null default now()
);

-- ──────────────────────────────────────────────────────────────────────────
-- Comparisons — materialised per close for fast dashboards
-- (regular table for now; recomputed on new upload or budget change)
-- ──────────────────────────────────────────────────────────────────────────
create table comparisons (
  hotel_id    uuid not null references hotels (id) on delete cascade,
  period      date not null,
  metric_key  text not null references metric_catalog (metric_key),
  actual      numeric,
  budget      numeric,
  last_year   numeric,
  last_month  numeric,
  primary key (hotel_id, period, metric_key)
);

-- ──────────────────────────────────────────────────────────────────────────
-- Row-Level Security — single-tenant: any authenticated user can read;
-- writes land through service-role (parser/edge functions) or managers+.
-- Tighten per-role in a later migration.
-- ──────────────────────────────────────────────────────────────────────────
alter table profiles       enable row level security;
alter table hotels         enable row level security;
alter table metric_catalog enable row level security;
alter table uploads        enable row level security;
alter table metrics        enable row level security;
alter table budgets        enable row level security;
alter table audit_findings enable row level security;
alter table commentary     enable row level security;
alter table comparisons    enable row level security;

-- Read: any signed-in user
create policy "read for authenticated" on hotels         for select to authenticated using (true);
create policy "read for authenticated" on metric_catalog for select to authenticated using (true);
create policy "read for authenticated" on uploads        for select to authenticated using (true);
create policy "read for authenticated" on metrics        for select to authenticated using (true);
create policy "read for authenticated" on budgets        for select to authenticated using (true);
create policy "read for authenticated" on audit_findings for select to authenticated using (true);
create policy "read for authenticated" on commentary     for select to authenticated using (true);
create policy "read for authenticated" on comparisons    for select to authenticated using (true);

-- Profiles: a user sees and edits only their own row
create policy "own profile read"  on profiles for select to authenticated using (auth.uid() = id);
create policy "own profile write" on profiles for update to authenticated using (auth.uid() = id);

-- Commentary: any signed-in user can add a note; authors edit their own
create policy "add commentary"  on commentary for insert to authenticated with check (auth.uid() = author);
create policy "edit own note"   on commentary for update to authenticated using (auth.uid() = author);

-- New auth users get a profile row automatically
create function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end; $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();
