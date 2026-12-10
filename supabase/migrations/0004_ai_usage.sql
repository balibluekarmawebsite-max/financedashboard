-- AI usage cap for the "ask" Edge Function.
--
-- The function already requires a signed-in user. This adds a per-user daily
-- counter so a runaway loop or a stolen session can't rack up Groq cost. The
-- function calls increment_ai_usage() once per question and refuses (HTTP 429)
-- when the day's count exceeds AI_DAILY_LIMIT.
--
-- Safe to re-run.

create table if not exists ai_usage (
  user_id    uuid        not null,
  day        date        not null,
  count      int         not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

-- Only the service role (the Edge Function) touches this table. RLS on + no
-- anon/authenticated policy means the browser can never read or write it;
-- service_role bypasses RLS.
alter table ai_usage enable row level security;

-- service_role still needs the table privilege even though it bypasses RLS.
grant select, insert, update, delete on ai_usage to service_role;

-- Atomic "increment and return the new count" for one user on one day.
-- security definer so it runs with the owner's rights regardless of caller.
create or replace function increment_ai_usage(p_user uuid, p_day date)
returns int
language sql
security definer
set search_path = public
as $$
  insert into ai_usage (user_id, day, count)
  values (p_user, p_day, 1)
  on conflict (user_id, day)
  do update set count = ai_usage.count + 1, updated_at = now()
  returning count;
$$;

-- The Edge Function (service_role) calls this RPC.
grant execute on function increment_ai_usage(uuid, date) to service_role;
