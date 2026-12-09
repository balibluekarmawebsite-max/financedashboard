/**
 * Live finance data from Supabase.
 *
 * Loads the canonical headline metrics (revenue, GOP, owner profit, EBITDA,
 * occupancy, ADR, RevPAR) plus a revenue/cost breakdown (rooms sold, room /
 * F&B / spa revenue, cost of sales, payroll). Ratios like cost % and payroll %
 * are derived from the summed absolutes so a portfolio figure is a ratio of
 * sums, never an average of per-hotel ratios. Year-over-year is DERIVED from
 * our own stored actuals (same month, prior year), never from the spreadsheets'
 * "Last Year" column — which we proved can be stale.
 */
import { supabase } from "@/lib/supabase";

export type HotelCode = "BKDS" | "BKDU" | "BKV";

export interface LiveHotel {
  code: HotelCode;
  name: string;
  location: string;
  rooms: number | null;
}

export type Confidence = "HIGH" | "REVIEW" | "LOW";

/** One ingested monthly P&L submission, newest first. */
export interface LiveUpload {
  hotel: HotelCode;
  hotelName: string;
  period: string; // ISO 'YYYY-MM-01'
  periodLabel: string; // e.g. "November 2026"
  file: string;
  metrics: number;
  quality: number; // 0–100
  confidence: Confidence;
  status: string;
  version: number;
  date: string; // ISO date of ingest
}

/**
 * Metrics loaded live. Keys match the dashboard's field names. Every field here
 * is additive across hotels (money totals or counts); rate fields are averaged.
 * Ratios (cost %, payroll %) are NOT stored — derive them from these absolutes.
 */
export interface LiveMetrics {
  revenue: number;
  gop: number;
  ownerProfit: number;
  ebitda: number;
  occupancy: number;
  adr: number;
  revpar: number;
  // revenue + cost breakdown
  roomsSold: number;
  roomRevenue: number;
  fnbRevenue: number;
  spaRevenue: number;
  costOfSales: number;
  payroll: number;
}

export type LiveField = keyof LiveMetrics;

// DB metric_key → dashboard field
const KEY_MAP: Record<string, LiveField> = {
  total_revenue: "revenue",
  gop: "gop",
  nett_owner_profit: "ownerProfit",
  ebitda: "ebitda",
  occupancy: "occupancy",
  adr: "adr",
  revpar: "revpar",
  rooms_sold: "roomsSold",
  revenue_room: "roomRevenue",
  revenue_fnb: "fnbRevenue",
  revenue_spa: "spaRevenue",
  total_cost_of_sales: "costOfSales",
  total_payroll_dept: "payroll",
};

/** Cost of sales as a share of revenue (0–1), from summed absolutes. */
export function costPct(m: Partial<LiveMetrics>): number | null {
  if (!m.revenue || m.costOfSales == null) return null;
  return m.costOfSales / m.revenue;
}

/** Payroll as a share of revenue (0–1), from summed absolutes. */
export function payrollPct(m: Partial<LiveMetrics>): number | null {
  if (!m.revenue || m.payroll == null) return null;
  return m.payroll / m.revenue;
}

export interface TrendPoint {
  month: string;
  period?: string;
  actual: number | null;
  budget: number | null;
  lastYear: number | null;
}

export interface LiveScope {
  actual: LiveMetrics;
  budget: Partial<LiveMetrics>;
  lastYear: Partial<LiveMetrics>;
  trend: (k: LiveField) => TrendPoint[];
}

export interface LiveData {
  hotels: LiveHotel[];
  uploads: LiveUpload[]; // every ingested submission, newest first
  periods: string[]; // ISO 'YYYY-MM-01', ascending
  months: string[]; // short labels aligned to the 13-month window
  windowPeriods: string[]; // last 13 ISO periods
  currentPeriod: string; // human label, e.g. "November 2026"
  latestPeriod: string; // ISO
  scope: (p: HotelCode | "ALL") => LiveScope;
}

type Store = Record<string, Record<string, Partial<LiveMetrics>>>; // code → period → field → value

const EMPTY: LiveMetrics = {
  revenue: 0, gop: 0, ownerProfit: 0, ebitda: 0, occupancy: 0, adr: 0, revpar: 0,
  roomsSold: 0, roomRevenue: 0, fnbRevenue: 0, spaRevenue: 0, costOfSales: 0, payroll: 0,
};
const RATE_FIELDS: LiveField[] = ["occupancy", "adr", "revpar"]; // averaged across hotels, not summed

function monthLabel(iso: string): string {
  const [y, m] = iso.split("-") as [string, string];
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${names[Number(m) - 1]} ${y.slice(2)}`;
}

function fullMonth(iso: string): string {
  const [y, m] = iso.split("-") as [string, string];
  const names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return `${names[Number(m) - 1]} ${y}`;
}

function priorYear(iso: string): string {
  const [y, m, d] = iso.split("-") as [string, string, string];
  return `${Number(y) - 1}-${m}-${d}`;
}

export async function fetchLiveData(): Promise<LiveData | null> {
  if (!supabase) return null;

  const [hotelsRes, metricsRes, budgetsRes, uploadsRes] = await Promise.all([
    supabase.from("hotels").select("id,code,name,location,rooms").order("code"),
    supabase.from("metrics").select("hotel_id,period,metric_key,value"),
    supabase.from("budgets").select("hotel_id,period,metric_key,value"),
    supabase
      .from("uploads")
      .select("hotel_id,period,source_filename,status,quality_score,confidence,metric_count,version,created_at")
      .order("period", { ascending: false }),
  ]);
  if (hotelsRes.error) throw hotelsRes.error;
  if (metricsRes.error) throw metricsRes.error;
  if (budgetsRes.error) throw budgetsRes.error;
  if (uploadsRes.error) throw uploadsRes.error;

  const idToCode: Record<string, HotelCode> = {};
  const idToName: Record<string, string> = {};
  const hotels: LiveHotel[] = (hotelsRes.data ?? []).map((h: any) => {
    idToCode[h.id] = h.code;
    idToName[h.id] = h.name;
    return { code: h.code, name: h.name, location: h.location ?? "", rooms: h.rooms };
  });

  const uploads: LiveUpload[] = (uploadsRes.data ?? [])
    .filter((u: any) => idToCode[u.hotel_id])
    .map((u: any) => ({
      hotel: idToCode[u.hotel_id]!,
      hotelName: idToName[u.hotel_id] ?? idToCode[u.hotel_id]!,
      period: u.period,
      periodLabel: fullMonth(u.period),
      file: u.source_filename ?? "",
      metrics: u.metric_count ?? 0,
      quality: Math.round(Number(u.quality_score ?? 0)),
      confidence: (u.confidence as Confidence) ?? "REVIEW",
      status: u.status ?? "final",
      version: u.version ?? 1,
      date: (u.created_at ?? "").slice(0, 10),
    }));

  const actual: Store = {};
  const budget: Store = {};
  const periodsSet = new Set<string>();

  const put = (store: Store, code: HotelCode | undefined, period: string, key: string, value: number) => {
    const field = KEY_MAP[key];
    if (!code || !field) return;
    (store[code] ??= {});
    (store[code][period] ??= {});
    store[code][period][field] = value;
  };

  for (const r of metricsRes.data ?? []) {
    const code = idToCode[(r as any).hotel_id];
    put(actual, code, (r as any).period, (r as any).metric_key, Number((r as any).value));
    periodsSet.add((r as any).period);
  }
  for (const r of budgetsRes.data ?? []) {
    const code = idToCode[(r as any).hotel_id];
    put(budget, code, (r as any).period, (r as any).metric_key, Number((r as any).value));
  }

  const periods = [...periodsSet].sort();
  if (periods.length === 0) return null;
  const latestPeriod = periods[periods.length - 1]!;
  const windowPeriods = periods.slice(-13);
  const months = windowPeriods.map(monthLabel);

  const codes = hotels.map((h) => h.code);

  // aggregate a set of hotel codes for one period into one metrics object
  const agg = (store: Store, forCodes: HotelCode[], period: string): Partial<LiveMetrics> => {
    const out: Partial<LiveMetrics> = {};
    (Object.keys(EMPTY) as LiveField[]).forEach((f) => {
      const vals = forCodes
        .map((c) => store[c]?.[period]?.[f])
        .filter((v): v is number => typeof v === "number");
      if (vals.length === 0) return;
      out[f] = RATE_FIELDS.includes(f)
        ? vals.reduce((a, b) => a + b, 0) / vals.length
        : vals.reduce((a, b) => a + b, 0);
    });
    return out;
  };

  const scope = (p: HotelCode | "ALL"): LiveScope => {
    const forCodes = p === "ALL" ? codes : [p];
    const at = (store: Store, period: string) => agg(store, forCodes, period);

    const actualNow = { ...EMPTY, ...at(actual, latestPeriod) };
    const budgetNow = at(budget, latestPeriod);
    const lastYearNow = at(actual, priorYear(latestPeriod));

    const trend = (k: LiveField): TrendPoint[] =>
      windowPeriods.map((period) => ({
        period,
        month: monthLabel(period),
        actual: at(actual, period)[k] ?? null,
        budget: at(budget, period)[k] ?? null,
        lastYear: at(actual, priorYear(period))[k] ?? null,
      }));

    return { actual: actualNow, budget: budgetNow, lastYear: lastYearNow, trend };
  };

  return {
    hotels,
    uploads,
    periods,
    months,
    windowPeriods,
    currentPeriod: fullMonth(latestPeriod),
    latestPeriod,
    scope,
  };
}
