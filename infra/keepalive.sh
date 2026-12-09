#!/usr/bin/env bash
# Keep the Supabase free-tier project from pausing (pauses after ~7 days idle).
# Add to cron (daily) in WHM. Replace the URL/key or source them from an env file.
# A trivial authenticated REST call counts as activity.
set -euo pipefail

: "${SUPABASE_URL:?set SUPABASE_URL}"
: "${SUPABASE_ANON_KEY:?set SUPABASE_ANON_KEY}"

curl -fsS \
  -H "apikey: ${SUPABASE_ANON_KEY}" \
  -H "Authorization: Bearer ${SUPABASE_ANON_KEY}" \
  "${SUPABASE_URL}/rest/v1/hotels?select=code&limit=1" \
  >/dev/null && echo "$(date -u +%FT%TZ) keepalive ok"
