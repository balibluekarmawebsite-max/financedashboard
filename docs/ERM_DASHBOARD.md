# ERM Dashboard — Enterprise Risk Management for Hospitality (Phase 4)

A risk-monitoring surface for the Blue Karma portfolio. Where the finance dashboards
answer *"how did we do?"*, the ERM dashboard answers *"what could hurt us, and is it
building up?"* — early-warning indicators, not delivered results.

## 1. Core principles (from ERM practice)

- **KRIs, not KPIs.** A KPI reports an outcome already delivered; a **Key Risk
  Indicator** warns of exposure building *ahead* of the loss. The ERM board tracks KRIs.
- **Thresholds come from risk appetite, not targets.** Green/amber/red bands are set by
  "how much of this risk are we willing to carry", stored as config and tunable.
- **Every KRI links to a risk and an owner.** Each tile shows value · threshold · trend ·
  linked risk · owner, so a red cell is actionable, not just alarming.
- **Automated escalation.** A breach raises a flagged alert (in-app now; email/push in Phase 6).

## 2. Risk register — hospitality-tuned categories & KRIs

Eight categories, each with 2–4 KRIs. Thresholds below are **starting defaults** to
calibrate against Blue Karma's own history and appetite.

### A. Liquidity & cash risk
| KRI | Green | Amber | Red |
|-----|-------|-------|-----|
| Cash runway (months of opex covered) | ≥ 3 | 1.5–3 | < 1.5 |
| Current ratio | ≥ 1.2 | 1.0–1.2 | < 1.0 |
| Debt-service coverage (DSCR) | ≥ 1.4 | 1.1–1.4 | < 1.1 |
| AR > 60 days (% of receivables) | < 10% | 10–20% | > 20% |

### B. Revenue & demand risk
| KRI | Green | Amber | Red |
|-----|-------|-------|-----|
| RevPAR variance vs forecast | ≥ −5% | −5 to −12% | < −12% |
| Booking pace / pickup vs last year | ≥ 0% | −10 to 0% | < −10% |
| Cancellation rate | < 15% | 15–25% | > 25% |
| On-the-books coverage (next 30 days) | ≥ 60% | 40–60% | < 40% |

### C. Channel & distribution risk
| KRI | Green | Amber | Red |
|-----|-------|-------|-----|
| OTA dependency (% of room revenue) | < 30% | 30–45% | > 45% |
| OTA commission (% of room revenue, USALI 12–25%) | ≤ 18% | 18–25% | > 25% |
| Direct-booking ratio | ≥ 40% | 25–40% | < 25% |
| Channel concentration (top channel share) | < 40% | 40–55% | > 55% |

### D. Cost & margin risk
| KRI | Green | Amber | Red |
|-----|-------|-------|-----|
| Labor cost per available room (vs budget) | ≤ 0% | 0–8% | > 8% |
| Payroll % of revenue | < 28% | 28–34% | > 34% |
| GOP-margin erosion vs last year (pts) | ≥ −1 | −1 to −4 | < −4 |
| Energy cost per occupied room (vs budget) | ≤ 0% | 0–10% | > 10% |

### E. Operational risk
| KRI | Green | Amber | Red |
|-----|-------|-------|-----|
| Staff turnover (rolling 12-mo) | < 20% | 20–35% | > 35% |
| Staffing gap (open vs required roles) | < 5% | 5–12% | > 12% |
| Maintenance backlog (open work orders > 30d) | < 10 | 10–25 | > 25 |

### F. Guest & reputation risk
| KRI | Green | Amber | Red |
|-----|-------|-------|-----|
| Review-score trend vs compset | ≥ 0 | −0.2 to 0 | < −0.2 |
| Complaint rate (per 100 stays) | < 3 | 3–6 | > 6 |
| Review response time (hrs) | < 24 | 24–72 | > 72 |

### G. Compliance & safety risk
| KRI | Green | Amber | Red |
|-----|-------|-------|-----|
| Guest incident/injury rate | 0 | 1–2 | > 2 |
| License/permit expiries within 60 days | 0 | 1 | > 1 |
| Food-safety / inspection findings open | 0 | 1–2 | > 2 |

### H. Market & external risk
| KRI | Green | Amber | Red |
|-----|-------|-------|-----|
| FX exposure (USD-priced revenue/cost mismatch) | < 10% | 10–25% | > 25% |
| Seasonality concentration (top-3 months share) | < 45% | 45–60% | > 60% |

## 3. Screens

1. **Risk overview** — portfolio heat map: **category (rows) × property (columns)**, each
   cell the worst band in that category; a portfolio risk score; "top 5 risks now".
2. **Category detail** — the KRI tiles for one category, each with 12-month trend sparkline,
   threshold markers, linked risk, owner, and last-breach note.
3. **Risk register** — full table of risks: category, KRI, current, threshold, status, trend,
   owner, mitigation, last reviewed. Filter/sort; export.
4. **Appetite settings** — managers edit thresholds per KRI (stored as config).
5. **Alerts** — breaches with acknowledge/resolve, reusing the Audit findings pattern.

Reuses existing machinery: the one status scale (`variance()` + ahead/watch/behind tokens),
drill-down side panel, and findings acknowledge/resolve flow.

## 4. Data model additions (Phase 4 migration)

```
risk_categories(id, code, name, display_order)
kris(id, category_id, key, label, unit, higher_is_better, formula_ref, owner_role)
kri_thresholds(kri_id, hotel_id|null, green_max, amber_max, direction)   -- appetite config
kri_values(kri_id, hotel_id, period, value, status, source)              -- computed per close
risk_register(id, kri_id, hotel_id|null, mitigation, owner, last_reviewed)
risk_alerts(id, kri_id, hotel_id, period, status['open'|'ack'|'resolved'], raised_at)
```

Many KRIs are **derived** from metrics already stored (OTA %, payroll %, RevPAR variance,
GOP margin). Others need **new inputs** (cash balance, turnover, review scores, incidents,
permit dates) — captured via a light manual-entry form or a later integration. Phase 4
starts with the metric-derived KRIs (immediate value) and adds manual/integrated KRIs next.

## 5. Build order within Phase 4

1. Schema + seed categories and metric-derived KRIs with default thresholds.
2. Compute `kri_values` on each close (extend the comparisons recompute).
3. Risk overview heat map + category detail tiles.
4. Appetite settings (threshold editor).
5. Alerts + register; wire manual-entry KRIs.
