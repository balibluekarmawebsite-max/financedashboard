"""Quality score: coverage × consistency × cleanliness → /100 + confidence."""
from __future__ import annotations

from .extract import Metric

EXPECTED_CONSOLIDATION = 110  # baseline until the catalog is frozen


def _get(metrics: list[Metric], key: str, basis: str = "actual"):
    for m in metrics:
        if m.metric_key == key:
            return m.values.get(basis)
    return None


def _sum_prefix(metrics: list[Metric], prefix: str, basis: str = "actual") -> float:
    total = 0.0
    for m in metrics:
        if m.metric_key.startswith(prefix) and "total" not in m.metric_key:
            v = m.values.get(basis)
            if v is not None:
                total += v
    return total


def score(consolidation: list[Metric]) -> dict:
    warnings: list[str] = []

    found = len(consolidation)
    coverage = min(1.0, found / EXPECTED_CONSOLIDATION)

    # consistency: revenue lines should foot to TOTAL REVENUE
    rev_sum = _sum_prefix(consolidation, "revenue_")
    rev_total = _get(consolidation, "revenue_total_revenue")
    consistency = 1.0
    if rev_total and rev_total != 0:
        err = abs(rev_sum - rev_total) / abs(rev_total)
        consistency = max(0.0, 1.0 - min(1.0, err * 10))  # 10% error → 0
        if err > 0.01:
            warnings.append(f"Revenue lines do not foot to TOTAL REVENUE (off {err:.1%}).")

    # expected-zero note (package-inclusive F&B)
    if _get(consolidation, "revenue_food_and_beverage") == 0:
        warnings.append("F&B revenue 0 — packaged into Room (expected for this property).")

    # cleanliness: share of metrics with a usable actual
    with_actual = sum(1 for m in consolidation if m.values.get("actual") is not None)
    cleanliness = with_actual / found if found else 0.0

    quality = round(100 * (0.5 * coverage + 0.3 * consistency + 0.2 * cleanliness), 1)
    confidence = "HIGH" if quality >= 90 else "REVIEW" if quality >= 75 else "LOW"
    return {
        "quality": quality,
        "confidence": confidence,
        "coverage": round(coverage, 3),
        "consistency": round(consistency, 3),
        "cleanliness": round(cleanliness, 3),
        "metrics_found": found,
        "warnings": warnings,
    }
