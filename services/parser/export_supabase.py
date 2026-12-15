"""Export everything stored in Supabase back out to CSV.

This is the "extraction" side of the pipeline: it pulls every hotel/month/metric
the dashboard has stored and writes human-readable CSVs you can open in Excel,
keep as a backup, pivot, or feed into a report generator.

It writes, into export_<timestamp>/:
  - all_metrics_long.csv   one row per (hotel, month, metric) with actual+budget
  - <CODE>_monthly.csv     per hotel: metrics down the side, months across the
                           top (actual values) — a P&L-style monthly grid
  - PORTFOLIO_monthly.csv  the three hotels combined (money summed, rates averaged)
  - summary.txt            what was exported (months covered, row counts)

Running it is also the quickest way to confirm the system has stored everything:
summary.txt lists every month found for every property.

Auth: same model as load_supabase.py — the Secret (service_role) key reads the
data. Pass it as SUPABASE_KEY in the environment; in this cloud session the
egress proxy injects it, so a placeholder apikey is fine. The key is never
written here or passed on the command line.

Usage:
  SUPABASE_KEY=sb_secret_xxx \
  python export_supabase.py --url https://<ref>.supabase.co [--out <dir>]
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
import urllib.request
import urllib.error
from datetime import datetime

# The 13 metrics the dashboard stores, in P&L reading order, with display labels
# and whether they are a rate (averaged across hotels) rather than money/count
# (summed). Keys match the `metrics.metric_key` values in the database.
CANON: list[tuple[str, str, bool]] = [
    # metric_key,              label,                      is_rate
    ("occupancy",              "Occupancy",                True),
    ("adr",                    "ADR (avg room rate)",      True),
    ("revpar",                 "RevPAR",                   True),
    ("rooms_sold",             "Rooms sold",               False),
    ("revenue_room",           "Room revenue",             False),
    ("revenue_fnb",            "F&B revenue",              False),
    ("revenue_spa",            "Spa revenue",              False),
    ("total_revenue",          "Total revenue",            False),
    ("total_cost_of_sales",    "Cost of sales",            False),
    ("total_payroll_dept",     "Payroll (departmental)",   False),
    ("gop",                    "Gross operating profit",   False),
    ("ebitda",                 "EBITDA",                   False),
    ("nett_owner_profit",      "Nett owner profit",        False),
]
LABEL = {k: lbl for k, lbl, _ in CANON}
IS_RATE = {k: rate for k, _, rate in CANON}
ORDER = [k for k, _, _ in CANON]


def req(url: str, path: str, key: str):
    full = f"{url.rstrip('/')}/rest/v1/{path}"
    r = urllib.request.Request(full, headers={"apikey": key, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(r, timeout=60) as resp:
            raw = resp.read().decode()
            return json.loads(raw) if raw else []
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"GET {path} -> {e.code}: {e.read().decode()[:300]}")


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True, help="https://<ref>.supabase.co")
    ap.add_argument("--out", default=None, help="output directory (default export_<timestamp>)")
    args = ap.parse_args(argv)

    key = os.environ.get("SUPABASE_KEY", "proxy-injected")
    out = args.out or f"export_{datetime.now():%Y%m%d_%H%M%S}"
    os.makedirs(out, exist_ok=True)

    hotels = req(args.url, "hotels?select=id,code,name&order=code", key)
    id2code = {h["id"]: h["code"] for h in hotels}
    id2name = {h["id"]: h["name"] for h in hotels}
    codes = [h["code"] for h in hotels]

    metrics = req(args.url, "metrics?select=hotel_id,period,metric_key,value", key)
    budgets = req(args.url, "budgets?select=hotel_id,period,metric_key,value", key)

    # store[code][period][metric_key] = value
    def build(rows):
        s: dict[str, dict[str, dict[str, float]]] = {}
        for r in rows:
            code = id2code.get(r["hotel_id"])
            if not code:
                continue
            per = r["period"][:7]  # YYYY-MM
            s.setdefault(code, {}).setdefault(per, {})[r["metric_key"]] = r["value"]
        return s

    actual = build(metrics)
    budget = build(budgets)

    months = sorted({p for s in actual.values() for p in s})

    # ── all_metrics_long.csv ────────────────────────────────────────────────
    long_path = os.path.join(out, "all_metrics_long.csv")
    with open(long_path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["hotel_code", "hotel_name", "month", "metric_key", "label", "actual", "budget"])
        for code in codes:
            name = next((id2name[i] for i, c in id2code.items() if c == code), code)
            for per in months:
                for k in ORDER:
                    a = actual.get(code, {}).get(per, {}).get(k)
                    b = budget.get(code, {}).get(per, {}).get(k)
                    if a is None and b is None:
                        continue
                    w.writerow([code, name, per, k, LABEL[k], a, b])

    # ── per-hotel monthly grids (actual) ────────────────────────────────────
    def write_grid(path: str, get):
        with open(path, "w", newline="") as f:
            w = csv.writer(f)
            w.writerow(["Metric"] + months)
            for k in ORDER:
                w.writerow([LABEL[k]] + [get(per, k) for per in months])

    for code in codes:
        write_grid(
            os.path.join(out, f"{code}_monthly.csv"),
            lambda per, k, code=code: actual.get(code, {}).get(per, {}).get(k, ""),
        )

    # ── portfolio grid (money summed, rates averaged across hotels) ─────────
    def portfolio(per, k):
        vals = [actual.get(c, {}).get(per, {}).get(k) for c in codes]
        vals = [v for v in vals if isinstance(v, (int, float))]
        if not vals:
            return ""
        return round(sum(vals) / len(vals), 4) if IS_RATE[k] else sum(vals)

    write_grid(os.path.join(out, "PORTFOLIO_monthly.csv"), portfolio)

    # ── summary.txt (doubles as a "is everything stored?" check) ────────────
    sum_path = os.path.join(out, "summary.txt")
    with open(sum_path, "w") as f:
        f.write(f"Export generated {datetime.now():%Y-%m-%d %H:%M:%S}\n")
        f.write(f"Source: {args.url}\n\n")
        f.write(f"Properties: {', '.join(codes)}\n")
        f.write(f"Months covered: {len(months)}  ({months[0]} .. {months[-1]})\n\n" if months else "No data.\n")
        for code in codes:
            ms = sorted(actual.get(code, {}))
            f.write(f"{code}: {len(ms)} months\n")
            # flag any month missing one of the 13 canonical metrics
            for per in ms:
                have = set(actual[code][per])
                missing = [k for k in ORDER if k not in have]
                if missing:
                    f.write(f"    {per}: missing {', '.join(missing)}\n")

    print(f"Exported {len(months)} months for {len(codes)} properties to {out}/")
    print(f"  - all_metrics_long.csv ({sum(1 for _ in open(long_path)) - 1} rows)")
    for code in codes:
        print(f"  - {code}_monthly.csv")
    print("  - PORTFOLIO_monthly.csv")
    print(f"  - summary.txt")
    print("Open summary.txt to confirm every month is present.")


if __name__ == "__main__":
    sys.exit(main())
