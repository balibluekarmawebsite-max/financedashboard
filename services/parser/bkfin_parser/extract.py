"""Extraction: consolidated P&L (generic section walk) + balance sheet + cash flow."""
from __future__ import annotations

from dataclasses import dataclass, field, asdict

import openpyxl
from openpyxl.utils import get_column_letter

from .grid import Grid, detect_grid, coerce_number, norm_text, slugify

CONSOLIDATION_SHEET = "CONSILIDATION (IDR)"   # note the house spelling
MONTHLY_BASES = ["actual", "budget", "variance", "last_month", "last_year"]
YTD_BASES = ["ytd_actual", "ytd_budget", "ytd_variance", "ytd_last_year"]


@dataclass
class Metric:
    metric_key: str
    label: str
    section: str
    section_path: str
    values: dict[str, float] = field(default_factory=dict)
    source_sheet: str = ""
    source_cell: str = ""
    is_total: bool = False


def load_rows(path: str, sheet: str) -> list[list]:
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    ws = wb[sheet]
    rows = [[c.value for c in row] for row in ws.iter_rows()]
    wb.close()
    return rows


def _cell(col_idx: int, row_idx: int) -> str:
    return f"{get_column_letter(col_idx)}{row_idx}"


def walk_section_metrics(rows: list[list], grid: Grid, sheet: str) -> list[Metric]:
    """Walk rows below the header; emit a Metric per data row, tracking sections."""
    out: list[Metric] = []
    seen: dict[str, int] = {}
    section = ""
    path: list[str] = []
    data_cols = {b: c for b, c in grid.cols.items()}
    anchor_col = grid.cols.get("actual") or grid.cols.get("ytd_actual") or grid.desc_col

    for r_idx, row in enumerate(rows, start=1):
        if r_idx <= grid.header_row:
            continue
        label = norm_text(row[grid.desc_col - 1]) if grid.desc_col - 1 < len(row) else ""
        if not label:
            continue
        values: dict[str, float] = {}
        for basis, col in data_cols.items():
            if col - 1 < len(row):
                v = coerce_number(row[col - 1])
                if v is not None:
                    values[basis] = v
        has_money = any(b in values for b in MONTHLY_BASES + YTD_BASES)
        if not has_money:
            # section / subsection header — update context
            section = label
            path = [p for p in path if p != label]
            path.append(label)
            if len(path) > 3:
                path = path[-3:]
            continue

        key = slugify(f"{section}_{label}")
        if key in seen:
            seen[key] += 1
            key = f"{key}_{seen[key]}"
        else:
            seen[key] = 1
        out.append(
            Metric(
                metric_key=key,
                label=label,
                section=section,
                section_path=" / ".join(path) or section,
                values=values,
                source_sheet=sheet,
                source_cell=f"{sheet}!{_cell(anchor_col, r_idx)}",
                is_total=label.upper().startswith("TOTAL") or label.isupper(),
            )
        )
    return out


def extract_consolidation(path: str) -> list[Metric]:
    rows = load_rows(path, CONSOLIDATION_SHEET)
    grid = detect_grid(rows)
    if grid is None:
        raise ValueError(f"Could not detect header grid in {CONSOLIDATION_SHEET!r}")
    return walk_section_metrics(rows, grid, CONSOLIDATION_SHEET)


# ── Balance sheet (curated headline lines; two-sided layout) ──────────────────
# (side, label substring, metric_key). side 'A' = asset cols (B label / D value),
# side 'L' = liability cols (G label / I value).
_BS_TARGETS = [
    ("A", "Cash And Bank", "bs_cash_and_bank"),
    ("A", "Total Account Receivable", "bs_accounts_receivable"),
    ("A", "Inventories", "bs_inventories"),
    ("A", "Prepaid Expenses", "bs_prepaid_expenses"),
    ("A", "TOTAL CURRENT ASSETS", "bs_total_current_assets"),
    ("A", "TOTAL ASSETS", "bs_total_assets"),
    ("L", "TOTAL CURRENT LIABILITIES", "bs_total_current_liabilities"),
    ("L", "Leasing (Long Term Portion)", "bs_leasing_long_term"),
    ("L", "TOTAL LONG TERM LIABILITIES", "bs_total_long_term_liabilities"),
    ("L", "TOTAL RETAINED EARNING", "bs_total_retained_earning"),
    ("L", "TOTAL CAPITAL OWNING COMPANY", "bs_total_capital"),
]


def extract_balance_sheet(path: str, sheet: str = "BS-Rp") -> list[Metric]:
    rows = load_rows(path, sheet)
    out: list[Metric] = []
    for side, needle, key in _BS_TARGETS:
        label_col, val_col = (2, 4) if side == "A" else (7, 9)  # B/D or G/I
        prev_val_col = val_col + 1
        for r_idx, row in enumerate(rows, start=1):
            if label_col - 1 >= len(row):
                continue
            lbl = norm_text(row[label_col - 1])
            if lbl and needle.upper() in lbl.upper():
                values = {}
                v = coerce_number(row[val_col - 1]) if val_col - 1 < len(row) else None
                if v is not None:
                    values["actual"] = v
                pv = coerce_number(row[prev_val_col - 1]) if prev_val_col - 1 < len(row) else None
                if pv is not None:
                    values["last_month"] = pv
                if values:
                    out.append(Metric(key, lbl, "BALANCE SHEET", "BALANCE SHEET", values,
                                       sheet, f"{sheet}!{_cell(val_col, r_idx)}"))
                break
    return out


# ── Cash flow (curated; months across B/C/D, total E) ─────────────────────────
_CF_TARGETS = [
    ("BANK BALANCE", "cf_bank_balance_opening"),
    ("Total Expected Cash Inflows", "cf_total_inflows"),
    ("Total Expected Cash Outflows", "cf_total_outflows"),
    ("Surplus/Deficit", "cf_surplus_deficit"),
    ("Staff Salary", "cf_staff_salary"),
    ("Management Fee", "cf_management_fee"),
    ("Utilities", "cf_utilities"),
    ("Accounts Payable", "cf_accounts_payable"),
]


def extract_cashflow(path: str, sheet: str = "Cash Flow ") -> list[Metric]:
    rows = load_rows(path, sheet)
    out: list[Metric] = []
    for needle, key in _CF_TARGETS:
        for r_idx, row in enumerate(rows, start=1):
            lbl = norm_text(row[0]) if row else ""
            if lbl and needle.upper() in lbl.upper():
                months = {}
                for off, name in [(1, "m1"), (2, "m2"), (3, "m3"), (4, "total")]:
                    if off < len(row):
                        v = coerce_number(row[off])
                        if v is not None:
                            months[name] = v
                if months:
                    out.append(Metric(key, lbl, "CASH FLOW", "CASH FLOW", months,
                                       sheet, f"{sheet}!{_cell(2, r_idx)}"))
                break
    return out


def metric_to_dict(m: Metric) -> dict:
    return asdict(m)
