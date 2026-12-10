"""Batch-ingest a tree of monthly P&L / Balance-Sheet workbooks.

Walks one or more month directories, pairs each hotel's P&L with its Balance
Sheet, runs the same detect+extract+quality pipeline the API uses, and writes:

  - metrics.jsonl    one JSON object per (hotel, period) with all metric values
  - headline.csv     the management headline grid (occupancy/ADR/revenue/EBITDA/NOP)
  - manifest.json    what mapped to what, with quality scores and warnings

Usage:
  python batch_ingest.py <root_dir> [<root_dir> ...] --out <dir>

Input workbooks are untrusted data: this script only passes their paths to
openpyxl / xlrd (which never execute file content) and never imports from their
directories.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
from datetime import date

from bkfin_parser.detect import detect_hotel, detect_period
from bkfin_parser.extract import (
    extract_consolidation, extract_balance_sheet, extract_cashflow,
    metric_to_dict,
)
from bkfin_parser.quality import score
from bkfin_parser.workbook import sheet_names, resolve_sheet

try:
    from cli import gather_detect_texts
except ImportError:  # running from another cwd
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from cli import gather_detect_texts

_EXTS = (".xls", ".xlsx")
HOTEL_NAMES = {"BKS": "Seminyak", "BKU": "Ubud", "BKV": "Village"}

# headline lines for the management summary.
# (needle, column, exact?) — exact matches the whole metric_key; otherwise the
# key must END WITH needle (robust to the varying section prefix, e.g. EBITDA
# and owner profit slug under whatever section header preceded them).
HEADLINE = [
    ("statistic_occupancy", "occupancy", True),   # exact: not *_with_comp
    ("statistic_average_room_rate", "adr", True),  # exact: not *_gross_room_rate
    ("revpar", "revpar", False),
    ("total_revenue", "total_revenue", False),
    ("total_ebitda", "ebitda", False),
    ("nett_owner_share_profit", "nett_owner_profit", False),
]


def is_balance_sheet(name: str) -> bool:
    return "balance" in name.lower()


def is_pnl(name: str) -> bool:
    n = name.lower()
    return any(k in n for k in ("pnl", "profit", "p&l", "p & l", "p and l")) and not is_balance_sheet(n)


def walk_workbooks(root: str):
    for dirpath, _dirs, files in os.walk(root):
        if "__MACOSX" in dirpath:
            continue
        for f in files:
            if f.startswith("._") or not f.lower().endswith(_EXTS):
                continue
            yield os.path.join(dirpath, f)


def hotel_of(path: str) -> str | None:
    """Detect hotel from filename, then folder name as a fallback hint."""
    code = detect_hotel([], os.path.basename(path))
    if code:
        return code
    # folder hint (e.g. ".../BK VILLAGE/..", ".../BKU/..")
    parent = os.path.basename(os.path.dirname(path)).upper()
    for hint, c in (("VILLAGE", "BKV"), ("UMALAS", "BKV"), ("BKDV", "BKV"), ("BKV", "BKV"),
                    ("BKDU", "BKU"), ("UBUD", "BKU"), ("BKU", "BKU"),
                    ("BKDS", "BKS"), ("SEMINYAK", "BKS"), ("BKS", "BKS")):
        if hint in parent:
            return c
    return None


def find_cashflow_sheet(path: str) -> str | None:
    s = resolve_sheet(path, "Cash Flow ")
    return s


def ingest_pair(pnl: str, bs: str | None) -> dict:
    fname = os.path.basename(pnl)
    texts = gather_detect_texts(pnl)
    hotel = hotel_of(pnl) or detect_hotel(texts, fname)
    period = detect_period(texts, fname)

    consolidation = extract_consolidation(pnl)
    cashflow = extract_cashflow(pnl) if find_cashflow_sheet(pnl) else []
    bs_metrics = []
    if bs:
        try:
            bs_metrics = extract_balance_sheet(bs)
        except Exception as e:  # noqa: BLE001
            bs_metrics = []
            bs_err = str(e)
    q = score(consolidation)

    return {
        "hotel": hotel,
        "hotel_name": HOTEL_NAMES.get(hotel, hotel),
        "period": period.isoformat() if isinstance(period, date) else None,
        "pnl_file": fname,
        "bs_file": os.path.basename(bs) if bs else None,
        "quality": q,
        "metrics": [metric_to_dict(m) for m in (consolidation + bs_metrics + cashflow)],
        "_counts": {
            "consolidation": len(consolidation),
            "balance_sheet": len(bs_metrics),
            "cash_flow": len(cashflow),
        },
    }


def _find_values(metrics: list[dict], needle: str, exact: bool) -> dict:
    for m in metrics:
        k = m["metric_key"]
        if (k == needle) if exact else k.endswith(needle):
            return m["values"]
    return {}


def headline_row(rec: dict) -> dict:
    row = {"hotel": rec["hotel"], "hotel_name": rec["hotel_name"], "period": rec["period"]}
    for needle, col, exact in HEADLINE:
        v = _find_values(rec["metrics"], needle, exact)
        row[f"{col}_actual"] = v.get("actual")
        row[f"{col}_budget"] = v.get("budget")
        row[f"{col}_last_year"] = v.get("last_year")
    row["quality"] = rec["quality"]["quality"]
    row["confidence"] = rec["quality"]["confidence"]
    return row


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("roots", nargs="+")
    ap.add_argument("--out", default="ingest_out")
    args = ap.parse_args(argv)
    os.makedirs(args.out, exist_ok=True)

    # group files by (month dir) → list of workbooks, classify, pair by hotel
    records: list[dict] = []
    manifest: list[dict] = []
    for root in args.roots:
        for dirpath, _dirs, _files in os.walk(root):
            if "__MACOSX" in dirpath:
                continue
            wbs = [os.path.join(dirpath, f) for f in _files
                   if not f.startswith("._") and f.lower().endswith(_EXTS)]
            pnls = [w for w in wbs if is_pnl(os.path.basename(w))]
            bss = [w for w in wbs if is_balance_sheet(os.path.basename(w))]
            if not pnls:
                continue
            bs_by_hotel: dict[str, str] = {}
            for b in bss:
                h = hotel_of(b)
                if h:
                    bs_by_hotel[h] = b
            for p in pnls:
                h = hotel_of(p)
                try:
                    rec = ingest_pair(p, bs_by_hotel.get(h))
                    records.append(rec)
                    manifest.append({
                        "hotel": rec["hotel"], "period": rec["period"],
                        "pnl_file": rec["pnl_file"], "bs_file": rec["bs_file"],
                        "counts": rec["_counts"], "quality": rec["quality"]["quality"],
                        "confidence": rec["quality"]["confidence"],
                        "warnings": rec["quality"]["warnings"],
                    })
                except Exception as e:  # noqa: BLE001
                    manifest.append({"pnl_file": os.path.basename(p), "error": str(e)})

    # sort by period then hotel
    order = {"BKS": 0, "BKU": 1, "BKV": 2}
    records.sort(key=lambda r: (r["period"] or "", order.get(r["hotel"], 9)))

    # write metrics.jsonl (strip private _counts)
    with open(os.path.join(args.out, "metrics.jsonl"), "w") as f:
        for r in records:
            r2 = {k: v for k, v in r.items() if not k.startswith("_")}
            f.write(json.dumps(r2, ensure_ascii=False) + "\n")

    # write headline.csv
    rows = [headline_row(r) for r in records]
    if rows:
        cols = list(rows[0].keys())
        with open(os.path.join(args.out, "headline.csv"), "w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=cols)
            w.writeheader()
            w.writerows(rows)

    with open(os.path.join(args.out, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)

    # console summary
    ok = [m for m in manifest if "error" not in m]
    errs = [m for m in manifest if "error" in m]
    periods = sorted({m["period"] for m in ok if m.get("period")})
    print(f"ingested {len(ok)} workbook-pairs across {len(periods)} periods "
          f"({periods[0]} → {periods[-1]})" if periods else "no periods")
    print(f"errors: {len(errs)}")
    for e in errs:
        print("  ERR", e.get("pnl_file"), e.get("error"))
    low = [m for m in ok if m["confidence"] != "HIGH"]
    print(f"quality: {sum(1 for m in ok if m['confidence']=='HIGH')} HIGH, "
          f"{sum(1 for m in ok if m['confidence']=='REVIEW')} REVIEW, "
          f"{sum(1 for m in ok if m['confidence']=='LOW')} LOW")
    for m in low:
        print(f"  {m['confidence']:6} {m['hotel']} {m['period']} q={m['quality']} {m['warnings']}")
    print(f"\nwrote → {args.out}/metrics.jsonl, headline.csv, manifest.json")


if __name__ == "__main__":
    sys.exit(main())
