"""Load batch-ingested metrics into Supabase (uploads + metrics + budgets).

Reads a metrics.jsonl produced by batch_ingest.py and writes, per (hotel, period):
  - one `uploads` row (quality, confidence, status=final)
  - `metrics` rows  — ACTUAL values for the canonical headline metrics
  - `budgets` rows  — BUDGET values for the same metrics

Last-year is NOT stored: the dashboard derives YoY by joining each metric to the
prior year's own actual, so the spreadsheets' (sometimes stale) "Last Year"
column is never trusted.

Auth: Supabase accepts the key in the `apikey` header alone. In this cloud
session the Secret key is injected by the egress proxy, so we send a placeholder
`apikey` that the proxy replaces. Run with --url and the proxy configured; the
Secret key is never written in this file or passed on the command line.

Idempotent: deleting the (hotel, period) upload cascades its metrics, then rows
are re-created, so re-running loads a clean set.

Usage:
  python load_supabase.py metrics.jsonl --url https://<ref>.supabase.co [--dry-run]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.request
import urllib.error

# canonical catalog key ← (needle, exact?) matched against extracted metric_key
CANONICAL = [
    # headline
    ("occupancy",          "statistic_occupancy",            True),
    ("adr",                "statistic_average_room_rate",    True),
    ("revpar",             "statistic_revpar",               True),
    ("total_revenue",      "total_revenue",                  False),
    ("gop",                "gross_operating_income",         False),
    ("ebitda",             "total_ebitda",                   False),
    ("nett_owner_profit",  "nett_owner_share_profit",        False),
    # breakdown (for property detail, report, revenue mix, cost ratios)
    ("rooms_sold",         "statistic_paying_room",          True),
    ("revenue_room",       "revenue_room",                   True),
    ("revenue_fnb",        "revenue_food_and_beverage",      True),
    ("revenue_spa",        "revenue_spa_and_wellness",       True),
    ("total_cost_of_sales", "total_cost_of_sales",           False),
    ("total_payroll_dept", "total_payroll_and_related_expenses", False),
]


def _match(metrics: list[dict], needle: str, exact: bool) -> dict | None:
    for m in metrics:
        k = m["metric_key"]
        if (k == needle) if exact else k.endswith(needle):
            return m
    return None


class Supa:
    def __init__(self, url: str, dry: bool = False):
        self.url = url.rstrip("/")
        self.dry = dry
        # placeholder; the egress proxy replaces apikey for the Supabase host
        self.key = os.environ.get("SUPABASE_KEY", "proxy-injected")

    def _req(self, method: str, path: str, body=None, prefer=None):
        url = f"{self.url}/rest/v1/{path}"
        headers = {"apikey": self.key, "Content-Type": "application/json"}
        if prefer:
            headers["Prefer"] = prefer
        data = json.dumps(body).encode() if body is not None else None
        if self.dry and method in ("POST", "DELETE", "PATCH"):
            return {"_dry": True, "method": method, "path": path,
                    "n": len(body) if isinstance(body, list) else 1}
        req = urllib.request.Request(url, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read().decode()
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"{method} {path} -> {e.code}: {e.read().decode()[:300]}")

    def hotels(self) -> dict[str, str]:
        rows = self._req("GET", "hotels?select=id,code")
        return {r["code"]: r["id"] for r in rows}

    def delete_upload(self, hotel_id: str, period: str):
        return self._req("DELETE", f"uploads?hotel_id=eq.{hotel_id}&period=eq.{period}")

    def insert_upload(self, row: dict) -> str | None:
        res = self._req("POST", "uploads", [row], prefer="return=representation")
        if self.dry:
            return "dry-upload-id"
        return res[0]["id"]

    def insert_metrics(self, rows: list[dict]):
        if rows:
            self._req("POST", "metrics", rows, prefer="return=minimal")

    def upsert_budgets(self, rows: list[dict]):
        if rows:
            # name the unique constraint's columns so PostgREST merges instead
            # of erroring on the existing (hotel_id, period, metric_key, source)
            self._req("POST",
                      "budgets?on_conflict=hotel_id,period,metric_key,source",
                      rows, prefer="return=minimal,resolution=merge-duplicates")


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("jsonl")
    ap.add_argument("--url", required=True)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)

    recs = [json.loads(l) for l in open(args.jsonl)]
    supa = Supa(args.url, dry=args.dry_run)
    hotels = supa.hotels()
    print(f"hotels: {hotels}")

    n_up = n_m = n_b = 0
    for r in recs:
        code, period = r["hotel"], r["period"]
        hid = hotels.get(code)
        if not hid or not period:
            print(f"  SKIP {code} {period} (no hotel_id/period)")
            continue
        q = r["quality"]
        supa.delete_upload(hid, period)
        upload_id = supa.insert_upload({
            "hotel_id": hid, "period": period, "version": 1,
            "source_filename": r["pnl_file"], "status": "final",
            "quality_score": q["quality"], "confidence": q["confidence"],
            "metric_count": len(r["metrics"]),
        })
        mrows, brows = [], []
        for canon, needle, exact in CANONICAL:
            m = _match(r["metrics"], needle, exact)
            if not m:
                continue
            vals = m["values"]
            if vals.get("actual") is not None:
                mrows.append({
                    "upload_id": upload_id, "hotel_id": hid, "period": period,
                    "metric_key": canon, "value": vals["actual"],
                    "source_sheet": m.get("source_sheet"), "source_cell": m.get("source_cell"),
                })
            if vals.get("budget") is not None:
                brows.append({
                    "hotel_id": hid, "period": period, "metric_key": canon,
                    "value": vals["budget"], "source": f"BP{period[:4]}",
                })
        supa.insert_metrics(mrows)
        supa.upsert_budgets(brows)
        n_up += 1
        n_m += len(mrows)
        n_b += len(brows)
        print(f"  {code} {period}: upload + {len(mrows)} metrics + {len(brows)} budgets"
              f"{' [dry]' if args.dry_run else ''}")

    print(f"\n{'DRY RUN — ' if args.dry_run else ''}loaded {n_up} uploads, "
          f"{n_m} metric rows, {n_b} budget rows")


if __name__ == "__main__":
    sys.exit(main())
