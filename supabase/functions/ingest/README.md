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

- Row 0 (title/period/created banner) is skipped. A row with col 13 set is a
  section header (sets context); a row with col 14 set is a line/total. Blank
  spacer rows are skipped. Numbers: commas/spaces stripped, `(x)` → −x,
  `#REF!`/blank → null. The statistics block (Room Count, Occupancy, ADR,
  RevPar) is kept as line items (values are counts/ratios, stored as given).
- `row_index` = the CSV source row number (keeps order + uniqueness).

### Balance Sheet / Cash Flow

Transport is identical; the layouts differ. Send **one real sample CSV** for
each and the parser is added — until then those POSTs return `422` (the scraper
won't retry).

### Idempotency — REPLACE, latest wins

A re-POST for the same `(property, statement, month)` **replaces** that month's
rows for the tab (delete-then-insert), so restatements overwrite cleanly rather
than append.

### POST responses

- `200 { ok:true, property, statement, period:{year,month}, tab, rows:N }`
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
