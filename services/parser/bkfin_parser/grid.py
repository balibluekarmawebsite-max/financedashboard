"""Grid utilities: value coercion + header/column detection.

Workbook column layouts differ per sheet (the description column is M in the
consolidation, N in department sheets), so columns are DETECTED from the header
row, never hard-coded. See docs/PNL_WORKBOOK_ANATOMY.md.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

# Values that mean "no number" in these workbooks.
_ERROR_STRINGS = {"#DIV/0!", "#REF!", "#VALUE!", "#N/A", "#NAME?", "#NULL!", "", "-", "–", "—"}


def coerce_number(value):
    """Return a float for a numeric cell, or None for blanks/errors/labels."""
    if value is None:
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    s = str(value).strip()
    if s in _ERROR_STRINGS:
        return None
    # strip thousands separators / stray spaces, keep sign + decimal + percent
    cleaned = s.replace(",", "").replace(" ", "")
    pct = cleaned.endswith("%")
    if pct:
        cleaned = cleaned[:-1]
    try:
        n = float(cleaned)
        return n / 100.0 if pct else n
    except ValueError:
        return None


def norm_text(value) -> str:
    """Normalize a label cell for matching (collapse spaces, strip)."""
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value)).strip()


# Header tokens we look for, mapped to the basis name we store them under.
_MONTHLY_TOKENS = {
    "ACTUAL": "actual",
    "BUDGET": "budget",
    "VARIANCE": "variance",
    "LAST MONTH": "last_month",
    "LAST YEAR": "last_year",
}
_YTD_TOKENS = {
    "YTD ACTUAL": "ytd_actual",
    "ACTUAL": "ytd_actual",
    "YTD BUDGET": "ytd_budget",
    "BUDGET": "ytd_budget",
    "YTD LAST YEAR": "ytd_last_year",
    "LAST YEAR": "ytd_last_year",
    "VARIANCE": "ytd_variance",
}


@dataclass
class Grid:
    header_row: int
    desc_col: int                       # 1-indexed column of DESCRIPTION
    cols: dict[str, int] = field(default_factory=dict)  # basis -> 1-indexed column

    def col_letter(self, idx: int) -> str:
        from openpyxl.utils import get_column_letter
        return get_column_letter(idx)


def detect_grid(rows: list[list], max_scan: int = 20) -> Grid | None:
    """Find the header row (the one containing DESCRIPTION) and map data columns.

    `rows` is a list of row value-lists (1-indexed access via row[col-1]).
    Columns left of DESCRIPTION are the monthly block; columns to the right are YTD.
    """
    for r_idx, row in enumerate(rows[:max_scan], start=1):
        texts = {c + 1: norm_text(v).upper() for c, v in enumerate(row) if v not in (None, "")}
        desc_col = next((col for col, t in texts.items() if t == "DESCRIPTION"), None)
        if desc_col is None:
            continue
        cols: dict[str, int] = {}
        for col, t in texts.items():
            if col == desc_col:
                continue
            table = _MONTHLY_TOKENS if col < desc_col else _YTD_TOKENS
            # longest token match wins (so "YTD ACTUAL" beats "ACTUAL")
            for token in sorted(table, key=len, reverse=True):
                if t == token or t.startswith(token):
                    basis = table[token]
                    cols.setdefault(basis, col)
                    break
        if "actual" in cols or "ytd_actual" in cols:
            return Grid(header_row=r_idx, desc_col=desc_col, cols=cols)
    return None


def slugify(text: str) -> str:
    """metric_key-safe slug: lowercase, alnum + underscore."""
    t = norm_text(text).lower()
    t = t.replace("&", " and ")
    t = re.sub(r"[^a-z0-9]+", "_", t)
    return re.sub(r"_+", "_", t).strip("_")
