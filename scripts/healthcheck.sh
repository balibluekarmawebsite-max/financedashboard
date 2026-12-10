#!/usr/bin/env bash
#
# healthcheck.sh — a post-deploy smoke test for the finance dashboard.
#
# Run it after you redeploy the site or the ask function. It checks the three
# things that actually matter, using ONLY public values (no secret keys):
#
#   1. The live site responds 200 and serves the app.
#   2. The RLS read-boundary holds: the public (anon) key can read hotel names
#      but CANNOT read financial tables (metrics).
#   3. The Ask AI auth-gate is live: an anonymous call is refused (401).
#
# Usage (site check only):
#   ./healthcheck.sh
#
# Full check (also verifies the data + AI boundaries):
#   SUPABASE_ANON_KEY=sb_publishable_xxx ./healthcheck.sh
#
# Override defaults as needed:
#   SITE_URL=https://finance.bluekarmasecrets.com \
#   SUPABASE_URL=https://bmawlazbqdmkzrbcfxty.supabase.co \
#   SUPABASE_ANON_KEY=sb_publishable_xxx \
#   ./healthcheck.sh
#
# The anon/publishable key is public by design (it ships in the browser), so it
# is safe to pass here. Never pass the secret key to this script.
#
# Exit code is 0 only if every attempted check passes — suitable for cron/CI.

set -uo pipefail

SITE_URL="${SITE_URL:-https://finance.bluekarmasecrets.com}"
SUPABASE_URL="${SUPABASE_URL:-https://bmawlazbqdmkzrbcfxty.supabase.co}"
ANON="${SUPABASE_ANON_KEY:-}"

pass=0; fail=0
ok()   { echo "  PASS  $1"; pass=$((pass+1)); }
bad()  { echo "  FAIL  $1"; fail=$((fail+1)); }
info() { echo "  ..    $1"; }

# HTTP status of a GET, following redirects.
status() { curl -s -o /dev/null -w "%{http_code}" -L --max-time 20 "$@"; }

echo "Finance dashboard health check — $(date)"
echo "Site:     $SITE_URL"
echo "Supabase: $SUPABASE_URL"
echo

# ── 1. Site is up and serving the app ───────────────────────────────────────
echo "[1] Website"
code="$(status "$SITE_URL")"
if [[ "$code" == "200" ]]; then ok "site returns 200"; else bad "site returned $code (expected 200)"; fi

body="$(curl -s -L --max-time 20 "$SITE_URL")"
if grep -qi "<div id=\"root\"" <<<"$body" || grep -qi "<title" <<<"$body"; then
  ok "site serves the SPA shell"
else
  bad "site HTML did not look like the app (no root div / title)"
fi

# ── 2 & 3 need the public anon key ──────────────────────────────────────────
if [[ -z "$ANON" ]]; then
  echo
  echo "[2,3] Skipped — set SUPABASE_ANON_KEY (the sb_publishable_ key) to also"
  echo "      verify the data and AI boundaries."
else
  # ── 2. RLS read-boundary ──────────────────────────────────────────────────
  echo
  echo "[2] Data access boundary (anon key)"

  hcode="$(status -H "apikey: $ANON" -H "Authorization: Bearer $ANON" \
            "$SUPABASE_URL/rest/v1/hotels?select=code&limit=1")"
  if [[ "$hcode" == "200" ]]; then ok "anon can read hotel names (expected)"; else bad "anon read of hotels returned $hcode (expected 200)"; fi

  mcode="$(status -H "apikey: $ANON" -H "Authorization: Bearer $ANON" \
            "$SUPABASE_URL/rest/v1/metrics?select=id&limit=1")"
  if [[ "$mcode" != "200" ]]; then
    ok "anon CANNOT read financial metrics (got $mcode — boundary holds)"
  else
    bad "anon READ of metrics returned 200 — RLS/grants let the public key read financials!"
  fi

  # ── 3. Ask AI auth-gate ───────────────────────────────────────────────────
  echo
  echo "[3] Ask AI auth-gate"
  acode="$(curl -s -o /dev/null -w "%{http_code}" --max-time 30 -X POST \
            -H "apikey: $ANON" -H "Authorization: Bearer $ANON" \
            -H "Content-Type: application/json" \
            --data '{"question":"healthcheck","property":"ALL"}' \
            "$SUPABASE_URL/functions/v1/ask")"
  if [[ "$acode" == "401" ]]; then
    ok "anonymous Ask AI call refused (401 — auth-gate live)"
  else
    bad "anonymous Ask AI call returned $acode (expected 401). Is the updated function deployed?"
  fi
fi

echo
echo "Summary: $pass passed, $fail failed."
[[ "$fail" -eq 0 ]] && { echo "All good."; exit 0; } || { echo "Something needs attention."; exit 1; }
