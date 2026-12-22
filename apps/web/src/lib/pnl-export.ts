/**
 * Export a hotel-month's full P&L (line_items) to an .xlsx that mirrors the
 * source workbook: one worksheet per department (its original sheet-tab name),
 * an "Accounting Period" banner, and the same column headers the parser reads
 * (DESCRIPTION, ACTUAL, BUDGET, VARIANCE, LAST MONTH, LAST YEAR, YTD ACTUAL,
 * YTD BUDGET). Because the headers and banner match, a downloaded file can be
 * re-ingested by the parser — a true round-trip.
 *
 * Not reproduced: the original's derived % columns, formulas and styling (those
 * aren't stored). This is a faithful DATA copy, not a pixel clone.
 */
import { deptRank, normalizeDept, type PnlLine } from "@/data/live-pnl";

const MONTHS = [
  "JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE",
  "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER",
];

const HEADERS = [
  "DESCRIPTION", "ACTUAL", "BUDGET", "VARIANCE",
  "LAST MONTH", "LAST YEAR", "YTD ACTUAL", "YTD BUDGET",
] as const;

const VALUE_KEYS: (keyof PnlLine)[] = [
  "actual", "budget", "variance", "lastMonth", "lastYear", "ytdActual", "ytdBudget",
];

function bannerFor(periodIso: string): string {
  const [y, m] = periodIso.split("-");
  return `Accounting Period: ${MONTHS[Number(m) - 1]} ${y}`;
}

/** Excel sheet names: ≤31 chars, no []:*?/\, and unique within the workbook. */
function sheetName(raw: string, used: Set<string>): string {
  let base = raw.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Sheet";
  let name = base;
  let n = 2;
  while (used.has(name.toLowerCase())) {
    const suffix = ` (${n++})`;
    name = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(name.toLowerCase());
  return name;
}

/**
 * Build and download the workbook for one hotel-month. `lines` must already be
 * filtered to the hotel. exceljs is imported lazily so it never weighs on the
 * main bundle.
 */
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

  // Group by the RAW sheet name so the tabs match the source workbook, ordered
  // like a P&L (Rooms, F&B, Spa, …, then consolidation).
  const bySheet = new Map<string, PnlLine[]>();
  for (const l of lines) {
    const arr = bySheet.get(l.sheet);
    if (arr) arr.push(l);
    else bySheet.set(l.sheet, [l]);
  }
  const sheets = [...bySheet.entries()].sort(
    (a, b) =>
      deptRank(normalizeDept(a[0])) - deptRank(normalizeDept(b[0])) ||
      a[0].localeCompare(b[0]),
  );

  const banner = bannerFor(periodIso);
  const used = new Set<string>();

  for (const [rawSheet, rows] of sheets) {
    const ws = wb.addWorksheet(sheetName(rawSheet, used));
    ws.getColumn(1).width = 44;
    for (let c = 2; c <= HEADERS.length; c++) ws.getColumn(c).width = 16;

    ws.addRow([normalizeDept(rawSheet).toUpperCase()]).font = { bold: true, size: 12 };
    ws.addRow([banner]).font = { italic: true };
    ws.addRow([]);
    const head = ws.addRow([...HEADERS]);
    head.font = { bold: true };
    head.eachCell((cell, col) => {
      cell.alignment = { horizontal: col === 1 ? "left" : "right" };
    });

    rows.sort((a, b) => a.rowIndex - b.rowIndex);
    for (const r of rows) {
      const row = ws.addRow([
        r.lineItem,
        ...VALUE_KEYS.map((k) => (r[k] as number | null) ?? null),
      ]);
      for (let c = 2; c <= HEADERS.length; c++) {
        const cell = row.getCell(c);
        cell.numFmt = "#,##0.##;-#,##0.##";
        cell.alignment = { horizontal: "right" };
      }
    }
    ws.views = [{ state: "frozen", ySplit: 4 }];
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
  void hotelName; // reserved for a future cover sheet
  void periodLabel;
}
