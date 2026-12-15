"""Full-fidelity P&L extraction — every labeled line item from every sheet.

Where the original pipeline keeps 13 headline metrics, this captures the complete
monthly P&L: every line of every department sheet (ROOMS, F&B, GALLERY, SPA,
Wellness, OOD, A&G, S&M, POMEC, NON OP) and the consolidation, with all value
columns (actual, budget, variance, last month, last year, YTD actual, YTD budget).

How it works — no hard-coded row numbers, so it survives per-property layout
differences (e.g. BKU splits SPA and Wellness into separate lines):
  1. Find each sheet's header row (ACTUAL / BUDGET / VARIANCE / LAST MONTH /
     LAST YEAR / DESCRIPTION / YTD ACTUAL / YTD BUDGET) and map columns by their
     header text. The first occurrence of a field wins, so the monthly VARIANCE
     is not overwritten by the YTD VARIANCE further right.
  2. Walk the rows below. A row with a label but no numbers is a section header
     (it tags the lines beneath it). A row with a label and numbers is a line
     item; capture its label, section and every value column.
  3. Re-detect the header inside a sheet (the consolidation has several blocks).

Validated against BKU October 2026: F&B total 544,977,240, SPA total
132,876,935, consolidation total revenue 1,795,763,987 — all exact.

Input workbooks are untrusted data: this module only hands their path to openpyxl
(which never executes file content) and never imports from their directory.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

import openpyxl

FIELD_HEADERS = {
    "ACTUAL": "actual",
    "BUDGET": "budget",
    "VARIANCE": "variance",
    "LAST MONTH": "last_month",
    "LAST YEAR": "last_year",
    "YTD ACTUAL": "ytd_actual",
    "YTD BUDGET": "ytd_budget",
}
VALUE_FIELDS = ["actual", "budget", "variance", "last_month", "last_year", "ytd_actual", "ytd_budget"]

# Sheets that are not a value P&L grid (macros / helper). Everything else is walked.
SKIP_SHEETS = {"MACRO", "Macro"}

_MONTHS = {
    "JANUARY": 1, "FEBRUARY": 2, "MARCH": 3, "APRIL": 4, "MAY": 5, "JUNE": 6,
    "JULY": 7, "AUGUST": 8, "SEPTEMBER": 9, "OCTOBER": 10, "NOVEMBER": 11, "DECEMBER": 12,
}


@dataclass
class LineItem:
    sheet: str
    section: str
    line_item: str
    row_index: int
    values: dict[str, float] = field(default_factory=dict)


def _num(v):
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        s = v.replace(",", "").strip()
        if re.fullmatch(r"-?\d+(\.\d+)?", s):
            return float(s)
    return None


def _txt(v) -> str:
    return str(v).strip() if v is not None else ""


def _is_header(cells) -> bool:
    seen = sum(1 for c in cells if _txt(c).upper() in FIELD_HEADERS)
    has_desc = any(_txt(c).upper() == "DESCRIPTION" for c in cells)
    return seen >= 2 and has_desc


def _parse_header(cells):
    valcols: dict[int, str] = {}
    desc = None
    taken: set[str] = set()
    for i, c in enumerate(cells):
        u = _txt(c).upper()
        if u in FIELD_HEADERS:
            fld = FIELD_HEADERS[u]
            if fld in taken:  # duplicate header (YTD VARIANCE) → keep the first
                continue
            valcols[i] = fld
            taken.add(fld)
        elif u == "DESCRIPTION" and desc is None:
            desc = i
    return valcols, desc


def detect_period(path: str) -> str | None:
    """Return ISO 'YYYY-MM-01' for the reporting month.

    Reads the 'Accounting Period: OCTOBER 2026' banner from the top of every
    value sheet and returns the most common one — robust against a stray banner
    on a macro/reforecast sheet (which may name a different month).
    """
    from collections import Counter

    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    found: Counter[str] = Counter()
    try:
        for ws in wb.worksheets:
            if ws.title in SKIP_SHEETS:
                continue
            for row in ws.iter_rows(min_row=1, max_row=8, values_only=True):
                for cell in row:
                    t = _txt(cell).upper()
                    if "ACCOUNTING PERIOD" in t:
                        m = re.search(
                            r"(JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER)\s+(\d{4})",
                            t,
                        )
                        if m:
                            found[f"{int(m.group(2)):04d}-{_MONTHS[m.group(1)]:02d}-01"] += 1
    finally:
        wb.close()
    return found.most_common(1)[0][0] if found else None


def extract_line_items(path: str) -> list[LineItem]:
    """Every labeled line item across every value sheet in the workbook."""
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    out: list[LineItem] = []
    try:
        for ws in wb.worksheets:
            if ws.title in SKIP_SHEETS:
                continue
            valcols: dict[int, str] = {}
            desc = None
            section = ""
            for r_idx, row in enumerate(ws.iter_rows(values_only=True), start=1):
                cells = list(row)
                if _is_header(cells):
                    valcols, desc = _parse_header(cells)
                    section = ""
                    continue
                if desc is None or desc >= len(cells):
                    continue
                label = _txt(cells[desc])
                if not label:
                    continue
                vals = {
                    f: _num(cells[i])
                    for i, f in valcols.items()
                    if i < len(cells) and _num(cells[i]) is not None
                }
                if not vals:  # label, no numbers → section header
                    section = label
                    continue
                out.append(LineItem(ws.title, section, label, r_idx, vals))
    finally:
        wb.close()
    return out


if __name__ == "__main__":
    import csv
    import sys

    ap_path = sys.argv[1]
    out_csv = sys.argv[2] if len(sys.argv) > 2 else "full_extract.csv"
    period = detect_period(ap_path)
    items = extract_line_items(ap_path)
    with open(out_csv, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["period", "sheet", "section", "line_item", "row"] + VALUE_FIELDS)
        for it in items:
            w.writerow([period, it.sheet, it.section, it.line_item, it.row_index]
                       + [it.values.get(k, "") for k in VALUE_FIELDS])
    print(f"period={period}  captured {len(items)} line items -> {out_csv}")
