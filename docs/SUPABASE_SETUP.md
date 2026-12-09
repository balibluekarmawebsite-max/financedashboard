# Supabase setup — step by step

One-time setup to bring the database online. ~10 minutes. Everything here is done in the
Supabase dashboard; nothing secret needs to be pasted into chat.

## 1. Apply the schema + seed data

In your Supabase project → **SQL Editor** → **New query**. Run these **in order**
(copy the file contents from this repo, paste, click **Run**):

1. `supabase/migrations/0001_init.sql` — creates all tables + Row-Level Security.
2. `supabase/seed/0002_hotels.sql` — seeds the 3 properties (BKDS/BKDU/BKV).
3. `supabase/seed/0003_metric_catalog.sql` — seeds the 112 frozen metrics.

After each runs you should see "Success". Verify in **Table Editor**: `hotels` has 3 rows,
`metric_catalog` has 112 rows.

> Re-running is safe — the seeds use `on conflict ... do update` (upsert).

## 2. Turn on email login + create your user

- **Authentication → Providers → Email**: ensure **Email** is enabled.
  (For a private tool, turn **off** "Allow new users to sign up" after you create accounts,
  so only invited people can log in.)
- **Authentication → Users → Add user** → create your own login (ota@bluekarmasecrets.com).
  A `profiles` row is created automatically by the trigger in the migration.

## 3. Give me two public values (safe to share here)

> **Note — Supabase renamed its keys (2025+).** The old names map like this:
> *anon public* → **Publishable key** (`sb_publishable_…`); *service_role* → **Secret key**
> (`sb_secret_…`). The newer `sb_publishable_` / `sb_secret_` keys are the ones to use.

- **Project URL** — **Settings → Data API** (top of the page), or the green **Connect** button.
  Looks like `https://xxxxxxxxxxxx.supabase.co`.
- **Publishable key** — **Settings → API Keys** → under *Publishable key*, the `default` row
  (`sb_publishable_…`). Supabase states these are safe to share publicly.

These two are **designed to be public** (they ship in the browser and are guarded by
Row-Level Security). Paste them in chat and I'll wire the frontend to your live database.

## 4. The Secret key — I'll request it securely

The parser writes data with the **Secret key** (`sb_secret_…`, formerly service_role), which
**bypasses RLS**. **Do not paste it in chat.** When I wire the parser to Supabase, I'll open a
secure credential form for it. For now, just keep it where it is (**Settings → API Keys**).

## 5. (Later) Keep-alive

Free projects pause after ~7 days idle. Once we're live I'll schedule `infra/keepalive.sh`
(or we upgrade to Pro to remove the pause). Nothing to do now.

---

### What happens after this
With the URL + anon key, I wire the app so login works and the dashboards read from Supabase
(empty until we ingest a month). Then I connect the parser (service-role key, requested
securely) and we upload your first real month — Phase 1 complete.
