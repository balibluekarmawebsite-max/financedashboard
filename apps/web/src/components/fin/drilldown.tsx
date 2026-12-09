import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { FileSpreadsheet } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { months } from "@/data/finance";
import { ConfidenceBadge, Delta } from "./status";
import type { Kpi } from "./kpi-card";

export interface DrillTarget { kpi: Kpi; budgetTrend?: number[]; format?: (v: number) => string }

export function Drilldown({ target, onClose }: { target: DrillTarget | null; onClose: () => void }) {
  const k = target?.kpi;
  const data = k ? k.trend.map((v, i) => ({ m: months[i] ?? "", actual: v, budget: target?.budgetTrend?.[i] })) : [];
  return (
    <Sheet open={!!target} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {k && (
          <>
            <SheetHeader>
              <p className="eyebrow text-gold">Drill-down</p>
              <SheetTitle className="font-serif text-3xl font-medium">{k.label}</SheetTitle>
              <SheetDescription>13-month trend against budget, with the source of this month's figure.</SheetDescription>
            </SheetHeader>
            <div className="px-4">
              <p className="font-serif text-5xl text-foreground">{k.value}</p>
              <div className="mt-4 space-y-2 rounded-lg border bg-background p-4">
                <Delta actual={k.actual} ref={k.budget} label="vs Budget (BP 2027)" higherIsBetter={k.higherIsBetter ?? true} />
                <Delta actual={k.actual} ref={k.lastYear} label="vs Last Year" higherIsBetter={k.higherIsBetter ?? true} />
              </div>
              <div className="mt-6 h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data} margin={{ left: -10, right: 8 }}>
                    <CartesianGrid stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="m" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} interval={2} axisLine={false} tickLine={false} />
                    <YAxis hide domain={["auto", "auto"]} />
                    <Tooltip formatter={(v: number) => target?.format?.(v) ?? v} contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
                    <Line dataKey="budget" stroke="var(--muted-foreground)" strokeDasharray="4 4" dot={false} strokeWidth={1.2} name="Budget" />
                    <Line dataKey="actual" stroke="var(--gold)" strokeWidth={2} dot={false} name="Actual" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-6 rounded-lg border p-4">
                <p className="eyebrow mb-3">Data lineage</p>
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 text-sm">
                  <FileSpreadsheet className="h-5 w-5 text-gold" />
                  <div className="min-w-0">
                    <p className="truncate font-medium">BKDS_PL_NOV26.xlsx · v2</p>
                    <p className="text-xs text-muted-foreground">Sheet P&amp;L · cell F42 · uploaded 02 Dec 2026</p>
                  </div>
                  <ConfidenceBadge c="HIGH" />
                </div>
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
