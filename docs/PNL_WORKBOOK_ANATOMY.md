# P&L Workbook Anatomy — BKDS (real sample, Sep 2026)

Learned from two real Blue Karma Seminyak workbooks. **Every month there are two files
per property:** a P&L workbook and a Balance Sheet workbook. This is the authoritative
reference for the parser and metric catalog (supersedes assumptions in the synthetic
`finance.ts`).

## File 1 — P&L workbook (`09. BKDS - PNL ... .xlsx`, 15 sheets)

| Sheet | Role | Parse priority |
|-------|------|----------------|
| `MACRO` | Full Chart of Accounts (COA) trial balance — account no, description, Actual, Last Month. ~580 rows. The raw ledger. | P2 (account-level drill-down) |
| `CONSILIDATION (IDR)` | **Primary income statement** — statistics + performance indicators + revenue/cost/profit by department → GOP → EBITDA → Owner Profit. ~175 rows. | **P1 (core metrics)** |
| `CONSOLIDATION (USD)` | Same, in USD. | P3 (FX view) |
| `ROOMS`,`F&B`,`Gallery`,`Spa & wellnes`,`OOD`,`A&G`,`S&M`,`POMEC`,`NON OP` | USALI **department schedules** — line-item detail per department (revenue lines, payroll sub-lines, provisions, other expenses incl. **commission fee**). | P2 (segment detail) |
| `3 month Forecast` | Forward forecast (next 3 months) with budget + variance; carries hotel name + month dates. | P2 (forecast/pace) |
| `Cash Flow ` | Bank-balance projection: inflows (revenue, AR, credit card) − outflows (AP, salary, utilities, mgmt fee, tax, deprec, insurance). | P2 (ERM liquidity) |
| `Justifikasi` | **Human narrative**: per-line Justification (col Q) + Action Plan (col R). | P2 (AI commentary seed) |

### `CONSILIDATION (IDR)` column grid (the backbone)

Header row 6. **Description is column `M`.** For each metric row:

| Col | Meaning | Col | Meaning |
|-----|---------|-----|---------|
| B | Actual (month) | N | YTD Actual |
| C | % | O | % |
| D | Budget (month) | P | YTD Budget |
| E | % | Q | % |
| F | Variance | R | YTD Variance |
| H | Last Month | U | YTD Last Year |
| J | Last Year | W | YTD Variance (LY) |
| **M** | **Description (label)** | | |

**Section flow** (header rows have only `M` filled, uppercase):
`STATISTIC` → `SALES PERFORMANCE INDICATOR` → `FOOD & BEVERAGE / SPA / LAUNDRY / TOUR / ACTIVITY INDICATORS`
→ `REVENUE` → `COST OF SALES` → `PAYROLL & RELATED EXPENSES` → `PROVISION FOR OPERATING EQUIPMENT`
→ `OTHER EXPENSES` → `TOTAL DEPT.COST & EXPENSES` → `DEPT.OPERATING PROFIT (LOSS)`
→ `OVERHEAD DEPARTEMENT` (A&G, S&M, POMEC payroll/other/energy) → `TOTAL OVERHEAD`
→ `GROSS OPERATING INCOME` (GOP) → `Management Fee / Incentive` → `TOTAL EBITDA`
→ `OTHER EXPENSES` (tax, provision, depreciation) → **`NETT OWNER SHARE PROFIT`** (bottom line).

Key statistics (rows 9–20): Room Count, Available Rooms, % Occupancy, Paying Rooms,
Compliment Rooms, Person in House, **Average Room Rate (ADR)**, **RevPAR**, Average Gross Room Rate.

### Department schedule grid (e.g. `ROOMS`)

Same idea but **description shifts to column `N`**, YTD block starts at `O`. Header row 6.
→ The parser must **detect the description column per sheet** (scan the header row for the
cell containing `DESCRIPTION`), not hard-code it.

Department sheets give the granular lines, e.g. Rooms: Guest Room Revenue, Extra Bed,
Discount; payroll sub-lines; provisions (Linen/Uniform/Chinaware); and **Rooms Commission
Fee** (the OTA/channel cost — feeds the OTA-dependency KRI).

### `3 month Forecast` grid
Description col `B`; `D`=YTD Actual; then three month blocks — forecast/budget/variance at
`E/F/G` (Oct), `H/I/J` (Nov), `K/L/M` (Dec); `N`=Forecast total, `O`=Budget total. Month
dates live in row 7 (`E7`,`H7`,`K7`). Hotel name in `B3`.

### `Cash Flow ` grid
Months across `B/C/D` (Oct/Nov/Dec), `E`=Total. Rows: Bank Balance, Cash Inflows (Total
Revenue, AR, Credit Card), Cash Outflows (AP, Staff Salary, Utilities, Management Fee,
Income Tax, Depreciation, Insurance, Others), Surplus/Deficit. Hotel name `A1`.

## File 2 — Balance Sheet workbook (`09. BKDS - Balance Sheet ... .xlsx`, 26 sheets)

| Sheet | Role |
|-------|------|
| `Macro` | COA trial balance for the balance sheet. |
| `BS-Rp` / `BS-US$` | **Balance sheet** (IDR / USD). |
| `Sched A.1 … A.23` | Supporting schedules per BS line (cash, AR, inventory, fixed assets, payables, etc.). |

### `BS-Rp` grid — two-sided
Header row 10. **Assets** on the left, **Liabilities & Capital** on the right:

| Col | Meaning | Col | Meaning |
|-----|---------|-----|---------|
| B | Asset line label | G | Liability/Capital line label |
| C | Schedule ref (A.x) | H | Schedule ref (A.x) |
| D | This Month (asset) | I | This Month (liab/cap) |
| E | Last Month (asset) | J | Last Month (liab/cap) |

Gives directly (for ERM liquidity KRIs): Cash & Bank, Total Current Assets, A/R, Inventories,
Total Current Liabilities, Long-Term Liabilities (leasing), Retained Earnings, Capital, Total Assets.
Sample Sep 2026: Current Assets 3.93 B vs Current Liabilities 3.80 B → **current ratio ≈ 1.03**.

## Parsing rules (apply across sheets)

1. **Detect the description column** by scanning the header row for `DESCRIPTION` (fallback: the
   text column with the most labels). Derive data-column offsets from the same header row
   (`ACTUAL`, `BUDGET`, `VARIANCE`, `LAST MONTH`, `LAST YEAR`, and the `YTD …` block).
2. **Section state machine**: a row with only the description filled + uppercase = a section
   header; metric rows inherit the current section. `metric_key = normalize(section + '_' + label)`
   because labels repeat (`Room` appears under Revenue, Cost, Payroll, Dept Profit …).
3. **Coerce values**: numbers may be int, float, or comma-text; strip and parse. Map
   `#DIV/0!`, `#REF!`, `''`, `-` → null. Keep percentages as fractions.
4. **Record provenance**: every value stores `source_sheet` + `source_cell` (e.g. `CONSILIDATION (IDR)!B165`).
5. **Auto-detect hotel & period**: hotel from `3 month Forecast!B3` / `Cash Flow !A1` / filename;
   period from `CONSILIDATION (IDR)!B3` ("Accounting Period: SEPTEMBER 2026"). Ignore the stale
   `MACRO` header ("AUGUST 2021") — it's a template leftover.
6. **Validation gate**: if a user supplies month/year that disagrees with the detected period, reject.
7. **Quality score**: coverage (metrics found vs catalog) × consistency (totals foot: e.g.
   TOTAL REVENUE = Σ department revenue; GOP − fees − other = Owner Profit) × cleanliness
   (share of cells parsed without errors).

## What this changes vs the synthetic model

- F&B revenue is largely **packaged into Room** (villa breakfast-inclusive); the consolidation
  shows F&B revenue 0 while the forecast breaks it out. Catalog must model package vs à-la-carte.
- Real bottom line is **Nett Owner Share Profit** (after management fee, tax, depreciation).
- Commission fee lives in the **Rooms** department "Other Expenses", not a top-line OTA metric —
  the OTA KRI is derived from `Rooms Commission Fee ÷ Room Revenue`.
- Balance sheet + cash flow are real and monthly → ERM liquidity KRIs are directly computable.
