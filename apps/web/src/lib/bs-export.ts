/**
 * Export a hotel-month's Balance Sheet to a presentable .xlsx that mirrors the
 * source workbook: the two-sided statement (BS-Rp / BS-US$), the 23 supporting
 * schedules, and the Macro COA trial balance. Same visual system as the P&L
 * export (teal header band, accounting number format, section bands, bold
 * totals), and because the banners and headers match, the file round-trips back
 * through extract_bs.py.
 */
import type { BsLine, BsSchedule, BsAccount } from "@/data/live-bs";

const MONTHS = [
  "JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE",
  "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER",
];
const TEAL = "FF205867";
const SECTION = "FFEFEFEF";
const GRID = "FFD9D9D9";
const NUM_FMT = '#,##0;(#,##0);"-"';

function bannerFor(iso: string): string {
  const [y, m] = iso.split("-");
  return `Accounting Period: ${MONTHS[Number(m) - 1]} ${y}`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function bandHeader(ws: any, rowNo: number, cols: number[]) {
  for (const c of cols) {
    const cell = ws.getCell(rowNo, c);
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: TEAL } };
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.alignment = { horizontal: c === cols[0] ? "left" : "center", vertical: "middle", wrapText: true };
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function titleBlock(ws: any, title: string, banner: string, meta: string, created: string, lastCol: number) {
  ws.getCell(1, 2).value = title;
  ws.mergeCells(1, 2, 1, lastCol);
  ws.getCell(1, 2).font = { bold: true, size: 15, color: { argb: TEAL } };
  ws.getCell(1, 2).alignment = { horizontal: "center" };
  ws.getRow(1).height = 22;
  ws.getCell(2, 2).value = banner;
  ws.mergeCells(2, 2, 2, lastCol);
  ws.getCell(2, 2).font = { bold: true, size: 11, italic: true };
  ws.getCell(2, 2).alignment = { horizontal: "center" };
  ws.getCell(3, 2).value = meta;
  ws.getCell(3, 2).font = { italic: true, size: 9, color: { argb: "FF666666" } };
  ws.getCell(3, lastCol).value = created;
  ws.getCell(3, lastCol).font = { italic: true, size: 9, color: { argb: "FF666666" } };
  ws.getCell(3, lastCol).alignment = { horizontal: "right" };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function valueCell(ws: any, r: number, c: number, v: number | null, bold = false, topRule = false) {
  const cell = ws.getCell(r, c);
  cell.value = v;
  cell.numFmt = NUM_FMT;
  cell.font = { size: 10, bold };
  cell.alignment = { horizontal: "right" };
  if (topRule) cell.border = { top: { style: "thin", color: { argb: GRID } } };
}

type RRow =
  | { kind: "section"; desc: string }
  | { kind: "line"; desc: string; sch: string | null; thisV: number | null; lastV: number | null; total: boolean };

function buildSide(lines: BsLine[]): RRow[] {
  const out: RRow[] = [];
  let sec = "";
  for (const l of [...lines].sort((a, b) => a.rowIndex - b.rowIndex)) {
    if (l.section && l.section !== sec) {
      sec = l.section;
      out.push({ kind: "section", desc: sec });
    }
    out.push({ kind: "line", desc: l.lineItem, sch: l.schRef, thisV: l.thisMonth, lastV: l.lastMonth, total: l.isTotal });
  }
  return out;
}

export async function exportBalanceSheetXlsx(
  hotelCode: string,
  hotelName: string,
  periodIso: string,
  periodLabel: string,
  lines: BsLine[],
  schedules: BsSchedule[],
  accounts: BsAccount[],
): Promise<void> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Blue Karma Finance";
  wb.created = new Date();
  const banner = bannerFor(periodIso);
  const meta = `${hotelName} (${hotelCode})`;
  const created = `Created: ${new Date().toLocaleDateString("en-GB")}`;

  // ---- The two-sided statement (BS-Rp = IDR, BS-US$ = USD) ----
  for (const ccy of ["IDR", "USD"] as const) {
    const side = lines.filter((l) => l.currency === ccy);
    if (side.length === 0) continue;
    const name = ccy === "IDR" ? "BS-Rp" : "BS-US$";
    const ws = wb.addWorksheet(name, {
      views: [{ state: "frozen", ySplit: 4 }],
      pageSetup: { orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    for (const [c, w] of Object.entries({ 1: 2, 2: 34, 3: 6, 4: 16, 5: 16, 6: 2, 7: 34, 8: 6, 9: 16, 10: 16 })) {
      ws.getColumn(Number(c)).width = w;
    }
    titleBlock(ws, "BALANCE SHEET", banner, meta, created, 10);
    // Header row 4
    const H: [number, string][] = [
      [2, "ASSETS"], [3, "SCH"], [4, "THIS MONTH"], [5, "LAST MONTH"],
      [7, "LIABILITIES & CAPITALS"], [8, "SCH"], [9, "THIS MONTH"], [10, "LAST MONTH"],
    ];
    for (const [c, label] of H) ws.getCell(4, c).value = label;
    bandHeader(ws, 4, [2, 3, 4, 5]);
    bandHeader(ws, 4, [7, 8, 9, 10]);

    const A = buildSide(side.filter((l) => l.side === "asset"));
    const L = buildSide(side.filter((l) => l.side === "liability"));
    const n = Math.max(A.length, L.length);
    for (let i = 0; i < n; i++) {
      const r = 5 + i;
      // left (asset) cols 2..5, right (liability) cols 7..10
      writeSide(ws, r, A[i], 2, 3, 4, 5);
      writeSide(ws, r, L[i], 7, 8, 9, 10);
    }
  }

  // ---- Schedules A.1 .. A.23 ----
  const bySched = new Map<string, BsSchedule[]>();
  for (const s of schedules) {
    const arr = bySched.get(s.schedule);
    if (arr) arr.push(s);
    else bySched.set(s.schedule, [s]);
  }
  const schedIds = [...bySched.keys()].sort(
    (a, b) => (Number(a.replace(/\D/g, "")) || 999) - (Number(b.replace(/\D/g, "")) || 999),
  );
  for (const id of schedIds) {
    const rows = [...bySched.get(id)!].sort((a, b) => a.rowIndex - b.rowIndex);
    const title = rows.find((r) => r.scheduleTitle)?.scheduleTitle ?? id;
    const ws = wb.addWorksheet(`Sched ${id}`.slice(0, 31), {
      views: [{ state: "frozen", ySplit: 4 }],
      pageSetup: { orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    for (const [c, w] of Object.entries({ 1: 2, 2: 44, 3: 18, 4: 18 })) ws.getColumn(Number(c)).width = w;
    titleBlock(ws, `${id} · ${title}`, banner, meta, created, 4);
    ws.getCell(4, 2).value = "DESCRIPTION";
    ws.getCell(4, 3).value = "CURRENT MONTH";
    ws.getCell(4, 4).value = "LAST MONTH";
    bandHeader(ws, 4, [2, 3, 4]);
    let sec = "";
    let r = 5;
    for (const row of rows) {
      if (row.section && row.section !== sec) {
        sec = row.section;
        ws.getCell(r, 2).value = sec;
        for (let c = 2; c <= 4; c++) ws.getCell(r, c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: SECTION } };
        ws.getCell(r, 2).font = { bold: true, size: 10 };
        r++;
      }
      ws.getCell(r, 2).value = row.lineItem;
      ws.getCell(r, 2).font = { size: 10, bold: row.isTotal };
      valueCell(ws, r, 3, row.currentMonth, row.isTotal, row.isTotal);
      valueCell(ws, r, 4, row.lastMonth, row.isTotal, row.isTotal);
      r++;
    }
  }

  // ---- Macro (COA trial balance) ----
  if (accounts.length > 0) {
    const ws = wb.addWorksheet("Macro", {
      views: [{ state: "frozen", ySplit: 4 }],
      pageSetup: { orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    for (const [c, w] of Object.entries({ 1: 16, 2: 44, 3: 18, 4: 18, 5: 18 })) ws.getColumn(Number(c)).width = w;
    // title spans A..E; reuse titleBlock but it starts at col 2, so set col1 title manually
    ws.getCell(1, 1).value = "TRIAL BALANCE (MACRO)";
    ws.mergeCells(1, 1, 1, 5);
    ws.getCell(1, 1).font = { bold: true, size: 15, color: { argb: TEAL } };
    ws.getCell(1, 1).alignment = { horizontal: "center" };
    ws.getCell(2, 1).value = banner;
    ws.mergeCells(2, 1, 2, 5);
    ws.getCell(2, 1).font = { bold: true, size: 11, italic: true };
    ws.getCell(2, 1).alignment = { horizontal: "center" };
    ws.getCell(3, 1).value = meta;
    ws.getCell(3, 1).font = { italic: true, size: 9, color: { argb: "FF666666" } };
    for (const [c, label] of [[1, "COA"], [2, "DESCRIPTION"], [3, "CURRENT MONTH"], [4, "LAST MONTH"], [5, "LAST YEAR"]] as [number, string][]) {
      ws.getCell(4, c).value = label;
    }
    bandHeader(ws, 4, [1, 2, 3, 4, 5]);
    let group = "";
    let r = 5;
    for (const a of [...accounts].sort((x, y) => x.rowIndex - y.rowIndex)) {
      if (a.coaGroup && a.coaGroup !== group) {
        group = a.coaGroup;
        ws.getCell(r, 1).value = group;
        for (let c = 1; c <= 5; c++) ws.getCell(r, c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: SECTION } };
        ws.getCell(r, 1).font = { bold: true, size: 10 };
        r++;
      }
      ws.getCell(r, 1).value = a.coaCode;
      ws.getCell(r, 1).font = { size: 9 };
      ws.getCell(r, 2).value = a.description;
      ws.getCell(r, 2).font = { size: 10 };
      valueCell(ws, r, 3, a.currentMonth);
      valueCell(ws, r, 4, a.lastMonth);
      valueCell(ws, r, 5, a.lastYear);
      r++;
    }
  }

  if (wb.worksheets.length === 0) wb.addWorksheet("Empty").addRow(["No balance sheet data for this month."]);

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${hotelCode}_BalanceSheet_${periodIso.slice(0, 7)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  void periodLabel;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function writeSide(ws: any, r: number, rr: RRow | undefined, descC: number, schC: number, thisC: number, lastC: number) {
  if (!rr) return;
  if (rr.kind === "section") {
    ws.getCell(r, descC).value = rr.desc;
    for (const c of [descC, schC, thisC, lastC]) ws.getCell(r, c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: SECTION } };
    ws.getCell(r, descC).font = { bold: true, size: 10 };
    return;
  }
  ws.getCell(r, descC).value = rr.desc;
  ws.getCell(r, descC).font = { size: 10, bold: rr.total };
  if (rr.sch) {
    ws.getCell(r, schC).value = rr.sch;
    ws.getCell(r, schC).font = { size: 9, color: { argb: "FF888888" } };
    ws.getCell(r, schC).alignment = { horizontal: "center" };
  }
  valueCell(ws, r, thisC, rr.thisV, rr.total, rr.total);
  valueCell(ws, r, lastC, rr.lastV, rr.total, rr.total);
}
