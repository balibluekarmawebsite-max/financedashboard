# Phase 1 — Ingestion & Metric Catalog (build plan)

Grounded in the real BKDS workbooks (see `PNL_WORKBOOK_ANATOMY.md`). Goal: turn the two
monthly workbooks into stored, comparable metrics with provenance and a quality score.

## 1. Parser service (`services/parser`)

**Stack:** Python 3.11 · FastAPI · openpyxl (+ pandas for tabular ops) · uvicorn, run as a
systemd service on the dedicated box, reverse-proxied by Apache (see `DEPLOYMENT_CPANEL.md`).

**Modules**
```
services/parser/
├─ app.py                # FastAPI: POST /parse (multipart xlsx), GET /health
├─ detect.py            # hotel + period + workbook-type fingerprinting
├─ grid.py              # header detection: find description col + data-col offsets
├─ sections.py          # section state machine over a sheet
├─ extract_pnl.py       # CONSILIDATION (IDR) → core metrics (+ statistics)
├─ extract_depts.py     # ROOMS/F&B/Spa/... → segment line items
├─ extract_forecast.py  # 3 month Forecast → forward metrics
├─ extract_cashflow.py  # Cash Flow → liquidity inputs
├─ extract_bs.py        # BS-Rp → balance-sheet items (ERM)
├─ extract_justify.py   # Justifikasi → per-line narrative + action plan
├─ quality.py           # coverage × consistency × cleanliness → /100 + confidence
├─ catalog.py           # loads packages/metric-catalog, maps labels → metric_key
└─ supabase_io.py       # upsert uploads/metrics/comparisons via service-role key
```

**Flow:** receive both files (or one at a time) → detect hotel/period/type → validation gate →
extract per sheet → map to catalog `metric_key` with `source_cell` → quality score → write to
Supabase (new `upload` row, version n+1 for a repeat hotel+period) → return summary JSON.

## 2. Metric catalog (`packages/metric-catalog`)

Derive the authoritative catalog **from `CONSILIDATION (IDR)` + `BS-Rp`**, as versioned JSON:

```jsonc
{
  "metric_key": "revenue_room",
  "label": "Room",
  "section": "REVENUE",
  "segment": "Room",
  "unit": "IDR",            // IDR | PCT | NUM | RATIO
  "usali_ref": null,
  "higher_is_better": true,
  "source": { "sheet": "CONSILIDATION (IDR)", "label_col": "M", "match": "Room" }
}
```

- One entry per labeled consolidation row (~130): statistics, revenue/cost/payroll/provision/
  other by department, dept profit, overhead, GOP, EBITDA, Nett Owner Share Profit.
- Balance-sheet entries (cash, current assets/liabilities, leasing, retained earnings…) for ERM.
- `higher_is_better` set per metric (revenue/profit true; cost/payroll/commission false) — drives
  all status colouring centrally (fixes U3, already how the UI works).
- Matching is **label-based within a section**, resilient to row shifts; cell addresses are
  recorded as found (provenance) but not relied on for matching.
- **Freeze step:** generate a draft catalog from the sample, then one review pass to name keys,
  set units and `higher_is_better`, and confirm the ~130 list. Everything downstream depends on it.

## 3. Storage (already scaffolded in `supabase/migrations/0001_init.sql`)

- `uploads` — one row per (hotel, period, version, workbook pair) + quality + confidence.
- `metrics` — long form: (upload, hotel, period, metric_key, value, source_sheet, source_cell).
  Monthly Actual/Budget/LastMonth/LastYear and YTD variants stored as distinct rows via a
  `basis` dimension (add column: `basis ∈ {actual,budget,last_month,last_year,ytd_actual,…}`).
- `comparisons` — materialised Actual/Budget/LastYear/LastMonth per metric for fast dashboards.
- New tables this phase: `metric_catalog` seed; `segment_lines` (department line items);
  `narratives` (Justifikasi text per line, for the AI agent).

## 4. API contract (parser → app/Supabase)

```
POST /parse   (multipart: pnl_file, bs_file?, hotel?, period?)
→ 200 {
    hotel: "BKDS", period: "2026-09", version: 2,
    metrics_found: 131, expected: 134, quality: 94, confidence: "HIGH",
    warnings: [ "F&B revenue 0 — packaged into Room (expected)" ],
    upload_id: "uuid"
  }
→ 422 { error: "period_mismatch", detected: "2026-09", supplied: "2026-08" }
```

Frontend Upload Center calls this (through the reverse proxy), shows the detected hotel/period
preview, quality ring, confidence badge, and version chip — matching the existing UI.

## 5. Build order (within Phase 1)

1. Scaffold FastAPI service + `/health`; local run against the two sample files.
2. `detect.py` + `grid.py` + `sections.py` (the reusable parsing core) with unit tests on the sample.
3. `extract_pnl.py` → produce the draft metric catalog JSON; **freeze catalog** (review pass).
4. `extract_bs.py` + `extract_cashflow.py` (ERM inputs) + `extract_forecast.py`.
5. `quality.py` (coverage/consistency/cleanliness) + confidence roll-up.
6. `supabase_io.py` + migration for `basis`, `segment_lines`, `narratives`; seed `metric_catalog`.
7. `extract_depts.py` + `extract_justify.py` (segment detail + narratives).
8. Wire Upload Center to `/parse`; upload history from `uploads`.

**DoD:** upload the real BKDS Sep-2026 pair → ~130 metrics stored with source cells, a quality
score, confidence, and the dashboards read September actuals from Supabase.

## 6. Open questions for the owner

- **Catalog scope for v1:** start with consolidation-level (~130 metrics) and add department/
  account-level detail next? (Recommended — fastest path to a live dashboard.)
- **Do the other two hotels (BKDU, BKV) use the identical template?** If yes, the same parser
  serves all three; if not, we fingerprint per-hotel layout variants.
- **History depth:** how many past months to backfill at launch (for trends/YoY)?
