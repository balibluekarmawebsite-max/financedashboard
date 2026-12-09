import { Sparkline } from "./sparkline";
import { Delta, StatusPill } from "./status";
import { variance } from "@/lib/finance-format";

export interface Kpi {
  id: string; label: string; value: string; actual: number; budget: number; lastYear: number;
  trend: number[]; higherIsBetter?: boolean;
}

export function KpiCard({ kpi, onOpen }: { kpi: Kpi; onOpen: (k: Kpi) => void }) {
  const hib = kpi.higherIsBetter ?? true;
  const v = variance(kpi.actual, kpi.budget, hib);
  return (
    <button
      onClick={() => onOpen(kpi)}
      className="fade-up group flex flex-col rounded-xl border bg-card p-5 text-left shadow-soft transition hover:border-gold/60 focus-visible:outline-2 focus-visible:outline-ring"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <p className="eyebrow truncate">{kpi.label}</p>
        <StatusPill status={v.status} />
      </div>
      <p className="mt-3 font-serif text-3xl font-medium text-foreground">{kpi.value}</p>
      <div className="mt-2"><Sparkline data={kpi.trend} id={kpi.id} /></div>
      <div className="mt-3 space-y-1 border-t pt-3">
        <Delta actual={kpi.actual} ref={kpi.budget} label="vs Budget" higherIsBetter={hib} />
        <Delta actual={kpi.actual} ref={kpi.lastYear} label="vs Last Year" higherIsBetter={hib} />
      </div>
    </button>
  );
}
