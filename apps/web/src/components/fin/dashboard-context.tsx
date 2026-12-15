import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { HotelCode } from "@/data/finance";

export type PeriodMode = "month" | "ytd" | "mom" | "yoy";
interface Ctx {
  property: HotelCode | "ALL"; setProperty: (p: HotelCode | "ALL") => void;
  period: PeriodMode; setPeriod: (p: PeriodMode) => void;
  /** ISO 'YYYY-MM-01' of the month being viewed; null = the latest available. */
  selectedPeriod: string | null; setSelectedPeriod: (p: string | null) => void;
  analyst: boolean; setAnalyst: (v: boolean) => void;
  dark: boolean; setDark: (v: boolean) => void;
}
const DashboardCtx = createContext<Ctx | null>(null);

export function DashboardProvider({ children }: { children: ReactNode }) {
  const [property, setProperty] = useState<HotelCode | "ALL">("ALL");
  const [period, setPeriod] = useState<PeriodMode>("month");
  const [selectedPeriod, setSelectedPeriod] = useState<string | null>(null);
  const [analyst, setAnalyst] = useState(false);
  const [dark, setDark] = useState(false);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  return (
    <DashboardCtx.Provider value={{ property, setProperty, period, setPeriod, selectedPeriod, setSelectedPeriod, analyst, setAnalyst, dark, setDark }}>
      {children}
    </DashboardCtx.Provider>
  );
}
export function useDashboard() {
  const c = useContext(DashboardCtx);
  if (!c) throw new Error("useDashboard outside provider");
  return c;
}
