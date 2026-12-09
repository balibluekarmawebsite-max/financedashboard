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
} from "@/data/live-finance";
import * as sample from "@/data/finance";
import { useAuth } from "./auth-context";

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
  currentPeriod: string;
  months: string[];
  scope: (p: HotelCode | "ALL") => LiveScope;
}

function sampleApi(): FinanceApi {
  return {
    loading: false,
    live: false,
    error: null,
    hotels: sample.hotels.map((h) => ({
      code: h.code, name: h.name, location: h.location, rooms: h.rooms,
    })),
    currentPeriod: sample.currentPeriod,
    months: sample.months,
    // sample.scope returns a superset (full MonthMetrics); it satisfies LiveScope.
    scope: (p) => sample.scope(p) as unknown as LiveScope,
  };
}

export function useFinance(): FinanceApi {
  const { demo } = useAuth();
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
  return {
    loading: false,
    live: true,
    error: null,
    hotels: d.hotels,
    currentPeriod: d.currentPeriod,
    months: d.months,
    scope: (p: HotelCode | "ALL") => d.scope(p),
  };
}

export type { LiveScope, LiveField, HotelCode };
