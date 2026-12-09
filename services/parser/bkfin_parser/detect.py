"""Auto-detect hotel code and accounting period from a workbook."""
from __future__ import annotations

import re
from datetime import date

from .grid import norm_text

# Hotel keyword → code. Extend when BKDU/BKV samples confirm their exact names.
_HOTEL_KEYWORDS = [
    ("SEMINYAK", "BKDS"),
    ("UBUD", "BKDU"),
    ("NUSA DUA", "BKV"),
    ("VILLA", "BKV"),
]

_MONTHS = {
    "JANUARY": 1, "FEBRUARY": 2, "MARCH": 3, "APRIL": 4, "MAY": 5, "JUNE": 6,
    "JULY": 7, "AUGUST": 8, "SEPTEMBER": 9, "OCTOBER": 10, "NOVEMBER": 11, "DECEMBER": 12,
    # Indonesian fallbacks
    "JANUARI": 1, "FEBRUARI": 2, "MARET": 3, "MEI": 5, "JUNI": 6, "JULI": 7,
    "AGUSTUS": 8, "OKTOBER": 10, "DESEMBER": 12,
}


_HOTEL_CODES = ("BKDS", "BKDU", "BKV")


def detect_hotel(texts: list[str], filename: str = "") -> str | None:
    blob = " ".join(norm_text(t).upper() for t in texts) + " " + filename.upper()
    # explicit code in filename/text wins (e.g. "09. BKV - PNL.xlsx")
    for code in _HOTEL_CODES:
        if code in blob:
            return code
    for keyword, code in _HOTEL_KEYWORDS:
        if keyword in blob:
            return code
    return None


def detect_period(texts: list[str], filename: str = "") -> date | None:
    """Parse 'Accounting Period: SEPTEMBER 2026' → date(2026, 9, 1)."""
    blob = " ".join(norm_text(t) for t in texts) + " " + filename
    up = blob.upper()
    # month-name + year
    for name, num in _MONTHS.items():
        m = re.search(rf"{name}\s+(20\d{{2}})", up)
        if m:
            return date(int(m.group(1)), num, 1)
    # numeric MM/YYYY or YYYY-MM fallback
    m = re.search(r"(20\d{2})[-_/](0?[1-9]|1[0-2])\b", up)
    if m:
        return date(int(m.group(1)), int(m.group(2)), 1)
    return None
