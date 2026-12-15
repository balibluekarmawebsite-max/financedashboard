/**
 * useFinance() — one data API for the screens, live or sample.
 *
 * Live mode (a Supabase project is configured): the seven canonical metrics come
 * straight from the database. Sample mode (no project wired): the deterministic
 * data in @/data/finance, adapted to the same shape, so the app still runs.
 */
import { useQuery } from "@tanstack/react-query";
import {
  fetchLiveData,
  type HotelCode,
  type LiveScope,
  type LiveField,
  type LiveUpload,
} from "@/data/live-finance";
import * as sample from "@/data/finance";
import { useAuth } from "./auth-context";
import { useDashboard } from "./dashboard-context";

export interface FinanceHotel {
  code: HotelCode;
  name: string;
  location: string;
  rooms: number | null;
}

export interface FinanceApi {
  loading: boolean;
  live: boolean; // true when reading real Supabase data
  error: string | null;
  hotels: FinanceHotel[];
  uploads: LiveUpload[];
  currentPeriod: string; // label of the month currently being viewed
  months: string[];
  periods: string[]; // ISO 'YYYY-MM-01' ascending, for the month picker (live only)
  latestPeriod: string | null; // ISO of the newest available month
  label: (iso: string) => string; // full month label for an ISO period
  scope: (p: HotelCode | "ALL", period?: string) => LiveScope;
}

// Sample metrics carry costOfSales / payrollPct as RATIOS under names that live
// data uses for ABSOLUTE money. Convert so costPct()/payrollPct() behave the same
// in both modes (ratio × revenue → absolute).
function adaptSampleMetrics(m: any) {
  if (!m) return m;
  const rev = m.revenue ?? 0;
  return {
    ...m,
    costOfSales: typeof m.costOfSales === "number" ? m.costOfSales * rev : m.costOfSales,
    payroll: typeof m.payrollPct === "number" ? m.payrollPct * rev : (m.payroll ?? 0),
  };
}
function adaptSampleScope(p: HotelCode | "ALL"): LiveScope {
  const s = sample.scope(p) as unknown as LiveScope;
  return {
    actual: adaptSampleMetrics(s.actual),
    budget: adaptSampleMetrics(s.budget),
    lastYear: adaptSampleMetrics(s.lastYear),
    trend: s.trend,
  };
}

function sampleApi(): FinanceApi {
  return {
    loading: false,
    live: false,
    error: null,
    hotels: sample.hotels.map((h) => ({
      code: h.code, name: h.name, location: h.location, rooms: h.rooms,
    })),
    uploads: sample.uploads.map((u) => ({
      hotel: u.hotel,
      hotelName: sample.hotels.find((h) => h.code === u.hotel)?.name ?? u.hotel,
      period: u.period,
      periodLabel: u.period,
      file: u.file,
      metrics: u.metrics,
      quality: u.quality,
      confidence: u.confidence,
      status: u.status,
      version: Number(String(u.version).replace(/\D/g, "")) || 1,
      date: u.date,
    })),
    currentPeriod: sample.currentPeriod,
    months: sample.months,
    periods: [],
    latestPeriod: null,
    label: (iso: string) => iso,
    // sample.scope returns a superset (full MonthMetrics); adapt cost fields to live semantics.
    // Sample data is a single snapshot, so the selected period is ignored.
    scope: (p: HotelCode | "ALL", _period?: string) => adaptSampleScope(p),
  };
}

export function useFinance(): FinanceApi {
  const { demo } = useAuth();
  const { selectedPeriod } = useDashboard();
  const q = useQuery({
    queryKey: ["live-finance"],
    queryFn: fetchLiveData,
    enabled: !demo,
    staleTime: 5 * 60_000,
    retry: 1,
  });

  // No project wired → sample mode.
  if (demo) return sampleApi();

  if (q.isLoading) {
    return { ...sampleApi(), loading: true };
  }
  // Live fetch failed or returned nothing → fall back to sample but surface error.
  if (q.error || !q.data) {
    return { ...sampleApi(), error: q.error ? String((q.error as Error).message ?? q.error) : null };
  }

  const d = q.data;
  // The month being viewed: the user's pick if it's a real period, else latest.
  const viewing = selectedPeriod && d.periods.includes(selectedPeriod) ? selectedPeriod : d.latestPeriod;
  return {
    loading: false,
    live: true,
    error: null,
    hotels: d.hotels,
    uploads: d.uploads,
    currentPeriod: d.label(viewing),
    months: d.months,
    periods: d.periods,
    latestPeriod: d.latestPeriod,
    label: d.label,
    scope: (p: HotelCode | "ALL", period?: string) => d.scope(p, period ?? viewing),
  };
}

export type { LiveScope, LiveField, HotelCode, LiveUpload };
