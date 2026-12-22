"""Load full-fidelity Balance Sheet data into Supabase.

For each Balance Sheet workbook: detect the hotel and reporting month, extract
the statement (BS-Rp/BS-US$), the 23 schedules and the Macro COA accounts with
extract_bs.py, and load all three. Idempotent per (hotel, period): the existing
rows for that month are deleted, then re-inserted.

Files that are not Balance Sheets (e.g. P&L workbooks) extract nothing and are
skipped, so it is safe to point this at a mixed folder.

Run 0006_balance_sheet.sql first (creates the tables).

Auth: the Secret (service_role) key writes. Pass it as SUPABASE_KEY; in this
cloud session the egress proxy injects it, so a placeholder apikey is fine.

Usage:
  SUPABASE_KEY=sb_secret_xxx \
  python load_balance_sheet.py --url https://<ref>.supabase.co <file-or-folder> [...] [--dry-run]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request

# Allow local imports even under python -I (isolated mode drops the script dir).
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from extract_bs import extract_balance_sheet
from extract_full import detect_period
from load_line_items import detect_code, gather, _ext_rank

TABLES = ("bs_lines", "bs_schedule_items", "bs_accounts")


class Supa:
    def __init__(self, url: str, dry: bool = False):
        self.url = url.rstrip("/")
        self.dry = dry
        self.key = os.environ.get("SUPABASE_KEY", "proxy-injected")

    def _req(self, method: str, path: str, body=None, prefer=None):
        url = f"{self.url}/rest/v1/{path}"
        headers = {"apikey": self.key, "Content-Type": "application/json"}
        if prefer:
            headers["Prefer"] = prefer
        if self.dry and method in ("POST", "DELETE", "PATCH"):
            return {"_dry": True}
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                raw = r.read().decode()
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"{method} {path} -> {e.code}: {e.read().decode()[:300]}")

    def hotels(self) -> dict[str, str]:
        return {r["code"]: r["id"] for r in self._req("GET", "hotels?select=id,code")}

    def delete_month(self, hotel_id: str, period: str):
        for t in TABLES:
            self._req("DELETE", f"{t}?hotel_id=eq.{hotel_id}&period=eq.{period}")

    def insert(self, table: str, rows: list[dict]):
        for i in range(0, len(rows), 500):
            self._req("POST", table, rows[i:i + 500], prefer="return=minimal")


def _rows(data, hotel_id: str, period: str) -> dict[str, list[dict]]:
    base = {"hotel_id": hotel_id, "period": period}
    lines = [
        {**base, "currency": l["currency"], "side": l["side"], "section": l["section"] or None,
         "line_item": l["line_item"], "sch_ref": l["sch_ref"], "row_index": l["row_index"],
         "this_month": l["this_month"], "last_month": l["last_month"], "is_total": l["is_total"]}
        for l in data.statement
    ]
    scheds = [
        {**base, "schedule": s["schedule"], "schedule_title": s["schedule_title"] or None,
         "section": s["section"] or None, "line_item": s["line_item"], "row_index": s["row_index"],
         "current_month": s["current_month"], "last_month": s["last_month"], "is_total": s["is_total"]}
        for s in data.schedules
    ]
    accts = [
        {**base, "coa_group": a["coa_group"] or None, "coa_code": a["coa_code"],
         "description": a["description"] or None, "row_index": a["row_index"],
         "current_month": a["current_month"], "last_month": a["last_month"], "last_year": a["last_year"]}
        for a in data.accounts
    ]
    return {"bs_lines": lines, "bs_schedule_items": scheds, "bs_accounts": accts}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("paths", nargs="+", help="Balance Sheet workbook(s) or folder(s)")
    ap.add_argument("--url", required=True)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)

    supa = Supa(args.url, dry=args.dry_run)
    id_by_code = {} if args.dry_run else supa.hotels()

    # Pass 1 — read every workbook; keep those that look like Balance Sheets.
    candidates: list[dict] = []
    errors = 0
    for path in gather(args.paths):
        name = os.path.basename(path)
        code = detect_code(name)
        if not code:
            print(f"SKIP {name}: could not detect hotel code")
            continue
        try:
            period = detect_period(path)
            if not period:
                print(f"SKIP {name}: could not detect accounting period")
                continue
            data = extract_balance_sheet(path)
        except Exception as e:
            errors += 1
            print(f"ERR  {name}: {type(e).__name__}: {str(e)[:160]}")
            continue
        n = len(data.statement) + len(data.accounts)
        if n == 0:
            print(f"SKIP {name}: not a Balance Sheet (no statement/accounts)")
            continue
        candidates.append({"code": code, "period": period, "name": name, "data": data,
                           "score": (n, _ext_rank(name))})

    # Pass 2 — one winner per (hotel, month).
    best: dict[tuple[str, str], dict] = {}
    for c in candidates:
        key = (c["code"], c["period"])
        if key not in best or c["score"] > best[key]["score"]:
            if key in best:
                print(f"DUP  {c['code']} {c['period']}: keeping richer file, dropping {best[key]['name']}")
            best[key] = c
        else:
            print(f"DUP  {c['code']} {c['period']}: dropping {c['name']} (kept {best[key]['name']})")

    # Pass 3 — load the winners.
    totals = {"bs_lines": 0, "bs_schedule_items": 0, "bs_accounts": 0}
    for key in sorted(best):
        c = best[key]
        code, period = key
        hotel_id = id_by_code.get(code, f"<{code}>")
        rows = _rows(c["data"], hotel_id, period)
        counts = {t: len(rows[t]) for t in TABLES}
        if args.dry_run:
            print(f"DRY  {code} {period}: would load {counts} from {c['name']}")
        else:
            supa.delete_month(hotel_id, period)
            for t in TABLES:
                supa.insert(t, rows[t])
            print(f"OK   {code} {period}: loaded {counts} from {c['name']}")
        for t in TABLES:
            totals[t] += counts[t]

    tail = f" ({errors} file(s) errored)" if errors else ""
    verb = "Would load" if args.dry_run else "Loaded"
    print(f"\n{len(best)} hotel-months. {verb} "
          f"{totals['bs_lines']} statement lines, {totals['bs_schedule_items']} schedule lines, "
          f"{totals['bs_accounts']} accounts.{tail}")


if __name__ == "__main__":
    sys.exit(main())
