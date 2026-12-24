# Ingestion API (`ingest`) — the endpoint ScraperV2 posts to

The scraper pulls each property's monthly statement out of VHP and **POSTs the
raw CSV, untouched**. This function parses it and stores it, so one POST feeds
both the dashboard and the Excel download. One POST per **property × statement ×
month**.

- **Endpoint (use this exact URL for POST and GET):**
  `https://bmawlazbqdmkzrbcfxty.supabase.co/functions/v1/ingest`
- **Auth:** `Authorization: Bearer <token>` (or `X-API-Key: <token>`) — one
  bearer token, checked constant-time against the `INGEST_API_KEY` secret.
- **Content-Type:** `application/json`

## POST — ingest one statement

```json
{
  "property": "BKV",                 // BKDS->Seminyak(BKS), BKDU->Ubud(BKU), BKV/BKDV->Village
  "statement": "pnl",                // pnl (wired) | balance_sheet | cash_flow (send a sample)
  "period": { "label": "NOVEMBER 2026", "year": 2026, "month": 11 },
  "currency": "IDR",
  "tab": "CONSILIDATION (IDR)",
  "format": "csv",
  "csv": "<raw CSV text — the source of truth>"
}
```

- `csv` is parsed server-side; everything else is routing/metadata.
- `period` is best-effort. If absent/partial, it's read from the CSV
  `Accounting Period: <MONTH> <YEAR>` header. `month` is 1–12.
- `property` accepts the legacy VHP tokens (`BKDS`/`BKDU`/`BKDV`) and the
  canonical codes (`BKS`/`BKU`/`BKV`).

### P&L parsing (`statement: "pnl"`, tab `CONSILIDATION (IDR)`)

The 26-column consolidation layout is parsed to `line_items`:

| CSV col | → | CSV col | → |
|---|---|---|---|
| 1 ACTUAL | `actual` | 9 LAST YEAR | `last_year` |
| 3 BUDGET | `budget` | 13 SECTION header | sets `section` |
| 5 VARIANCE | `variance` | 14 LINE label | `line_item` |
| 7 LAST MONTH | `last_month` | 15 YTD ACTUAL | `ytd_actual` |
|  |  | 17 YTD BUDGET | `ytd_budget` |

- Row 0 (title/period/created banner) is skipped. Section headers (`REVENUE`,
  `COST OF SALES`, `PAYROLL & RELATED EXPENSES`, …) arrive as **label-only,
  ALL-CAPS rows with no amounts**: they set `section` for the lines beneath and
  are not stored as rows. Any row carrying an amount is a line/total (even an
  all-caps `TOTAL REVENUE`). A col-13 value is still honoured as a fallback
  section. Blank spacers are skipped. Numbers: commas/spaces stripped, `(x)` →
  −x, `#REF!`/blank → null. The statistics block (Room Count, Occupancy, ADR,
  RevPar) is kept as line items (values are counts/ratios, stored as given).
- `row_index` = the CSV source row number (keeps order + uniqueness).

**Headline metrics.** Each P&L POST also derives the dashboard's 13 headline
metrics (`total_revenue`, `gop`, `ebitda`, `nett_owner_profit`,
`total_cost_of_sales`, `total_payroll_dept`, `revenue_room` / `revenue_fnb` /
`revenue_spa`, `rooms_sold`, `adr`, `revpar`, `occupancy`) from those lines and
writes them to `metrics` — so a brand-new month populates Portfolio /
Performance Report / Ask AI / charts, not only Full P&L. Occupancy is computed
as `Paying Room ÷ Available Rooms` (the sheet stores it as a %). This replaces
the month's `uploads` row, which cascades its previous `metrics` and any audit
`findings` for that month.

### Balance Sheet (`statement: "balance_sheet"`) — multi-tab

A balance sheet is several sheets; POST each as its own `tab`. The function
routes by `tab`:

| `tab` | → table | Layout |
|---|---|---|
| `BS-Rp` / `BS-US$` | `bs_lines` | Two-sided Assets │ Liabilities (currency from the tab name) |
| `Sched A.1` … `A.23` | `bs_schedule_items` | One supporting schedule each |
| `Macro` | `bs_accounts` | COA trial balance (current / last month / last year) |

- Columns are found by **header text** (`THIS MONTH`, `CURRENT MONTH`,
  `DESCRIPTION`, `COA`, `SCH`), so per-property quirks are tolerated. The export
  crams the title, period, `Created`, the column header and the **first** section
  into row 0; that first section is unpacked (e.g. `1. CURRENT ASSETS`,
  `HOUSE BANK`, `0110 - CASH & BANK`). Body section headers are text-only rows.
- Numbers: `BS-Rp`/`Sched` use commas + `(x)`-negatives with a bare `-` = 0;
  `Macro` is raw (decimals, leading `-`). `#REF!`/blank → null.
- Idempotent per scope: `BS-Rp`/`BS-US$` replace that **currency**'s lines;
  `Sched A.x` replaces that **schedule**; `Macro` replaces the month's accounts.
  `bs_*` tables reference hotels directly (no `uploads` row), so audit findings
  are untouched.
- Response: `{ ok:true, …, tab, rows:N }` — plus `currency` for `BS-Rp`/`BS-US$`
  and `schedule` for a schedule.

### Cash Flow (`statement: "cash_flow"`, tab `CASH FLOW`) → `cf_lines`

The three-section statement — **OPERATING / INVESTMENT / FUNDING ACTIVITIES** —
each with inflow lines, a `Cash Inflow` total, outflow lines (parenthesised
negatives), a `Cash Outflow` total and a `CASH FLOW FROM (TO) …` activity
subtotal; then `NET CASH FLOW INCREASE (DECREASE)` and `CASH & CASH EQUIVALENTS`
beginning / ending.

| CSV col | → | CSV col | → |
|---|---|---|---|
| A label | `line_item` | F last-year amount | `amount_ly` |
| B amount (Rp) | `amount` | G last-year % | `pct_ly` |
| C % | `pct` | | |

- Each row is classified into `flow`: `section` / `inflow` / `outflow` /
  `inflow_total` / `outflow_total` / `activity` / `net` / `beginning` / `ending`
  (section + totals carry `is_total`). Rows before the first section (title /
  period / column-header banner) are skipped, and parsing **stops at the ENDING
  line**, so any stray trailing cell is dropped.
- A label split by an unquoted embedded comma (e.g. `CASH & CASH EQUIVALENTS,
  BEGINNING OF PERIOD`) is rejoined, and the value columns shift with it.
- Numbers like `BS-Rp`: commas + `(x)` negatives; `#REF!`/blank → null.
- Idempotent: a re-POST replaces the month's `cf_lines`. `cf_lines` references
  hotels directly (no `uploads` row).
- **Self-check:** the response includes `reconciles` — `true` when
  `beginning + net = ending` (which also equals the BS `Cash And Bank`).
- Response: `{ ok:true, …, tab, rows:N, reconciles }`.
- The workbook's other tab, `MACRO`, is the same COA ledger as the balance
  sheet's — post that as `balance_sheet` / `Macro`, not here.

**Inspect mode (read-only, for mapping a new layout).** POST any statement with
`"inspect": true` (or `?inspect=1`): the function returns a `preview` — where the
key header words sit, plus the non-empty cells of the first ~70 rows — and
**stores nothing**: `{ ok:true, inspected:true, stored:false, preview }`.

### Idempotency — REPLACE, latest wins

A re-POST for the same `(property, statement, month)` **replaces** that month's
rows for the tab (delete-then-insert), so restatements overwrite cleanly rather
than append.

### POST responses

- `200 { ok:true, property, statement, period:{year,month}, tab, rows:N, metrics:M }`
  — `rows` = line items stored, `metrics` = headline metrics derived.
- `400` bad property/period, or no line items found in the CSV — **no retry**.
- `401` missing/invalid bearer token.
- `413` payload over 12 MB.
- `422` statement not wired yet (balance_sheet/cash_flow) — **no retry**.
- `500` server/database error — **retry with backoff**.

## GET — verify a month landed

```
GET .../functions/v1/ingest?property=BKV&statement=pnl&year=2026&month=11
Authorization: Bearer <token>
→ { ok:true, property:"BKV", statement:"pnl", period:{year:2026,month:11},
    rowCount: 163, updatedAt: "2026-12-23T04:07:12.123Z" }
```

## Deploy / configure (one time)

```bash
export INGEST_API_KEY="$(openssl rand -hex 32)"      # the bearer token; keep it off chat
supabase secrets set INGEST_API_KEY="$INGEST_API_KEY" --project-ref bmawlazbqdmkzrbcfxty
supabase functions deploy ingest --no-verify-jwt --project-ref bmawlazbqdmkzrbcfxty
```

Give the scraper the **endpoint URL** above and the **bearer token**
(`INGEST_API_KEY`) as an env var on the scraper host. Rotate anytime by
re-running the first two commands; the old token stops working immediately.
