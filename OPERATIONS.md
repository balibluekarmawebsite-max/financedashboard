# Blue Karma Finance Intelligence — Operations Runbook

This is the practical, month-to-month guide for running the finance dashboard
yourself. It covers the three things you'll actually do: **add a new month of
data**, **redeploy the website**, and **manage the secrets / AI**. It also has a
quick map of how the whole system fits together and a troubleshooting section.

> Audience: you, the operator. No prior backend experience assumed — every step
> is a command you can copy. Anything marked ⚠️ touches a secret or production,
> so read it before running.

---

## 1. What the system is (one minute)

```
  Excel P&L + Balance Sheet          Parser (Python)            Supabase (cloud DB)         Website (static SPA)
  one pair per hotel per month  ──▶  detect + extract + score ──▶  hotels / metrics /    ──▶  finance.bluekarmasecrets.com
                                     monthly_update.sh             budgets / uploads          (React, served by cPanel)
                                                                        │
                                                                        └──▶ Ask AI  ──▶  Supabase Edge Function ──▶ Groq
```

- **Three properties**, keyed internally by code:
  - **BKS** — Blue Karma Seminyak (Seminyak), 18 rooms
  - **BKU** — Blue Karma Ubud (Ubud), 20 rooms
  - **BKV** — Blue Karma Village (Umalas), 15 rooms
- **Supabase** holds the data. Project ref: `bmawlazbqdmkzrbcfxty`
  (URL `https://bmawlazbqdmkzrbcfxty.supabase.co`).
- The **website** is a static build (plain HTML/JS) served from your cPanel
  server. It reads the DB directly in the browser using the *publishable* key.
- **Ask AI** runs server-side in a Supabase Edge Function so the Groq key and
  the service key stay off the browser.

### The two Supabase keys — never mix them up ⚠️

| Key | Looks like | Where it lives | Can it be public? |
|-----|-----------|----------------|-------------------|
| **Publishable** | `sb_publishable_…` | website build (`apps/web/.env.local`) | Yes — browser-safe, read-only via RLS |
| **Secret (service role)** | `sb_secret_…` | parser (loading data) + Edge Function secrets | **NO — never in the browser or the repo** |

If you ever paste the secret key somewhere public, rotate it in the Supabase
dashboard (Settings → API) immediately.

---

## 2. Add a new month of data (the main monthly task)

You do this once a month when the new P&L and Balance Sheet workbooks are ready.

### 2.1 One-time setup (first run only)

On whatever machine you run the parser from (your laptop or the server):

```bash
cd services/parser
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### 2.2 Lay out the month's files

Put the month's workbooks in one folder. The parser reads `.xls`/`.xlsx` and
pairs each hotel's P&L with its Balance Sheet by looking inside the files, so
exact filenames don't matter — but keeping one folder per month keeps you sane:

```
~/finance-months/
  2026-12/
    Seminyak P&L Dec 2026.xlsx
    Seminyak Balance Sheet Dec 2026.xlsx
    Ubud P&L Dec 2026.xlsx
    ...
```

### 2.3 Run the one command ⚠️

```bash
cd services/parser
source .venv/bin/activate

SUPABASE_URL=https://bmawlazbqdmkzrbcfxty.supabase.co \
SUPABASE_KEY=sb_secret_YOUR_SERVICE_KEY \
./monthly_update.sh ~/finance-months/2026-12
```

What it does, in order:
1. **Parses** every workbook in the folder → writes `ingest_out_<timestamp>/metrics.jsonl`
   plus a `manifest.json` showing what mapped to what and a quality score.
2. **Loads** those rows into Supabase (one `uploads` row + `metrics` +
   `budgets` per hotel/period). It's **idempotent** — re-running the same month
   replaces that month cleanly, so it's safe to run twice.

**Always dry-run first if you're unsure** — it parses and shows what *would*
load without writing anything:

```bash
SUPABASE_URL=... SUPABASE_KEY=... ./monthly_update.sh --dry-run ~/finance-months/2026-12
```

### 2.4 Verify

- Open `ingest_out_<timestamp>/manifest.json` and skim the confidence/quality
  scores. Anything low means a workbook didn't match the expected layout —
  check that hotel's file before trusting its numbers.
- Open the dashboard. The new month should appear in the Portfolio trend,
  Properties pace, and the Audit page (which shows the latest upload per hotel).

The dashboard reads the DB live — **no website redeploy is needed just to show
new data.** You only redeploy when the *code* changes (section 3).

### 2.5 Export / extract all stored data

To pull everything back out of the database — for a backup, to open in Excel, to
reconcile against the source workbooks, or to feed a report — run:

```bash
cd services/parser
SUPABASE_URL=https://bmawlazbqdmkzrbcfxty.supabase.co \
SUPABASE_KEY=sb_secret_YOUR_SERVICE_KEY \
python export_supabase.py --url "$SUPABASE_URL"
```

It writes `export_<timestamp>/` containing:
- `all_metrics_long.csv` — one row per (hotel, month, metric) with actual + budget
- `<CODE>_monthly.csv` — per property, metrics down the side and months across
  the top (a P&L-style monthly grid)
- `PORTFOLIO_monthly.csv` — the three hotels combined (money summed, rates averaged)
- `summary.txt` — months covered per property, and it **flags any month missing a
  metric** — the fastest way to confirm everything is stored and spot gaps.

### 2.6 Full-fidelity capture (every P&L line item)

The headline pipeline (2.1–2.3) stores 13 summary metrics. The **full-capture**
pipeline stores *everything* — every labeled line of every department sheet
(ROOMS, F&B, GALLERY, SPA, Wellness, OOD, A&G, S&M, POMEC, NON OP) and the
consolidation, with all value columns (actual, budget, variance, last month,
last year, YTD actual, YTD budget). ~620 line items per property per month.

One-time setup: run `supabase/migrations/0005_line_items.sql` in Supabase → SQL
Editor (creates the `line_items` table).

Load a month's P&L workbooks into full capture:

```bash
cd services/parser
source .venv/bin/activate
SUPABASE_KEY=sb_secret_YOUR_SERVICE_KEY \
python load_line_items.py --url https://bmawlazbqdmkzrbcfxty.supabase.co ~/finance-months/2026-10
```

(Pass the URL literally to `--url`. Don't write `--url "$SUPABASE_URL"` on the
same line as an inline `SUPABASE_URL=…` — the shell expands `$SUPABASE_URL`
before the assignment applies, so `--url` ends up empty. The `SUPABASE_KEY=…`
prefix is fine because the script reads it from the environment.)

- It detects the hotel (from the filename, incl. legacy BKD* names) and the
  reporting month (from the "Accounting Period" banner) automatically.
- Idempotent per (hotel, month) — safe to re-run.
- Preview first with `--dry-run` (reads and counts, writes nothing).
- Point it at your whole archive of P&L files to back-fill all history at once.

Extraction is layout-aware (it reads each sheet's header row, not fixed cell
positions), so it handles per-property differences — e.g. BKU splitting SPA and
Wellness into separate lines, which the 13-metric loader dropped. To preview one
file's capture as CSV without touching the database:

```bash
python extract_full.py "path/to/<hotel> P&L <month>.xlsx" out.csv
```

### 2.7 Download a month back out (from the dashboard)

Open **Full P&L** in the sidebar, pick a property tab and a month, then click
**Excel**. It downloads `<CODE>_PnL_<YYYY-MM>.xlsx` — one worksheet per
department (the original tab names), the "Accounting Period" banner, and the
same column headers (DESCRIPTION, ACTUAL, BUDGET, VARIANCE, LAST MONTH, LAST
YEAR, YTD ACTUAL, YTD BUDGET), every line in order.

Because the banner and headers match what the loader reads, a downloaded file
can be re-ingested by `load_line_items.py` with no data loss — upload and
download are the same format. It is a faithful **data** copy, not a pixel clone:
the original file's derived % columns, formulas and styling are not stored, so
they are not reproduced.

### 2.8 Balance Sheet capture

The monthly reporting pack is two files: the P&L (above) **and** a Balance
Sheet workbook. The Balance Sheet is a separate statement with its own pipeline.

A Balance Sheet workbook is built from one input hub and two derived layers:

```
Macro (COA trial balance)  ->  Sched A.1..A.23 (grouped detail)  ->  BS-Rp / BS-US$ (the statement)
```

Only **Macro** is real input — a chart-of-accounts trial balance (COA code,
description, Current Month, Last Month, Last Year). The schedules and the
two-sided statement are all formulas off Macro. We store the computed values of
all three layers so the statement, its schedules and the accounts can be shown
and re-exported without the source file.

One-time setup: run `supabase/migrations/0006_balance_sheet.sql` in Supabase →
SQL Editor (creates `bs_lines`, `bs_schedule_items`, `bs_accounts`).

Load a month's Balance Sheet workbooks:

```bash
cd services/parser
source .venv/bin/activate
SUPABASE_KEY=sb_secret_YOUR_SERVICE_KEY \
python load_balance_sheet.py --url https://bmawlazbqdmkzrbcfxty.supabase.co ~/finance-files/balance-sheets
```

- Detects hotel + month automatically; idempotent per (hotel, month).
- Point it at a mixed folder — files that are not Balance Sheets (e.g. P&L
  workbooks) extract nothing and are skipped.
- Preview with `--dry-run`. Back-fill history by pointing it at your archive.

View it in the dashboard under **Balance Sheet** (property tabs, IDR/USD toggle,
a balance check, and the 23 schedules as drill-downs), and click **Excel** to
download `<CODE>_BalanceSheet_<YYYY-MM>.xlsx` — BS-Rp, BS-US$, all schedules and
the Macro tab, re-ingestible by `load_balance_sheet.py`.

To preview one file's capture without touching the database:

```bash
python extract_bs.py "path/to/<hotel> Balance Sheet <month>.xlsx"
```

### 2.9 VHP scraper ingestion API (automated monthly pull)

Instead of loading Excel files by hand, your VHP scraper (ScraperV2) **POSTs the
raw monthly CSV straight to the dashboard** via the `ingest` Edge Function, which
parses and stores it. One POST per (property, statement, month).

- Endpoint (POST + GET): `https://bmawlazbqdmkzrbcfxty.supabase.co/functions/v1/ingest`
- Auth: `Authorization: Bearer <INGEST_API_KEY>` — one bearer token you issue.
- POST body: `{ property, statement, period, tab, csv }` — `csv` is the source of
  truth; the function parses it. `pnl` (CONSILIDATION (IDR)) → full `line_items`
  **and** the 13 headline `metrics` (revenue, GOP, EBITDA, owner profit, cost,
  payroll, revenue mix, rooms sold, ADR, RevPar, occupancy), so a brand-new month
  lights up the **whole** dashboard (Portfolio / Performance / Ask AI / charts),
  not only Full P&L. `balance_sheet` is wired too: POST each tab — `BS-Rp` /
  `BS-US$` → `bs_lines`, `Sched A.1`–`A.23` → `bs_schedule_items`, `Macro` →
  `bs_accounts`. `cash_flow` (tab `CASH FLOW`) → `cf_lines`, the three-section
  statement; its response carries `reconciles` (beginning + net = ending).
- Idempotent: a re-POST replaces that month's `line_items` for the tab and
  rewrites its `uploads` + `metrics` (latest wins). Re-posting a month that was
  Excel-loaded resets that month's audit `findings` (they hang off the upload).
- Verify a month: `GET …/ingest?property=BKV&statement=pnl&year=2026&month=11`.
- Full contract, column map and responses: `supabase/functions/ingest/README.md`.

One-time deploy (the bearer token is the gate, so deploy without the JWT check):

```bash
export INGEST_API_KEY="$(openssl rand -hex 32)"
supabase secrets set INGEST_API_KEY="$INGEST_API_KEY" --project-ref bmawlazbqdmkzrbcfxty
supabase functions deploy ingest --no-verify-jwt --project-ref bmawlazbqdmkzrbcfxty
```

Give `INGEST_API_KEY` to the scraper host as an env var (never commit it, never
paste it in chat). Rotate anytime by re-running the first two commands. Once a
month is ingested it appears on the dashboard and the **Download** buttons
regenerate the styled Excel — so the scraper feeds both the dashboard and the
workbook from one call.

### 2.10 Complete monthly feed — what the scraper posts for a full dataset

For a month to be **complete** (both P&L and Balance Sheet), the scraper posts
this set **per property** (BKS, BKU, BKV). This is exactly the run validated for
November 2026 — 1 P&L tab + up to 25 balance-sheet tabs, × 3 properties.

| Statement | Tab(s) to POST | → table | Required? |
|---|---|---|---|
| `pnl` | `CONSILIDATION (IDR)` | `line_items` + `metrics` | **Yes** — lights up the whole dashboard |
| `balance_sheet` | `BS-Rp` | `bs_lines` | **Yes** — the statement, and it must balance |
| `balance_sheet` | `Sched A.1` … `A.23` | `bs_schedule_items` | Schedule drill-down / tie-out |
| `balance_sheet` | `Macro` | `bs_accounts` | COA account-level detail |
| `balance_sheet` | `BS-US$` | `bs_lines` (USD) | Optional — only if you track USD |
| `cash_flow` | `CASH FLOW` | `cf_lines` | Statement of cash flows (its own page) |

- **P&L is one tab.** `CONSILIDATION (IDR)` is the entire P&L feed; nothing else
  is needed for the P&L side (it also derives the 13 headline metrics).
- **Balance Sheet is multi-tab.** `BS-Rp` alone makes the Balance Sheet page show
  and balance; add the 23 schedules + `Macro` for the full supporting detail.
- **Cash Flow is one tab** (`CASH FLOW`). The cash-flow workbook's other tab,
  `MACRO`, is the same COA ledger — post it as `balance_sheet`/`Macro`, or skip
  it; don't post it as `cash_flow`.

Monthly sanity check (what "good" looks like — all held for Nov 2026 across the
three properties):

1. **Balances:** every `BS-Rp` has `TOTAL ASSETS` = `TOTAL LIABILITIES & CAPITAL`.
2. **Schedule ties:** each `Sched A.N` grand total equals its `BS-Rp` line — with
   one accounting nuance: the **fixed-asset schedules (A.8 / A.9 / A.10) tie to
   the net `BOOK VALUE` line**, not the gross cost line, because gross −
   accumulated depreciation = the schedule's net total.
3. **Freshness:** the rows' `created_at` is the day the scraper ran (a re-POST
   replaces that tab's scope: `BS-Rp`/`BS-US$` by currency, `Sched A.N` by
   schedule, `Macro` for the month).
4. **Cash flow reconciles:** `cash_flow` → `cf_lines`; beginning + net = ending,
   and ending equals the BS `Cash And Bank`. The POST response's `reconciles:true`
   confirms it, and the Cash Flow page shows the same check.

---

## 3. Redeploy the website (only when code changes)

The site is a static build on your cPanel server. Redeploy when you've pulled
new code or changed `apps/web`. Run this on the **server** over SSH:

```bash
cd /home/ethnicet/bkfin-build
git pull
cd apps/web
npm ci
npm run build
rsync -a --delete --exclude='.well-known' dist/ /home/ethnicet/public_html/finance.bluekarmasecrets.com/
chown -R ethnicet:ethnicet /home/ethnicet/public_html/finance.bluekarmasecrets.com
```

Notes:
- `--exclude='.well-known'` preserves the AutoSSL/ACME challenge files, so HTTPS
  keeps working across deploys.
- The build reads `apps/web/.env.local` for the Supabase URL + **publishable**
  key. That file lives on the server and is **not** committed. If you ever need
  to recreate it:
  ```bash
  cat > /home/ethnicet/bkfin-build/apps/web/.env.local <<'EOF'
  VITE_SUPABASE_URL=https://bmawlazbqdmkzrbcfxty.supabase.co
  VITE_SUPABASE_ANON_KEY=sb_publishable_YOUR_PUBLISHABLE_KEY
  EOF
  ```
  (Only the publishable key goes here — never the secret key.)
- Verify after deploy:
  ```bash
  curl -sI https://finance.bluekarmasecrets.com | head -1   # expect HTTP/2 200
  ```

---

## 4. Secrets & the Ask AI agent

### 4.1 Where every secret lives

| Secret | Home | Used for |
|--------|------|----------|
| `sb_publishable_…` | `apps/web/.env.local` on the server | browser reads the DB |
| `sb_secret_…` | passed as `SUPABASE_KEY` when loading; also a Function secret | parser writes; Edge Function reads |
| `GROQ_API_KEY` | Supabase → Edge Functions → **Secrets** | Ask AI calls Groq |
| `GROQ_MODEL` | Supabase Function secret (optional) | which Groq model to use |

### 4.2 The Ask AI Edge Function

- The function **must be named exactly `ask`** — the website calls
  `supabase.functions.invoke("ask", …)`. If you recreate it, don't accept the
  auto-generated name (e.g. `swift-task`); rename it to `ask`.
- Its code is in `supabase/functions/ask/index.ts`. It reads hotels/metrics/
  budgets with the service key, builds a **factual context** (latest month per
  hotel: actual vs budget vs last year, portfolio totals, 12-month trend), and
  asks Groq to answer **only from those numbers**.
- Model: it defaults to `openai/gpt-oss-120b`. To change it, set the
  `GROQ_MODEL` secret (e.g. `openai/gpt-oss-20b`). ⚠️ `llama-3.3-70b-versatile`
  is Enterprise-only now and will 404 on the free tier — don't use it.

Deploy the function from the Supabase dashboard (Edge Functions → the `ask`
function → paste the file contents) or via the Supabase CLI if you set it up.

### 4.3 Quick health check for Ask AI

Ask it something you can verify, e.g. *"What was owner profit last month vs
budget?"* The answer should quote exact Rupiah figures that match the dashboard.
If it errors, see troubleshooting below.

---

## 5. Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| `monthly_update.sh` says "no metrics extracted" | Workbooks didn't match expected layout, or wrong folder | Open `manifest.json`; confirm the folder has the P&L **and** Balance Sheet for each hotel |
| Load fails with 401/403 | Wrong or missing `SUPABASE_KEY` | Use the `sb_secret_…` service key, not the publishable one |
| Load fails with 409 duplicate key | (already handled) budgets upsert conflict | Re-run — the loader deletes+recreates the month idempotently |
| New month not on dashboard | Browser cache, or load didn't run | Hard-refresh; re-run the load; check the Audit page's latest upload |
| Website shows old code after deploy | Build not rsynced, or cache | Re-run the deploy block; hard-refresh; confirm `curl -sI` returns 200 |
| HTTPS broken after deploy | `.well-known` got wiped | Ensure `--exclude='.well-known'` is in the rsync; re-run AutoSSL: `whmapi1 start_autossl_check_for_one_user username=ethnicet` |
| Ask AI: "Edge Function returned a non-2xx" | Groq model retired, or `GROQ_API_KEY` missing | Set `GROQ_MODEL=openai/gpt-oss-120b`; confirm `GROQ_API_KEY` secret is set |
| Ask AI: "Failed to send a request to the Edge Function" | Function not named `ask`, or not deployed | Rename/redeploy the function as `ask` |
| A hotel shows wrong rooms / name | `hotels` row drifted | Codes are BKS/BKU/BKV; rooms 18/20/15 — fix the `hotels` row in Supabase |

---

## 6. Security posture & required settings ⚠️

This is a **public GitHub repo** and the website reads the database **directly
from the browser** with the publishable key. That design is safe *only* because
of the controls below. Two of them are dashboard settings you must confirm — I
can't set them from code.

### What's already enforced (in code / SQL)
- **No secrets in the repo.** Scanned tree + full git history: clean. Only the
  publishable key ships to the browser (safe by design); the secret and Groq
  keys live only in the parser env and Supabase Function secrets.
- **Row-Level Security** on every table. The anonymous (logged-out) role can
  read only hotel names + metric definitions — **no financial figures**.
  Signed-in users can read financials but **cannot write** them; only the
  service-role key (parser) writes.
- **Ask AI requires a signed-in user.** The `ask` function verifies the
  caller's session and refuses the public anon key, so no one can pull
  financials through the AI without logging in. It also validates the property
  filter and treats the question as untrusted input.

### ⚠️ You must confirm these two settings
1. **Disable public sign-ups** — Supabase → Authentication → Providers (or
   Settings) → turn **OFF** "Allow new users to sign up". This is the single
   most important control: if sign-ups are open, anyone could register and then
   read all financials (RLS allows any *authenticated* user to read). Create the
   2–3 real user accounts manually (Authentication → Users → Add user) and keep
   sign-ups closed.
2. **Set the AI function's allowed origin (optional but recommended)** — add a
   Function secret `ALLOWED_ORIGIN=https://finance.bluekarmasecrets.com` so only
   your site can call Ask AI from a browser.

### Ask AI daily usage cap (cost guard)
On top of the sign-in requirement, Ask AI caps how many questions one user can
ask per day, so a stuck loop or a stolen session can't run up Groq cost.
- One-time: run `supabase/migrations/0004_ai_usage.sql` in Supabase → SQL
  Editor (creates the `ai_usage` counter + `increment_ai_usage` function).
- Tune the limit with the Function secret `AI_DAILY_LIMIT` (default **50**).
- A user over the limit gets a friendly "Daily question limit reached" message
  and can ask again the next day. The counter fails open if it errors, so a
  database hiccup never blocks the feature — the sign-in gate is the real guard.

### After changing the `ask` function
Redeploy it (Supabase → Edge Functions → `ask` → paste the updated
`supabase/functions/ask/index.ts`, or `supabase functions deploy ask`). The new
auth gate and usage cap only take effect once redeployed. Test: logged in, Ask
AI answers; the function should reject calls that carry only the anon key.

### If a key ever leaks
Rotate it in Supabase → Settings → API (secret key) or console.groq.com (Groq
key), update the parser env / Function secret, and redeploy.

---

## 7. Handy reference

- **Repo:** `balibluekarmawebsite-max/financedashboard` (public)
- **Dev branch:** `claude/laughing-heisenberg-9x8xk5`
- **Supabase project ref:** `bmawlazbqdmkzrbcfxty`
- **Live site:** https://finance.bluekarmasecrets.com
- **Server account:** `ethnicet` on the cPanel host (IP `129.121.74.170`)
- **Docroot:** `/home/ethnicet/public_html/finance.bluekarmasecrets.com`
- **Build checkout on server:** `/home/ethnicet/bkfin-build`
- **DNS:** Cloudflare, A record (DNS-only / grey cloud) → server IP

Local dev (on your machine):

```bash
cd apps/web
npm install
npm run dev        # http://localhost:5173, uses apps/web/.env.local
npx tsc --noEmit   # typecheck
npm run build      # production build into dist/
```

Parser tests:

```bash
cd services/parser && source .venv/bin/activate && python -m pytest
```

Post-deploy health check (run after redeploying the site or the `ask` function):

```bash
# Site only:
./scripts/healthcheck.sh

# Full check (also verifies the data + AI boundaries) — pass the PUBLIC key:
SUPABASE_ANON_KEY=sb_publishable_YOUR_PUBLISHABLE_KEY ./scripts/healthcheck.sh
```

It verifies the site returns 200, that the public key can read hotel names but
**not** financial metrics (RLS boundary), and that anonymous Ask AI calls are
refused (auth-gate). It uses only public values — never pass the secret key. Exit
code is 0 only if everything passes, so you can later wire it into cron/CI.
