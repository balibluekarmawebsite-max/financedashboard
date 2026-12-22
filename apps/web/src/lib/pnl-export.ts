/**
 * Export a hotel-month's full P&L (line_items) to an .xlsx laid out like the
 * source workbook: consolidation sheets first, then departments, each with a
 * title + "Accounting Period" banner and the template's column shape —
 * ACTUAL | % | BUDGET | % | VARIANCE | LAST MONTH | % | LAST YEAR | % |
 * DESCRIPTION | YTD ACTUAL | % | YTD BUDGET | % | VARIANCE | YTD LAST YEAR | %
 * | YTD Variance.
 *
 * Reproduced from stored data: every line and its actual/budget/variance/last
 * month/last year/YTD actual/YTD budget, plus a computed YTD variance. Left
 * blank (not stored): the % columns and YTD last year. Not included (not
 * stored): the MACRO / Forecast / Cash Flow / Justification tabs. Because the
 * banner and header names match, the file still round-trips through the parser.
 */
import { normalizeDept, type PnlLine } from "@/data/live-pnl";

const MONTHS = [
  "JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE",
  "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER",
];

// Sheet order for the workbook: consolidation first, then the P&L departments.
const EXPORT_ORDER = [
  "Consolidation (IDR)", "Consolidation (USD)", "Rooms", "Food & Beverage",
  "Gallery", "Spa & Wellness", "Other Operated Depts", "Administrative & General",
  "Sales & Marketing", "POMEC (Engineering)", "Non-Operating",
];
function exportRank(dept: string): number {
  const i = EXPORT_ORDER.indexOf(dept);
  return i === -1 ? EXPORT_ORDER.length : i;
}

// 1-based column of each field in the template (A=1, B=2, …, N=14, …).
const COL = {
  actual: 2, pctA: 3, budget: 4, pctB: 5, variance: 6,
  lastMonth: 8, pctLM: 9, lastYear: 10, pctLY: 11,
  description: 14, ytdActual: 15, pctYA: 16, ytdBudget: 17, pctYB: 18,
  ytdVariance: 19, ytdLastYear: 20, pctYLY: 21, ytdVar2: 22,
} as const;
const VALUE_COLS = [COL.actual, COL.budget, COL.variance, COL.lastMonth, COL.lastYear, COL.ytdActual, COL.ytdBudget, COL.ytdVariance];

/** Build a 22-wide row array placing each value at its 1-based column. */
function cells(pairs: [number, unknown][]): unknown[] {
  const a: unknown[] = new Array(22).fill(null);
  for (const [col, v] of pairs) a[col - 1] = v; // addRow: index 0 → column A
  return a;
}

function bannerFor(periodIso: string): string {
  const [y, m] = periodIso.split("-");
  return `Accounting Period: ${MONTHS[Number(m) - 1]} ${y}`;
}

/** Totals / section rollups read bolder, like the source. */
function isEmphasis(label: string): boolean {
  const u = label.trim().toUpperCase();
  return /^(TOTAL|GROSS|NET|GOP|EBITDA|G\.?O\.?P)/.test(u) || (u === label.trim() && /[A-Z]/.test(u) && label.trim().length > 2);
}

function sheetName(raw: string, used: Set<string>): string {
  const base = (raw.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Sheet");
  let name = base;
  let n = 2;
  while (used.has(name.toLowerCase())) {
    const suffix = ` (${n++})`;
    name = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(name.toLowerCase());
  return name;
}

export async function exportHotelMonthXlsx(
  hotelCode: string,
  hotelName: string,
  periodIso: string,
  periodLabel: string,
  lines: PnlLine[],
): Promise<void> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Blue Karma Finance";
  wb.created = new Date();

  const bySheet = new Map<string, PnlLine[]>();
  for (const l of lines) {
    const arr = bySheet.get(l.sheet);
    if (arr) arr.push(l);
    else bySheet.set(l.sheet, [l]);
  }
  const sheets = [...bySheet.entries()].sort(
    (a, b) =>
      exportRank(normalizeDept(a[0])) - exportRank(normalizeDept(b[0])) ||
      a[0].localeCompare(b[0]),
  );

  const banner = bannerFor(periodIso);
  const created = `Created: ${new Date().toLocaleDateString("en-GB")}`;
  const used = new Set<string>();

  for (const [rawSheet, rows] of sheets) {
    const ws = wb.addWorksheet(sheetName(rawSheet, used));
    ws.getColumn(COL.description).width = 42;
    for (const c of VALUE_COLS) ws.getColumn(c).width = 15;
    for (const c of [COL.pctA, COL.pctB, COL.pctLM, COL.pctLY, COL.pctYA, COL.pctYB, COL.pctYLY]) ws.getColumn(c).width = 6;

    ws.addRow(cells([[COL.actual, `${normalizeDept(rawSheet).toUpperCase()} — ${hotelCode}`]]));
    ws.getRow(1).font = { bold: true, size: 12 };
    ws.addRow(cells([[COL.actual, banner]]));
    ws.getRow(2).font = { italic: true };
    ws.addRow([]);
    ws.addRow(cells([[COL.ytdLastYear, created]]));
    ws.getRow(4).font = { italic: true, size: 9 };
    const head = ws.addRow(cells([
      [COL.actual, "ACTUAL"], [COL.pctA, "%"], [COL.budget, "BUDGET"], [COL.pctB, "%"], [COL.variance, "VARIANCE"],
      [COL.lastMonth, "LAST MONTH"], [COL.pctLM, "%"], [COL.lastYear, "LAST YEAR"], [COL.pctLY, "%"],
      [COL.description, "DESCRIPTION"], [COL.ytdActual, "YTD ACTUAL"], [COL.pctYA, "%"], [COL.ytdBudget, "YTD BUDGET"], [COL.pctYB, "%"],
      [COL.ytdVariance, "VARIANCE"], [COL.ytdLastYear, "YTD LAST YEAR"], [COL.pctYLY, "%"], [COL.ytdVar2, "YTD Variance"],
    ]));
    head.font = { bold: true };
    head.alignment = { horizontal: "center" };
    head.getCell(COL.description).alignment = { horizontal: "left" };

    rows.sort((a, b) => a.rowIndex - b.rowIndex);
    for (const r of rows) {
      const ytdVar = r.ytdActual != null && r.ytdBudget != null ? r.ytdActual - r.ytdBudget : null;
      const row = ws.addRow(cells([
        [COL.description, r.lineItem],
        [COL.actual, r.actual], [COL.budget, r.budget], [COL.variance, r.variance],
        [COL.lastMonth, r.lastMonth], [COL.lastYear, r.lastYear],
        [COL.ytdActual, r.ytdActual], [COL.ytdBudget, r.ytdBudget], [COL.ytdVariance, ytdVar],
      ]));
      for (const c of VALUE_COLS) {
        const cell = row.getCell(c);
        cell.numFmt = "#,##0.##;-#,##0.##";
        cell.alignment = { horizontal: "right" };
      }
      if (isEmphasis(r.lineItem)) row.font = { bold: true };
    }
    ws.views = [{ state: "frozen", ySplit: 5 }];
  }

  if (wb.worksheets.length === 0) wb.addWorksheet("Empty").addRow(["No line items for this month."]);

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${hotelCode}_PnL_${periodIso.slice(0, 7)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  void hotelName;
  void periodLabel;
}
