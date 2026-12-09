"""CLI: parse a workbook pair and emit metrics JSON + a draft catalog.

Usage:
  python -I -m cli PNL.xlsx [BALANCE_SHEET.xlsx] [--out out.json] [--catalog cat.json]
"""
from __future__ import annotations

import argparse
import json
import os
import sys

import openpyxl

from bkfin_parser.detect import detect_hotel, detect_period
from bkfin_parser.extract import (
    extract_consolidation, extract_balance_sheet, extract_cashflow,
    metric_to_dict, CONSOLIDATION_SHEET,
)
from bkfin_parser.catalog import build_draft_catalog


def gather_detect_texts(path: str) -> list[str]:
    texts: list[str] = []
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    try:
        for sheet, cells in [(CONSOLIDATION_SHEET, ["B2", "B3"]),
                             ("3 month Forecast", ["B3"]),
                             ("Cash Flow ", ["A1", "A2"])]:
            if sheet in wb.sheetnames:
                ws = wb[sheet]
                # read_only: pull the first ~5 rows into a grid for cell access
                grid = [[c.value for c in row] for row in ws.iter_rows(max_row=5)]
                from openpyxl.utils.cell import coordinate_to_tuple
                for addr in cells:
                    r, c = coordinate_to_tuple(addr)
                    if r <= len(grid) and c <= len(grid[r - 1]):
                        v = grid[r - 1][c - 1]
                        if v:
                            texts.append(str(v))
    finally:
        wb.close()
    return texts


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("pnl")
    ap.add_argument("bs", nargs="?")
    ap.add_argument("--out")
    ap.add_argument("--catalog")
    args = ap.parse_args(argv)

    fname = os.path.basename(args.pnl)
    texts = gather_detect_texts(args.pnl)
    hotel = detect_hotel(texts, fname)
    period = detect_period(texts, fname)

    consolidation = extract_consolidation(args.pnl)
    cashflow = extract_cashflow(args.pnl)
    bs = extract_balance_sheet(args.bs) if args.bs else []

    all_metrics = consolidation + bs + cashflow
    print(f"Hotel detected : {hotel}")
    print(f"Period detected: {period}")
    print(f"Consolidation metrics: {len(consolidation)}")
    print(f"Balance-sheet metrics: {len(bs)}")
    print(f"Cash-flow metrics    : {len(cashflow)}")
    print(f"TOTAL metrics        : {len(all_metrics)}")

    print("\n— sample consolidation metrics —")
    for m in consolidation[:8] + [x for x in consolidation if x.label.upper().startswith(("TOTAL REVENUE", "GROSS OPERATING", "TOTAL EBITDA", "NETT OWNER"))]:
        a = m.values.get("actual")
        b = m.values.get("budget")
        print(f"  {m.metric_key:52} actual={a!s:>16} budget={b!s:>16} [{m.section}]")

    if args.out:
        payload = {
            "hotel": hotel, "period": str(period) if period else None,
            "source_file": fname,
            "metrics": [metric_to_dict(m) for m in all_metrics],
        }
        with open(args.out, "w") as f:
            json.dump(payload, f, indent=2, ensure_ascii=False)
        print(f"\nwrote metrics → {args.out}")

    if args.catalog:
        cat = build_draft_catalog(consolidation)
        with open(args.catalog, "w") as f:
            json.dump(cat, f, indent=2, ensure_ascii=False)
        print(f"wrote draft catalog ({len(cat)} entries) → {args.catalog}")


if __name__ == "__main__":
    sys.exit(main())
