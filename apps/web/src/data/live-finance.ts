/**
 * Live finance data from Supabase.
 *
 * Only the seven canonical headline metrics are loaded and trusted today
 * (revenue, GOP, owner profit, EBITDA, occupancy, ADR, RevPAR). Year-over-year
 * is DERIVED from our own stored actuals (same month, prior year), never from
 * the spreadsheets' "Last Year" column — which we proved can be stale.
 */
import { supabase } from "@/lib/supabase";

export type HotelCode = "BKDS" | "BKDU" | "BKV";

export interface LiveHotel {
  code: HotelCode;
  name: string;
  location: string;
  rooms: number | null;
}

/** The seven metrics we load live. Keys match the dashboard's field names. */
export interface LiveMetrics {
  revenue: number;
  gop: number;
  ownerProfit: number;
  ebitda: number;
  occupancy: number;
  adr: number;
  revpar: number;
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
};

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
  periods: string[]; // ISO 'YYYY-MM-01', ascending
  months: string[]; // short labels aligned to the 13-month window
  windowPeriods: string[]; // last 13 ISO periods
  currentPeriod: string; // human label, e.g. "November 2026"
  latestPeriod: string; // ISO
  scope: (p: HotelCode | "ALL") => LiveScope;
}

type Store = Record<string, Record<string, Partial<LiveMetrics>>>; // code → period → field → value

const EMPTY: LiveMetrics = { revenue: 0, gop: 0, ownerProfit: 0, ebitda: 0, occupancy: 0, adr: 0, revpar: 0 };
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

  const [hotelsRes, metricsRes, budgetsRes] = await Promise.all([
    supabase.from("hotels").select("id,code,name,location,rooms").order("code"),
    supabase.from("metrics").select("hotel_id,period,metric_key,value"),
    supabase.from("budgets").select("hotel_id,period,metric_key,value"),
  ]);
  if (hotelsRes.error) throw hotelsRes.error;
  if (metricsRes.error) throw metricsRes.error;
  if (budgetsRes.error) throw budgetsRes.error;

  const idToCode: Record<string, HotelCode> = {};
  const hotels: LiveHotel[] = (hotelsRes.data ?? []).map((h: any) => {
    idToCode[h.id] = h.code;
    return { code: h.code, name: h.name, location: h.location ?? "", rooms: h.rooms };
  });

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
    periods,
    months,
    windowPeriods,
    currentPeriod: fullMonth(latestPeriod),
    latestPeriod,
    scope,
  };
}
