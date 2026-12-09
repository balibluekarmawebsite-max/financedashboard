"""Freeze the draft catalog into packages/metric-catalog/catalog.json (v1).

Applies canonical names/flags to the headline metrics; keeps auto keys for the
rest. `auto_key` is what the parser computes (slug of section+label); `metric_key`
is the canonical key the app uses. Re-runnable; the catalog is versioned config
and can be revised anytime.
"""
import json
import datetime
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[2]
DRAFT = ROOT / "packages/metric-catalog/draft_catalog.json"
OUT = ROOT / "packages/metric-catalog/catalog.json"

# auto_key -> (metric_key, label, section, unit, higher_is_better)
OVERRIDES = {
    "statistic_room_count_total_rooms":        ("room_count", "Room Count", "Statistics", "NUM", True),
    "statistic_available_rooms":               ("available_rooms", "Available Rooms", "Statistics", "NUM", True),
    "statistic_occupancy":                     ("occupancy", "Occupancy", "Statistics", "PCT", True),
    "statistic_paying_room":                   ("rooms_sold", "Rooms Sold (Paying)", "Statistics", "NUM", True),
    "statistic_average_room_rate":             ("adr", "ADR (Average Room Rate)", "Statistics", "IDR", True),
    "statistic_revpar":                        ("revpar", "RevPAR", "Statistics", "IDR", True),
    "statistic_average_gross_room_rate":       ("adr_gross", "ADR Gross", "Statistics", "IDR", True),
    "revenue_room":                            ("revenue_room", "Room Revenue", "Revenue", "IDR", True),
    "revenue_food_and_beverage":               ("revenue_fnb", "F&B Revenue", "Revenue", "IDR", True),
    "revenue_spa_and_wellness":                ("revenue_spa", "Spa Revenue", "Revenue", "IDR", True),
    "revenue_gallery":                         ("revenue_gallery", "Gallery Revenue", "Revenue", "IDR", True),
    "revenue_other_operating_departement_ood": ("revenue_ood", "Other Operated Dept Revenue", "Revenue", "IDR", True),
    "revenue_total_revenue":                   ("total_revenue", "Total Revenue", "Revenue", "IDR", True),
    "cost_of_sales_total_cost_of_sales":       ("total_cost_of_sales", "Total Cost of Sales", "Cost of Sales", "IDR", False),
    "payroll_and_related_expenses_total_payroll_and_related_expenses":   ("total_payroll_dept", "Total Payroll (Departmental)", "Payroll", "IDR", False),
    "payroll_and_related_expenses_total_payroll_and_related_expenses_2": ("total_payroll_overhead", "Total Payroll (Overhead)", "Payroll", "IDR", False),
    "dept_operating_profit_loss_total_dept_operating_profit_loss": ("total_dept_profit", "Total Departmental Profit", "Profitability", "IDR", True),
    "other_expenses_gross_operating_income":   ("gop", "Gross Operating Profit (GOP)", "Profitability", "IDR", True),
    "other_expenses_total_ebitda":             ("ebitda", "EBITDA", "Profitability", "IDR", True),
    "other_expenses_nett_owner_share_profit":  ("nett_owner_profit", "Nett Owner Share Profit", "Profitability", "IDR", True),
}


def main():
    draft = json.load(open(DRAFT))
    entries = []
    for i, d in enumerate(draft):
        auto = d["metric_key"]
        if auto in OVERRIDES:
            mk, label, section, unit, hib = OVERRIDES[auto]
        else:
            mk, label, section, unit, hib = auto, d["label"], d["section"], d["unit"], d["higher_is_better"]
        entries.append({
            "auto_key": auto,            # what the parser computes (slug of section+label)
            "metric_key": mk,            # canonical key the app uses
            "label": label,
            "section": section,
            "unit": unit,                # IDR | PCT | NUM
            "higher_is_better": hib,
            "is_total": d.get("is_total", False),
            "display_order": i,
        })
    catalog = {
        "version": "1.0.0",
        "generated": datetime.date.today().isoformat(),
        "source": "BKDS CONSILIDATION (IDR) — Sep 2026 sample",
        "note": "Versioned config; revisable via a new version + migration. See packages/metric-catalog/README.md",
        "metrics": entries,
    }
    json.dump(catalog, open(OUT, "w"), indent=2, ensure_ascii=False)
    print(f"froze {len(entries)} metrics → {OUT}  (overrides applied: {sum(1 for e in entries if e['auto_key'] in OVERRIDES)})")


if __name__ == "__main__":
    main()
