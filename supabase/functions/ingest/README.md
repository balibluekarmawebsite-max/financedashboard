# Ingestion API (`ingest`) — the endpoint your VHP scraper posts to

Your scraper pulls each month's numbers out of VHP and **POSTs them here as
JSON**. The function authenticates with an API key, validates the payload, and
writes it into the dashboard tables. Once a month is ingested it shows on the
dashboard immediately, and the **Download** buttons regenerate the styled Excel
— so one POST feeds both the dashboard and the workbook.

- **Endpoint:** `https://bmawlazbqdmkzrbcfxty.supabase.co/functions/v1/ingest`
- **Method:** `POST`
- **Auth header:** `X-API-Key: <INGEST_API_KEY>`
- **Content-Type:** `application/json`
- **One call = one hotel + one month + one dataset.** Loop in the scraper.
- **Idempotent:** re-posting a month replaces it (delete-then-insert), so a
  re-run or a correction is always safe.

## Auth

The scraper holds a single secret, the **ingest API key** — never the Supabase
service key. Set it once (see Deploy) and send it on every request as
`X-API-Key`. A missing/wrong key gets `401`.

## Common fields (every request)

| field     | type   | notes                                                        |
|-----------|--------|-------------------------------------------------------------|
| `hotel`   | string | `BKS`, `BKU`, `BKV` (legacy `BKDS`/`BKDU`/`BKDV` accepted).  |
| `period`  | string | `"YYYY-MM"` (e.g. `"2026-12"`). Stored as the 1st of month.  |
| `dataset` | string | `"pnl"` or `"balance_sheet"`.                                |

## Dataset `pnl` → `line_items`

Add a `rows` array. One object per P&L line (every department sheet + the
consolidation). Only `sheet`, `line_item`, `row_index` are required; every value
is optional and may be `null`, a number, or a numeric string (`"1,234"` is fine).

| field        | type    | →  column      |
|--------------|---------|----------------|
| `sheet`      | string  | `sheet`        | e.g. `"F&B"`, `"ROOMS"`, `"CONSILIDATION (IDR)"`
| `section`    | string? | `section`      | section header above the line (optional)
| `line_item`  | string  | `line_item`    | the row label, verbatim
| `row_index`  | integer | `row_index`    | source row number — keeps order + uniqueness
| `actual`     | number? | `actual`       |
| `budget`     | number? | `budget`       |
| `variance`   | number? | `variance`     |
| `last_month` | number? | `last_month`   |
| `last_year`  | number? | `last_year`    |
| `ytd_actual` | number? | `ytd_actual`   |
| `ytd_budget` | number? | `ytd_budget`   |

```bash
curl -sS -X POST "https://bmawlazbqdmkzrbcfxty.supabase.co/functions/v1/ingest" \
  -H "X-API-Key: $INGEST_API_KEY" -H "Content-Type: application/json" \
  --data '{
    "hotel": "BKS", "period": "2026-12", "dataset": "pnl",
    "rows": [
      { "sheet": "F&B", "section": "REVENUE", "line_item": "Food Revenue",
        "row_index": 12, "actual": 123456, "budget": 130000, "variance": -6544,
        "last_month": 120000, "last_year": 110000,
        "ytd_actual": 1200000, "ytd_budget": 1300000 }
    ]
  }'
# -> { "ok": true, "hotel": "BKS", "period": "2026-12-01", "dataset": "pnl",
#      "loaded": { "line_items": 1 } }
```

## Dataset `balance_sheet` → `bs_lines` / `bs_schedule_items` / `bs_accounts`

Instead of `rows`, send up to three arrays (mirrors the workbook's three layers).
Send at least `statement` and/or `accounts`.

**`statement[]`** (the two-sided BS-Rp / BS-US$):
`currency` (`"IDR"`/`"USD"`), `side` (`"asset"`/`"liability"`), `section?`,
`line_item`, `sch_ref?` (e.g. `"A.1"`), `row_index`, `this_month?`,
`last_month?`, `is_total?`.

**`schedules[]`** (A.1 … A.23 detail):
`schedule` (e.g. `"A.1"`), `schedule_title?`, `section?`, `line_item`,
`row_index`, `current_month?`, `last_month?`, `is_total?`.

**`accounts[]`** (the Macro COA trial balance — the real input layer):
`coa_group?`, `coa_code?`, `description?`, `row_index`, `current_month?`,
`last_month?`, `last_year?`.

```bash
curl -sS -X POST ".../functions/v1/ingest" \
  -H "X-API-Key: $INGEST_API_KEY" -H "Content-Type: application/json" \
  --data '{
    "hotel": "BKS", "period": "2026-12", "dataset": "balance_sheet",
    "statement": [ { "currency":"IDR","side":"asset","section":"1. CURRENT ASSETS",
                     "line_item":"Cash And Bank","sch_ref":"A.1","row_index":10,
                     "this_month":2797018728,"last_month":3578347373 } ],
    "schedules": [ { "schedule":"A.1","schedule_title":"CASH & BANK",
                     "line_item":"Cash in Hand","row_index":12,"current_month":5000000 } ],
    "accounts":  [ { "coa_group":"0110 - CASH & BANK","coa_code":"110-10-001",
                     "description":"Cash in Hand","row_index":12,"current_month":5000000 } ]
  }'
```

## Responses

- `200 { ok: true, hotel, period, dataset, loaded: { <table>: <count> } }`
- `400` bad hotel / period / dataset, or a row missing a required field (the
  message names the row).
- `401` missing/invalid API key.
- `413` payload over 8 MB, or an array over its row cap.
- `500` server/database error (the message is included).

## Deploy / configure (one time)

```bash
# 1) pick a strong key (don't paste it into chat — keep it on your machine)
export INGEST_API_KEY="$(openssl rand -hex 32)"

# 2) store it as a Function secret
supabase secrets set INGEST_API_KEY="$INGEST_API_KEY" --project-ref bmawlazbqdmkzrbcfxty

# 3) deploy the function WITHOUT the JWT gate (the API key is the gate)
supabase functions deploy ingest --no-verify-jwt --project-ref bmawlazbqdmkzrbcfxty
```

Then give `INGEST_API_KEY` to the scraper (as an env var on the scraper host).
Rotate anytime by repeating steps 1–2; the old key stops working immediately.

> The field names above mirror the database columns exactly. If your scraper's
> native output uses different names/shapes, send one real sample and a thin
> adapter is added here — the endpoint, auth and storage stay the same.
