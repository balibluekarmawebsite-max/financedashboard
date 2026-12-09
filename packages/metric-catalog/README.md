# metric-catalog

The authoritative list of USALI metrics (~147) shared by the parser, the API, and
the frontend — one row per metric with its label, section/segment, unit, USALI ref,
and `higher_is_better` flag (which drives all status colouring centrally).

Seeded into `metric_catalog` (see `supabase/migrations/0001_init.sql`) and frozen in
**Phase 1** from the real sample P&L. Until then this package is a placeholder; do not
hard-code a catalog from the synthetic `finance.ts` data.
