/**
 * Export a hotel-month's full P&L (line_items) to a presentable .xlsx laid out
 * like the source workbook: consolidation sheets first, then departments, each
 * with a merged title + "Accounting Period" banner and the template's column
 * shape — ACTUAL | % | BUDGET | % | VARIANCE | LAST MONTH | % | LAST YEAR | % |
 * DESCRIPTION | YTD ACTUAL | % | YTD BUDGET | % | VARIANCE | YTD LAST YEAR | % |
 * YTD Variance.
 *
 * Styling mirrors the real template: a dark-teal header band with white text,
 * accounting number format (thousands, negatives in parentheses, zero as a
 * dash), matched column widths, framed sections and bold totals.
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

const TEAL = "FF205867";     // header band
const SECTION = "FFEFEFEF";  // light grey for section rollups
const GRID = "FFD9D9D9";     // hairline grid
// Accounting format: thousands, negatives in parentheses, zero as a dash.
const NUM_FMT = '#,##0;(#,##0);"-"';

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
// Column widths copied from the source template (gutter A, spacers G/L/M).
const WIDTHS: Record<number, number> = {
  1: 2.5, 2: 15.8, 3: 8.8, 4: 16.5, 5: 9.5, 6: 14.5, 7: 2.8, 8: 15.5, 9: 8.8,
  10: 13, 11: 8.8, 12: 1.5, 13: 1.5, 14: 38, 15: 16.5, 16: 9.2, 17: 16, 18: 9.5,
  19: 14.8, 20: 15.5, 21: 8.5, 22: 13.5,
};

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
  const HEADERS: [number, string][] = [
    [COL.actual, "ACTUAL"], [COL.pctA, "%"], [COL.budget, "BUDGET"], [COL.pctB, "%"], [COL.variance, "VARIANCE"],
    [COL.lastMonth, "LAST MONTH"], [COL.pctLM, "%"], [COL.lastYear, "LAST YEAR"], [COL.pctLY, "%"],
    [COL.description, "DESCRIPTION"], [COL.ytdActual, "YTD ACTUAL"], [COL.pctYA, "%"], [COL.ytdBudget, "YTD BUDGET"], [COL.pctYB, "%"],
    [COL.ytdVariance, "VARIANCE"], [COL.ytdLastYear, "YTD LAST YEAR"], [COL.pctYLY, "%"], [COL.ytdVar2, "YTD Variance"],
  ];

  for (const [rawSheet, rows] of sheets) {
    const ws = wb.addWorksheet(sheetName(rawSheet, used), {
      views: [{ state: "frozen", ySplit: 5 }],
      pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.3, right: 0.3, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
    });
    for (const [c, w] of Object.entries(WIDTHS)) ws.getColumn(Number(c)).width = w;

    // r1: title (merged, centered). r2: period banner (merged). r3: blank.
    ws.getCell(1, COL.actual).value = normalizeDept(rawSheet).toUpperCase();
    ws.mergeCells(1, COL.actual, 1, COL.ytdVar2);
    ws.getCell(1, COL.actual).font = { bold: true, size: 15, color: { argb: TEAL } };
    ws.getCell(1, COL.actual).alignment = { horizontal: "center" };
    ws.getRow(1).height = 22;
    ws.getCell(2, COL.actual).value = banner;
    ws.mergeCells(2, COL.actual, 2, COL.ytdVar2);
    ws.getCell(2, COL.actual).font = { bold: true, size: 11, italic: true };
    ws.getCell(2, COL.actual).alignment = { horizontal: "center" };
    ws.addRow([]);
    // r4: hotel on the left, "Created" on the right.
    const meta = ws.addRow(cells([[COL.actual, `${hotelName} (${hotelCode})`], [COL.ytdVar2, created]]));
    meta.getCell(COL.actual).font = { italic: true, size: 9, color: { argb: "FF666666" } };
    meta.getCell(COL.ytdVar2).font = { italic: true, size: 9, color: { argb: "FF666666" } };
    meta.getCell(COL.ytdVar2).alignment = { horizontal: "right" };

    // r5: header band — teal fill, white bold text.
    const head = ws.addRow(cells(HEADERS));
    head.height = 18;
    for (const [c] of HEADERS) {
      const cell = head.getCell(c);
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: TEAL } };
      cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
      cell.alignment = { horizontal: c === COL.description ? "left" : "center", vertical: "middle", wrapText: true };
      cell.border = { bottom: { style: "medium", color: { argb: "FF14323B" } } };
    }
    ws.addRow([]); // r6 spacer

    rows.sort((a, b) => a.rowIndex - b.rowIndex);
    let currentSection: string | null = null;
    for (const r of rows) {
      // Emit a section header row (grey band, bold) whenever the section changes,
      // reproducing the template's grouping. A text-only row re-ingests as a
      // section header, so this does not add to the stored line-item count.
      const sec = (r.section ?? "").trim();
      if (sec && sec !== currentSection) {
        currentSection = sec;
        const sh = ws.addRow(cells([[COL.description, sec]]));
        for (let c = COL.actual; c <= COL.ytdVar2; c++) {
          sh.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: SECTION } };
        }
        sh.getCell(COL.description).font = { bold: true, size: 10 };
        sh.getCell(COL.description).alignment = { horizontal: "left" };
      }

      const ytdVar = r.ytdActual != null && r.ytdBudget != null ? r.ytdActual - r.ytdBudget : null;
      const line = ws.addRow(cells([
        [COL.description, r.lineItem],
        [COL.actual, r.actual], [COL.budget, r.budget], [COL.variance, r.variance],
        [COL.lastMonth, r.lastMonth], [COL.lastYear, r.lastYear],
        [COL.ytdActual, r.ytdActual], [COL.ytdBudget, r.ytdBudget], [COL.ytdVariance, ytdVar],
      ]));
      for (const c of VALUE_COLS) {
        const cell = line.getCell(c);
        cell.numFmt = NUM_FMT;
        cell.font = { size: 10 };
        cell.alignment = { horizontal: "right" };
      }
      line.getCell(COL.description).font = { size: 10 };

      if (isEmphasis(r.lineItem)) {
        // Total line: bold with a hairline rule above the value columns.
        for (const c of [...VALUE_COLS, COL.description]) {
          const cell = line.getCell(c);
          cell.font = { bold: true, size: 10 };
          cell.border = { top: { style: "thin", color: { argb: GRID } } };
        }
      }
    }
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
  void periodLabel;
}
