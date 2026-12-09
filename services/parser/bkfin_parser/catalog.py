"""Derive a DRAFT metric catalog from extracted consolidation metrics.

The draft is reviewed and frozen by a human (naming, units, higher_is_better),
then committed to packages/metric-catalog. See docs/PHASE1_INGESTION.md §2.
"""
from __future__ import annotations

from .extract import Metric

_COST_SECTIONS = {
    "COST OF SALES", "PAYROLL & RELATED EXPENSES", "PROVISION FOR OPERATING EQUIPMENT",
    "OTHER EXPENSES", "TOTAL DEPT.COST & EXPENSES", "OVERHEAD DEPARTEMENT :",
    "PAYROLL & RELATED EXPENSES ", "TOTAL OVERHEAD DEPARTEMENT",
}
_COST_WORDS = ("cost", "expense", "payroll", "commission", "fee", "provision", "tax", "depreciation")
_PCT_WORDS = ("occupancy", "coefficient", "capture rate", "%", "margin")
_COUNT_WORDS = ("room count", "available rooms", "paying room", "person in house", "cover",
                "number of guest", "no of", "guest", "compliment", "rooms")


def _infer_unit(m: Metric) -> str:
    low = m.label.lower()
    actual = m.values.get("actual")
    if any(w in low for w in _PCT_WORDS) or (actual is not None and -2.0 <= actual <= 2.0 and "rate" not in low):
        return "PCT"
    if any(w in low for w in ("rate", "revpar", "revenue", "profit", "ebitda", "income",
                              "cost", "expense", "fee", "payroll", "rp", "check")):
        return "IDR"
    if any(w in low for w in _COUNT_WORDS):
        return "NUM"
    return "IDR"


def _higher_is_better(m: Metric) -> bool:
    if m.section.upper() in {s.upper() for s in _COST_SECTIONS}:
        return False
    low = m.label.lower()
    if any(w in low for w in _COST_WORDS):
        return False
    return True


def build_draft_catalog(metrics: list[Metric]) -> list[dict]:
    out = []
    for i, m in enumerate(metrics):
        out.append({
            "metric_key": m.metric_key,
            "label": m.label,
            "section": m.section,
            "segment": m.label if m.label[:5].isupper() is False else None,
            "unit": _infer_unit(m),
            "higher_is_better": _higher_is_better(m),
            "is_total": m.is_total,
            "display_order": i,
            "source": {"sheet": m.source_sheet, "cell": m.source_cell},
            "_review": True,
        })
    return out
