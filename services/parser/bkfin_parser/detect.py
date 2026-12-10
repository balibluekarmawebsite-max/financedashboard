"""Auto-detect hotel code and accounting period from a workbook."""
from __future__ import annotations

import re
from datetime import date

from .grid import norm_text

# Hotel keyword → canonical code. Order matters: first match wins.
_HOTEL_KEYWORDS = [
    ("SEMINYAK", "BKS"),
    ("UBUD", "BKU"),
    ("UMALAS", "BKV"),
    ("NUSA DUA", "BKV"),
    ("VILLAGE", "BKV"),   # "BK VILLAGE" foldered drops
    ("VILLA", "BKV"),
]

# Filename/text code tokens → canonical code. Includes the legacy "Dijiwa"
# codes (BKDS/BKDU) and the villas alias (BKDV) the finance team still uses in
# file names, all mapped to the current codes (BKS/BKU/BKV).
_HOTEL_ALIASES = [
    ("BKDS", "BKS"), ("BKDU", "BKU"), ("BKDV", "BKV"),
    ("BKS", "BKS"), ("BKU", "BKU"), ("BKV", "BKV"),
]

_MONTHS = {
    "JANUARY": 1, "FEBRUARY": 2, "MARCH": 3, "APRIL": 4, "MAY": 5, "JUNE": 6,
    "JULY": 7, "AUGUST": 8, "SEPTEMBER": 9, "OCTOBER": 10, "NOVEMBER": 11, "DECEMBER": 12,
    # Indonesian fallbacks
    "JANUARI": 1, "FEBRUARI": 2, "MARET": 3, "MEI": 5, "JUNI": 6, "JULI": 7,
    "AGUSTUS": 8, "OKTOBER": 10, "DESEMBER": 12,
}


def detect_hotel(texts: list[str], filename: str = "") -> str | None:
    blob = " ".join(norm_text(t).upper() for t in texts) + " " + filename.upper()
    # explicit code tokens in filename/text win (e.g. "09. BKV - PNL.xlsx", or a
    # legacy "BKDS"/"BKDU"/"BKDV"), mapped to the canonical code; checked before
    # the keyword scan.
    for token, code in _HOTEL_ALIASES:
        if token in blob:
            return code
    for keyword, code in _HOTEL_KEYWORDS:
        if keyword in blob:
            return code
    return None


_PERIOD_RE = re.compile(r"ACCOUNTING\s*PERIOD\s*:?\s*([A-Z]+)\s+(20\d{2})")


def _first_month_in(text: str) -> date | None:
    """First month-name+year by POSITION in the string (not dict order)."""
    up = text.upper()
    best: tuple[int, date] | None = None
    for name, num in _MONTHS.items():
        m = re.search(rf"\b{name}\s+(20\d{{2}})", up)
        if m and (best is None or m.start() < best[0]):
            best = (m.start(), date(int(m.group(1)), num, 1))
    return best[1] if best else None


def detect_period(texts: list[str], filename: str = "") -> date | None:
    """Accounting period for the workbook.

    The authoritative source is the consolidation sheet's
    'Accounting Period: <MONTH> <YEAR>' cell. Filenames are unreliable — the
    finance team ships copies like 'PNL on April 2025 - Copy.xls' that actually
    hold May data, and forecast sheets name future months — so the period cell
    always wins, and the filename is only a last resort.
    """
    # 1) authoritative: the "Accounting Period:" cell (texts are sheet cells,
    #    consolidation first as gather_detect_texts orders them)
    for t in texts:
        m = _PERIOD_RE.search(norm_text(t).upper())
        if m and m.group(1) in _MONTHS:
            return date(int(m.group(2)), _MONTHS[m.group(1)], 1)
    # 2) fallback: earliest month-name+year within each cell, cells before filename
    for t in list(texts) + ([filename] if filename else []):
        d = _first_month_in(norm_text(t))
        if d:
            return d
    # 3) numeric YYYY-MM fallback (cells first, then filename)
    blob = " ".join(norm_text(t) for t in texts).upper() + " " + filename.upper()
    m = re.search(r"(20\d{2})[-_/](0?[1-9]|1[0-2])\b", blob)
    if m:
        return date(int(m.group(1)), int(m.group(2)), 1)
    return None
