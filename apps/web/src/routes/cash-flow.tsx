import { Fragment, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Loader2, AlertTriangle, ArrowDownRight, ArrowUpRight } from "lucide-react";
import { useFinance, type HotelCode } from "@/components/fin/finance-data";
import { useDashboard } from "@/components/fin/dashboard-context";
import { fetchCashFlow, type CfLine } from "@/data/live-cf";
import { PageHeader } from "@/components/fin/panel";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/cash-flow")({
  component: CashFlow,
});

const CODES: HotelCode[] = ["BKS", "BKU", "BKV"];

function fmt(v: number | null): string {
  if (v == null) return "—";
  return Math.abs(v) >= 1000
    ? Math.round(v).toLocaleString("en-US")
    : v.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function pctFmt(v: number | null): string {
  return v == null ? "" : `${v.toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
}

function flowOf(lines: CfLine[], flow: string, section?: string): number | null {
  const m = lines.find((l) => l.flow === flow && (section ? l.section === section : true));
  return m ? m.amount : null;
}

/** The statement, rendered top-to-bottom in source order. */
function Statement({ rows }: { rows: CfLine[] }) {
  rows = [...rows].sort((a, b) => a.rowIndex - b.rowIndex);
  return (
    <div className="fade-up overflow-hidden rounded-xl border bg-card shadow-soft">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm tabular-nums">
          <thead>
            <tr className="border-b text-left text-[11px] uppercase tracking-wider text-muted-foreground">
              <th className="px-4 py-2 font-medium">Description</th>
              <th className="px-4 py-2 text-right font-medium">This period</th>
              <th className="px-4 py-2 text-right font-medium">%</th>
              <th className="px-4 py-2 text-right font-medium">Last year</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              if (r.flow === "section") {
                return (
                  <tr key={`${r.rowIndex}-${i}`} className="bg-muted/50">
                    <td colSpan={4} className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {r.lineItem}
                    </td>
                  </tr>
                );
              }
              const strong = r.flow === "net";
              const totalish = r.isTotal || strong;
              const divider =
                r.flow === "activity" || strong ? "border-t-2 border-border" : "border-t";
              const rowBg = strong
                ? "bg-primary/5"
                : r.flow === "beginning" || r.flow === "ending"
                  ? "bg-muted/30"
                  : r.flow === "activity"
                    ? "bg-muted/20"
                    : "";
              return (
                <tr key={`${r.rowIndex}-${i}`} className={cn(divider, rowBg, totalish && "font-semibold")}>
                  <td className="px-4 py-2 text-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      {r.flow === "inflow" && <ArrowUpRight className="h-3.5 w-3.5 text-ahead" />}
                      {r.flow === "outflow" && <ArrowDownRight className="h-3.5 w-3.5 text-behind" />}
                      {r.lineItem}
                    </span>
                  </td>
                  <td className={cn("px-4 py-2 text-right", (r.amount ?? 0) < 0 && "text-behind")}>{fmt(r.amount)}</td>
                  <td className="px-4 py-2 text-right text-muted-foreground">{pctFmt(r.pct)}</td>
                  <td className={cn("px-4 py-2 text-right text-muted-foreground", (r.amountLy ?? 0) < 0 && "text-behind")}>{fmt(r.amountLy)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CashFlow() {
  const fin = useFinance();
  const d = useDashboard();

  const [hotel, setHotel] = useState<HotelCode>(() => (d.property !== "ALL" ? d.property : "BKS"));

  const viewing = d.selectedPeriod && fin.periods.includes(d.selectedPeriod) ? d.selectedPeriod : fin.latestPeriod;

  const q = useQuery({
    queryKey: ["cf", viewing],
    queryFn: () => fetchCashFlow(viewing!),
    enabled: Boolean(fin.live && viewing),
    staleTime: 5 * 60_000,
  });

  const nameOf = (c: HotelCode) => fin.hotels.find((h) => h.code === c)?.name ?? c;

  const rows = (q.data?.lines ?? []).filter((l) => l.hotel === hotel);

  const net = flowOf(rows, "net");
  const beginning = flowOf(rows, "beginning");
  const ending = flowOf(rows, "ending");
  const operating = flowOf(rows, "activity", "OPERATING");
  const diff = beginning != null && net != null && ending != null ? beginning + net - ending : null;
  const reconciles = diff != null && Math.abs(diff) < 2;

  const kpis = [
    { label: "Net cash flow", v: net, signed: true },
    { label: "Operating activities", v: operating, signed: true },
    { label: "Cash, beginning", v: beginning, signed: false },
    { label: "Cash, ending", v: ending, signed: false },
  ];

  return (
    <>
      <PageHeader
        eyebrow={`Cash Flow · ${fin.currentPeriod}`}
        title="Statement of cash flows"
        subtitle="Cash in and out across operating, investment and funding activities — the net movement for the month and how the cash balance rolled from opening to closing. Pick a property below; change the month from the bar above."
      />

      {!fin.live ? (
        <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
          The cash flow statement reads the live database. It isn't available in sample mode — sign in to the deployed dashboard to view it.
        </div>
      ) : (
        <>
          <div className="mb-6 flex flex-wrap items-center gap-3">
            <Tabs value={hotel} onValueChange={(v) => setHotel(v as HotelCode)}>
              <TabsList>
                {CODES.map((c) => (
                  <TabsTrigger key={c} value={c}>{c} · {nameOf(c).replace("Blue Karma ", "")}</TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>

          {q.isLoading ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border bg-card p-12 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading the cash flow statement…
            </div>
          ) : q.error ? (
            <div className="rounded-xl border border-behind/40 bg-card p-6 text-sm text-behind">
              Couldn't load the cash flow: {String((q.error as Error).message ?? q.error)}
            </div>
          ) : rows.length === 0 ? (
            <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
              No cash flow stored for {nameOf(hotel)} in {fin.currentPeriod}. The scraper posts it from the “CASH FLOW” tab; once a month lands, it appears here.
            </div>
          ) : (
            <>
              <div className="fade-up mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {kpis.map((k) => (
                  <div key={k.label} className="rounded-xl border bg-card p-4 shadow-soft">
                    <p className="eyebrow mb-1">{k.label}</p>
                    <p className={cn("font-serif text-2xl", k.signed && (k.v ?? 0) < 0 ? "text-behind" : "text-foreground")}>
                      {k.v != null ? fmt(k.v) : "—"}
                    </p>
                  </div>
                ))}
              </div>

              <div className={cn(
                "fade-up mb-6 flex items-center gap-2 rounded-xl border p-3 text-sm",
                reconciles ? "border-ahead/40 text-ahead" : "border-watch/50 text-watch",
              )}>
                {reconciles ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                {reconciles
                  ? `Reconciles · beginning ${fmt(beginning)} + net ${fmt(net)} = ending ${fmt(ending)}`
                  : diff != null
                    ? `Doesn't reconcile — off by ${fmt(diff)} (beginning ${fmt(beginning)} + net ${fmt(net)} vs ending ${fmt(ending)})`
                    : "Reconciliation unavailable (missing net or balance lines)"}
              </div>

              <Statement rows={rows} />
            </>
          )}
        </>
      )}
    </>
  );
}
