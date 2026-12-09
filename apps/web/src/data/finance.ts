// Sample data shaped like the planned metric store. Deterministic (no Math.random) so SSR is stable.
export type HotelCode = "BKDS" | "BKDU" | "BKV";
export type Confidence = "HIGH" | "REVIEW" | "LOW";

export interface Hotel {
  code: HotelCode;
  name: string;
  location: string;
  rooms: number;
  confidence: Confidence;
}

export const hotels: Hotel[] = [
  { code: "BKDS", name: "Blue Karma Dijiwa Seminyak", location: "Seminyak, Bali", rooms: 64, confidence: "HIGH" },
  { code: "BKDU", name: "Blue Karma Dijiwa Ubud", location: "Ubud, Bali", rooms: 48, confidence: "REVIEW" },
  { code: "BKV", name: "Blue Karma Villas", location: "Nusa Dua, Bali", rooms: 32, confidence: "HIGH" },
];

export const months = [
  "Nov 25", "Dec 25", "Jan 26", "Feb 26", "Mar 26", "Apr 26", "May 26",
  "Jun 26", "Jul 26", "Aug 26", "Sep 26", "Oct 26", "Nov 26",
];
export const currentPeriod = "November 2026";

export interface MonthMetrics {
  revenue: number; roomRevenue: number; fnbRevenue: number; spaRevenue: number;
  gop: number; ownerProfit: number; occupancy: number; adr: number; revpar: number;
  costOfSales: number; payrollPct: number; otaPct: number; ebitda: number;
  roomsSold: number; covers: number; spaCapture: number;
}

const base: Record<HotelCode, { rev: number; occ: number; adr: number; margin: number; ota: number; rooms: number }> = {
  BKDS: { rev: 4.8e9, occ: 0.78, adr: 2.85e6, margin: 0.41, ota: 0.17, rooms: 64 },
  BKDU: { rev: 3.4e9, occ: 0.71, adr: 3.1e6, margin: 0.33, ota: 0.23, rooms: 48 },
  BKV: { rev: 2.6e9, occ: 0.83, adr: 4.2e6, margin: 0.44, ota: 0.27, rooms: 32 },
};
const offset: Record<HotelCode, number> = { BKDS: 0, BKDU: 1.7, BKV: 3.1 };

function build(code: HotelCode, i: number, scale: number, drift: number): MonthMetrics {
  const b = base[code];
  const season = 1 + 0.14 * Math.sin((i + 5) / 1.9);
  const wobble = 1 + 0.04 * Math.sin(i * 2.3 + offset[code]) + drift;
  const revenue = b.rev * season * wobble * scale;
  const occupancy = Math.min(0.97, b.occ * (0.92 + 0.1 * season) * (1 + drift / 2));
  const adr = b.adr * season * scale;
  const roomRevenue = revenue * 0.62;
  const margin = b.margin * (1 + drift * 1.6);
  const gop = revenue * margin;
  return {
    revenue, roomRevenue, fnbRevenue: revenue * 0.26, spaRevenue: revenue * 0.09,
    gop, ownerProfit: gop * 0.58, ebitda: gop * 0.82, occupancy, adr, revpar: adr * occupancy,
    costOfSales: 0.29 - drift * 0.4, payrollPct: 0.24 - drift * 0.3, otaPct: b.ota * (1 - drift),
    roomsSold: Math.round(b.rooms * 30 * occupancy), covers: Math.round(b.rooms * 30 * occupancy * 1.6),
    spaCapture: 0.21 + drift,
  };
}

// Actual drifts per hotel: BKDS beats, BKDU misses on cost, BKV is near plan.
const actualDrift: Record<HotelCode, number> = { BKDS: 0.035, BKDU: -0.07, BKV: -0.012 };

export function series(code: HotelCode) {
  return months.map((m, i) => ({
    month: m,
    actual: build(code, i, 1, actualDrift[code] * (i > 8 ? 1 : 0.4)),
    budget: build(code, i, 1, 0),
    lastYear: build(code, i, 0.92, -0.01),
  }));
}

export function latest(code: HotelCode) {
  const s = series(code);
  return s[s.length - 1]!;
}

export type MetricKey = keyof MonthMetrics;
export const sumKeys: MetricKey[] = ["revenue", "roomRevenue", "fnbRevenue", "spaRevenue", "gop", "ownerProfit", "ebitda", "roomsSold", "covers"];

export function portfolio(idx = months.length - 1) {
  const pick = (k: "actual" | "budget" | "lastYear") => {
    const rows = hotels.map((h) => series(h.code)[idx]![k]);
    const out = {} as MonthMetrics;
    (Object.keys(rows[0]!) as MetricKey[]).forEach((key) => {
      const vals = rows.map((r) => r[key]);
      out[key] = sumKeys.includes(key) ? vals.reduce((a, c) => a + c, 0) : vals.reduce((a, c) => a + c, 0) / vals.length;
    });
    return out;
  };
  return { actual: pick("actual"), budget: pick("budget"), lastYear: pick("lastYear") };
}

export function portfolioSeries(key: MetricKey) {
  return months.map((m, i) => {
    const p = portfolio(i);
    return { month: m, actual: p.actual[key], budget: p.budget[key], lastYear: p.lastYear[key] };
  });
}

export interface Finding {
  id: string; hotel: HotelCode; layer: 1 | 2 | 3 | 4 | 5; severity: "info" | "warning" | "critical";
  rule: string; message: string; cell: string; status: "open" | "acknowledged" | "resolved";
}
export const auditLayers = [
  { n: 1, name: "Parser integrity", desc: "Every expected metric landed in a valid cell and format." },
  { n: 2, name: "Consistency rules", desc: "Subtotals foot, margins in range, ratios sane." },
  { n: 3, name: "Historical context", desc: "Month and year deltas plausible against history." },
  { n: 4, name: "AI semantic audit", desc: "Narrative contradictions a rule would miss." },
  { n: 5, name: "Portfolio drift", desc: "Divergence from the portfolio pattern." },
];
export const findings: Finding[] = [
  { id: "F-1042", hotel: "BKDU", layer: 2, severity: "critical", rule: "CONS-07", message: "F&B department subtotal does not foot to line items (Δ Rp 18.4 M).", cell: "P&L!F42", status: "open" },
  { id: "F-1043", hotel: "BKDU", layer: 3, severity: "warning", rule: "HIST-02", message: "Payroll % up 4.1 pts MoM — outside 3σ of 24-month history.", cell: "P&L!F88", status: "open" },
  { id: "F-1039", hotel: "BKV", layer: 4, severity: "warning", rule: "AI-SEM-11", message: "Commentary notes villa closure, yet rooms sold unchanged.", cell: "Stats!C12", status: "acknowledged" },
  { id: "F-1031", hotel: "BKDS", layer: 1, severity: "info", rule: "PARSE-03", message: "Spa retail line used text format; converted automatically.", cell: "P&L!F61", status: "resolved" },
  { id: "F-1044", hotel: "BKV", layer: 5, severity: "info", rule: "PORT-04", message: "OTA commission 27% vs portfolio 21% — above peer pattern.", cell: "P&L!F19", status: "open" },
];

export const uploads = [
  { date: "02 Dec 2026", hotel: "BKDS" as HotelCode, period: "Nov 2026", file: "BKDS_PL_NOV26.xlsx", metrics: 148, quality: 97, confidence: "HIGH" as Confidence, version: "v2", status: "Final" },
  { date: "03 Dec 2026", hotel: "BKDU" as HotelCode, period: "Nov 2026", file: "BKDU P&L Nov 2026.xlsx", metrics: 143, quality: 81, confidence: "REVIEW" as Confidence, version: "v3", status: "Draft" },
  { date: "04 Dec 2026", hotel: "BKV" as HotelCode, period: "Nov 2026", file: "BKV_Nov26_final.xls", metrics: 147, quality: 93, confidence: "HIGH" as Confidence, version: "v1", status: "Final" },
  { date: "03 Nov 2026", hotel: "BKDS" as HotelCode, period: "Oct 2026", file: "BKDS_PL_OCT26.xlsx", metrics: 147, quality: 95, confidence: "HIGH" as Confidence, version: "v1", status: "Final" },
  { date: "05 Nov 2026", hotel: "BKDU" as HotelCode, period: "Oct 2026", file: "BKDU P&L Oct 2026.xlsx", metrics: 146, quality: 88, confidence: "HIGH" as Confidence, version: "v2", status: "Final" },
];

/** Current-month actual/budget/LY plus 13-month series for the selected scope. */
export function scope(property: HotelCode | "ALL") {
  if (property === "ALL") {
    const p = portfolio();
    return { ...p, trend: (k: MetricKey) => portfolioSeries(k) };
  }
  const l = latest(property);
  const s = series(property);
  return {
    actual: l.actual, budget: l.budget, lastYear: l.lastYear,
    trend: (k: MetricKey) => s.map((r) => ({ month: r.month, actual: r.actual[k], budget: r.budget[k], lastYear: r.lastYear[k] })),
  };
}
