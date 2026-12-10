#!/usr/bin/env bash
#
# monthly_update.sh — one command to add a new month of data to the dashboard.
#
# It runs the two-stage parser pipeline end to end:
#   1. batch_ingest.py  — reads the month's P&L + Balance-Sheet workbooks,
#                         detects hotel + period, extracts metrics, scores
#                         quality, and writes metrics.jsonl.
#   2. load_supabase.py — loads those metrics (actuals + budgets + one upload
#                         row per hotel/period) into Supabase, idempotently.
#
# Usage:
#   SUPABASE_URL=https://<ref>.supabase.co \
#   SUPABASE_KEY=<your sb_secret_... service key> \
#   ./monthly_update.sh <folder-with-this-months-workbooks> [more-folders...]
#
# Example:
#   SUPABASE_URL=https://bmawlazbqdmkzrbcfxty.supabase.co \
#   SUPABASE_KEY=sb_secret_xxx \
#   ./monthly_update.sh ~/finance-months/2026-12
#
# Dry run (parse + show what WOULD load, write nothing):
#   ... ./monthly_update.sh --dry-run ~/finance-months/2026-12
#
# The Secret key is read from the environment only — never hard-code it here
# and never paste it into a shared chat. It must be the sb_secret_... (service
# role) key, because loading writes server-side; the publishable key is rejected.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

DRY=""
if [[ "${1:-}" == "--dry-run" ]]; then
  DRY="--dry-run"
  shift
fi

if [[ $# -lt 1 ]]; then
  echo "error: give at least one folder of workbooks to ingest" >&2
  echo "usage: SUPABASE_URL=... SUPABASE_KEY=... ./monthly_update.sh [--dry-run] <folder> [folder...]" >&2
  exit 2
fi

: "${SUPABASE_URL:?set SUPABASE_URL=https://<ref>.supabase.co}"
: "${SUPABASE_KEY:?set SUPABASE_KEY to your sb_secret_... service key}"

# Resolve a python interpreter (prefer an activated venv).
PY="${PYTHON:-python3}"

OUT="ingest_out_$(date +%Y%m%d_%H%M%S)"
echo "==> Stage 1/2: parsing workbooks into $OUT/metrics.jsonl"
"$PY" batch_ingest.py "$@" --out "$OUT"

JSONL="$OUT/metrics.jsonl"
if [[ ! -s "$JSONL" ]]; then
  echo "error: no metrics were extracted — check the manifest at $OUT/manifest.json" >&2
  exit 1
fi

ROWS="$(wc -l < "$JSONL" | tr -d ' ')"
echo "==> parsed $ROWS hotel/period record(s). Manifest: $OUT/manifest.json"

echo "==> Stage 2/2: loading into Supabase $SUPABASE_URL ${DRY:+(dry run)}"
"$PY" load_supabase.py "$JSONL" --url "$SUPABASE_URL" $DRY

if [[ -n "$DRY" ]]; then
  echo "==> dry run complete — nothing was written."
else
  echo "==> load complete. Open the dashboard and confirm the new month appears."
  echo "    Review the manifest for any low-confidence hotels: $OUT/manifest.json"
fi
