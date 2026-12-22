"""
Balance-sheet capture — full fidelity, layout-aware.

A monthly Balance Sheet workbook is built from one input hub and two derived
layers:

  Macro (COA trial balance)  ->  Sched A.1..A.23 (grouped detail)  ->  BS-Rp / BS-US$ (the statement)

Everything but Macro is formulas. We store the *computed values* of all three
layers so the statement, its schedules and the underlying accounts can be shown
and re-exported without the source file.

This module reads a workbook (xlsx/xlsm/xls) and returns, for one hotel-month:
  - statement[]  : BS-Rp and BS-US$ lines (currency, side asset/liability,
                   section, line_item, sch_ref, this_month, last_month)
  - schedules[]  : every Sched A.x line (schedule id+title, section, line_item,
                   current_month, last_month)
  - accounts[]   : every Macro COA account (group, code, description,
                   current_month, last_month, last_year)

Layouts are detected from header text (not fixed cells), so per-property
differences are tolerated the same way the P&L capture tolerates them.

Usage:
    python extract_bs.py "<Balance Sheet file>.xlsx" [out_prefix]
"""
from __future__ import annotations

import os
import sys
from dataclasses import dataclass, field
from typing import Optional

# Allow `import extract_full` even under python -I (isolated mode drops the
# script's own directory). This adds the parser package dir, not any upload dir.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# Reuse the P&L capture's format-agnostic reader and period detector.
from extract_full import read_workbook, detect_period  # noqa: E402


def _num(v) -> Optional[float]:
    """Return a float for a numeric cell, else None (ignores text, #REF!, blanks)."""
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    return None


def _txt(v) -> str:
    return str(v).strip() if v not in (None, "") else ""


def _find_header(rows, needle: str, limit: int = 20):
    """Index of the first row (0-based) within `limit` whose cells contain `needle`."""
    up = needle.upper()
    for i, row in enumerate(rows[:limit]):
        for cell in row:
            if isinstance(cell, str) and up in cell.upper():
                return i
    return None


def _cols_with(row, needle: str) -> list[int]:
    up = needle.upper()
    return [j for j, cell in enumerate(row) if isinstance(cell, str) and up in cell.upper()]


def _col_with(row, needle: str) -> Optional[int]:
    cs = _cols_with(row, needle)
    return cs[0] if cs else None


@dataclass
class BsData:
    statement: list[dict] = field(default_factory=list)
    schedules: list[dict] = field(default_factory=list)
    accounts: list[dict] = field(default_factory=list)


# ---- BS-Rp / BS-US$ : the two-sided statement -----------------------------

def _extract_statement(title: str, rows: list[list]) -> list[dict]:
    currency = "USD" if "US" in title.upper() else "IDR"
    hr = _find_header(rows, "THIS MONTH")
    if hr is None:
        return []
    header = rows[hr]
    this_cols = _cols_with(header, "THIS MONTH")  # one per side (asset, liability)
    if not this_cols:
        return []
    this_cols.sort()
    # For each "THIS MONTH" column c: desc=c-2, sch=c-1, this=c, last=c+1.
    sides = []
    for idx, c in enumerate(this_cols):
        sides.append({
            "side": "asset" if idx == 0 else "liability",
            "desc": c - 2, "sch": c - 1, "this": c, "last": c + 1,
        })

    out: list[dict] = []
    section = {s["side"]: "" for s in sides}
    for r in range(hr + 1, len(rows)):
        row = rows[r]
        for s in sides:
            desc = _txt(row[s["desc"]]) if s["desc"] < len(row) else ""
            if not desc:
                continue
            this_v = _num(row[s["this"]]) if s["this"] < len(row) else None
            last_v = _num(row[s["last"]]) if s["last"] < len(row) else None
            sch = _txt(row[s["sch"]]) if s["sch"] < len(row) else ""
            if this_v is None and last_v is None:
                # Text-only row = section header (e.g. "1. CURRENT ASSETS").
                if desc.upper() not in ("ASSETS", "LIABILITIES & CAPITALS", "LIABILITIES & CAPITAL"):
                    section[s["side"]] = desc
                continue
            out.append({
                "currency": currency,
                "side": s["side"],
                "section": section[s["side"]],
                "line_item": desc,
                "sch_ref": sch or None,
                "row_index": r + 1,
                "this_month": this_v,
                "last_month": last_v,
                "is_total": desc.upper().startswith(("TOTAL", "BOOK VALUE")),
            })
    return out


# ---- Sched A.1 .. A.23 -----------------------------------------------------

def _sched_id(title: str, sheet_name: str) -> str:
    # Prefer the "Schedule A.x" marker; fall back to the sheet name tail.
    return sheet_name.replace("Sched", "").strip() or sheet_name


def _extract_schedule(sheet_name: str, rows: list[list]) -> list[dict]:
    hr = _find_header(rows, "CURRENT MONTH")
    if hr is None:
        return []
    header = rows[hr]
    cur = _col_with(header, "CURRENT MONTH")
    last = _col_with(header, "LAST MONTH")
    desc_c = _col_with(header, "DESCRIPTION")
    if cur is None or desc_c is None:
        return []
    if last is None:
        last = cur + 1
    title = ""
    for row in rows[:hr]:
        t = _txt(row[desc_c]) if desc_c < len(row) else ""
        if t and "ACCOUNTING PERIOD" not in t.upper() and "CREATED" not in t.upper():
            title = t
            break
    sched = sheet_name.replace("Sched", "").strip()
    out: list[dict] = []
    section = ""
    for r in range(hr + 1, len(rows)):
        row = rows[r]
        desc = _txt(row[desc_c]) if desc_c < len(row) else ""
        if not desc:
            continue
        cur_v = _num(row[cur]) if cur < len(row) else None
        last_v = _num(row[last]) if last < len(row) else None
        if cur_v is None and last_v is None:
            section = desc  # section header within the schedule
            continue
        out.append({
            "schedule": sched,
            "schedule_title": title,
            "section": section,
            "line_item": desc,
            "row_index": r + 1,
            "current_month": cur_v,
            "last_month": last_v,
            "is_total": desc.upper().startswith("TOTAL"),
        })
    return out


# ---- Macro : the COA trial-balance input ----------------------------------

def _extract_macro(rows: list[list]) -> list[dict]:
    hr = _find_header(rows, "CURRENT MONTH")
    if hr is None:
        return []
    header = rows[hr]
    coa_c = _col_with(header, "COA")
    desc_c = _col_with(header, "DESCRIPTION")
    cur = _col_with(header, "CURRENT MONTH")
    last = _col_with(header, "LAST MONTH")
    ly = _col_with(header, "LAST YEAR")
    if coa_c is None or desc_c is None or cur is None:
        return []
    if last is None:
        last = cur + 1
    out: list[dict] = []
    group = ""
    for r in range(hr + 1, len(rows)):
        row = rows[r]
        code = _txt(row[coa_c]) if coa_c < len(row) else ""
        desc = _txt(row[desc_c]) if desc_c < len(row) else ""
        # Group header rows look like "0110 - CASH & BANK" in the COA column.
        if code and " - " in code and code[:4].strip().isdigit() and not desc:
            group = code
            continue
        if not code and not desc:
            continue
        out.append({
            "coa_group": group,
            "coa_code": code or None,
            "description": desc,
            "row_index": r + 1,
            "current_month": _num(row[cur]) if cur < len(row) else None,
            "last_month": _num(row[last]) if last < len(row) else None,
            "last_year": _num(row[ly]) if ly is not None and ly < len(row) else None,
        })
    return out


def extract_balance_sheet(path: str) -> BsData:
    data = BsData()
    for title, rows in read_workbook(path):
        up = title.upper()
        if up.startswith("BS-") or up.startswith("BS "):
            data.statement.extend(_extract_statement(title, rows))
        elif up.startswith("SCHED"):
            data.schedules.extend(_extract_schedule(title, rows))
        elif up == "MACRO":
            data.accounts.extend(_extract_macro(rows))
    return data


def _main() -> None:
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    path = sys.argv[1]
    data = extract_balance_sheet(path)
    period = detect_period(path)
    print(f"period: {period}")
    print(f"statement lines: {len(data.statement)}  "
          f"schedule lines: {len(data.schedules)}  "
          f"macro accounts: {len(data.accounts)}")
    # Balance check (IDR).
    def side_total(side):
        return sum(
            l["this_month"] or 0 for l in data.statement
            if l["currency"] == "IDR" and l["side"] == side
            and l["line_item"].upper().startswith("TOTAL ASSETS" if side == "asset" else "TOTAL LIABILITIES")
        )
    ta = side_total("asset")
    tl = side_total("liability")
    print(f"TOTAL ASSETS (IDR): {ta:,.2f}")
    print(f"TOTAL LIAB & CAP (IDR): {tl:,.2f}")
    print(f"balanced: {abs(ta - tl) < 1.0}")


if __name__ == "__main__":
    _main()
