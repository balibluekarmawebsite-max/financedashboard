# metric-catalog

The authoritative list of metrics shared by the parser, the API, and the frontend —
one row per metric with its label, section, unit, and `higher_is_better` flag (which
drives all status colouring centrally).

## Files

- **`draft_catalog.json`** — auto-generated from the real BKDS Sep-2026 workbook by the
  parser (`services/parser/cli.py --catalog`). 112 entries. **Draft, pending freeze.**
- `catalog.json` — the frozen, reviewed catalog (created at the freeze step). Not yet present.

## Freeze process (the one review step everything depends on)

1. Review `draft_catalog.json` (or the generated `BKDS_metric_catalog_review.csv`):
   - canonicalize the ~20 headline keys (e.g. `total_revenue`, `gop`, `ebitda`, `owner_profit`)
     — some currently inherit a nearby section prefix (e.g. `other_expenses_total_ebitda`);
   - confirm `unit` (IDR / PCT / NUM) and `higher_is_better` per metric;
   - set `section` for the profitability totals (GOP/EBITDA/Owner Profit) explicitly.
2. Save as `catalog.json`, drop `_review` flags, bump a `version`.
3. Seed into Supabase `metric_catalog`; the parser matches labels → `metric_key` from it.

Do not hand-write a catalog from the synthetic `apps/web/src/data/finance.ts` — that data
is illustrative only. The real structure is in `docs/PNL_WORKBOOK_ANATOMY.md`.
