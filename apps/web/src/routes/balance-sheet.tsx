import { Fragment, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Download, Loader2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { useFinance, type HotelCode } from "@/components/fin/finance-data";
import { useDashboard } from "@/components/fin/dashboard-context";
import { fetchBalanceSheet, scheduleRank, type BsLine, type BsSchedule } from "@/data/live-bs";
import { exportBalanceSheetXlsx } from "@/lib/bs-export";
import { PageHeader } from "@/components/fin/panel";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/balance-sheet")({
  component: BalanceSheet,
});

const CODES: HotelCode[] = ["BKS", "BKU", "BKV"];
type Currency = "IDR" | "USD";

function fmt(v: number | null): string {
  if (v == null) return "—";
  return Math.abs(v) >= 1000
    ? Math.round(v).toLocaleString("en-US")
    : v.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function findTotal(rows: BsLine[], startsWith: string): number | null {
  const m = rows.find((r) => r.lineItem.trim().toUpperCase().startsWith(startsWith));
  return m ? m.thisMonth : null;
}

/** One side of the statement (Assets, or Liabilities & Capital). */
function StatementSide({ title, rows }: { title: string; rows: BsLine[] }) {
  rows = [...rows].sort((a, b) => a.rowIndex - b.rowIndex);
  let lastSection = "";
  return (
    <div className="fade-up overflow-hidden rounded-xl border bg-card shadow-soft">
      <div className="bg-primary px-5 py-3 text-primary-foreground">
        <span className="font-serif text-lg">{title}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[460px] text-sm tabular-nums">
          <thead>
            <tr className="border-b text-left text-[11px] uppercase tracking-wider text-muted-foreground">
              <th className="px-4 py-2 font-medium">Description</th>
              <th className="px-4 py-2 text-right font-medium">This month</th>
              <th className="px-4 py-2 text-right font-medium">Last month</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const header = r.section && r.section !== lastSection ? r.section : null;
              lastSection = r.section ?? lastSection;
              return (
                <Fragment key={`${r.rowIndex}-${i}`}>
                  {header && (
                    <tr className="bg-muted/50">
                      <td colSpan={3} className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {header}
                      </td>
                    </tr>
                  )}
                  <tr className={cn("border-t", r.isTotal && "bg-muted/20 font-semibold")}>
                    <td className="px-4 py-2 text-foreground">
                      {r.lineItem}
                      {r.schRef && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{r.schRef}</span>}
                    </td>
                    <td className={cn("px-4 py-2 text-right", (r.thisMonth ?? 0) < 0 && "text-behind")}>{fmt(r.thisMonth)}</td>
                    <td className={cn("px-4 py-2 text-right text-muted-foreground", (r.lastMonth ?? 0) < 0 && "text-behind")}>{fmt(r.lastMonth)}</td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ScheduleCard({ sched, rows }: { sched: string; rows: BsSchedule[] }) {
  rows = [...rows].sort((a, b) => a.rowIndex - b.rowIndex);
  const title = rows.find((r) => r.scheduleTitle)?.scheduleTitle ?? sched;
  let lastSection = "";
  return (
    <details className="overflow-hidden rounded-xl border bg-card shadow-soft">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 hover:bg-muted/40">
        <span className="text-sm text-foreground"><span className="font-semibold">{sched}</span> · {title}</span>
        <span className="text-xs text-muted-foreground">{rows.length} lines</span>
      </summary>
      <div className="overflow-x-auto border-t">
        <table className="w-full min-w-[460px] text-sm tabular-nums">
          <tbody>
            {rows.map((r, i) => {
              const header = r.section && r.section !== lastSection ? r.section : null;
              lastSection = r.section ?? lastSection;
              return (
                <Fragment key={`${r.rowIndex}-${i}`}>
                  {header && (
                    <tr className="bg-muted/40">
                      <td colSpan={3} className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{header}</td>
                    </tr>
                  )}
                  <tr className={cn("border-t", r.isTotal && "font-semibold")}>
                    <td className="px-4 py-1.5 text-foreground">{r.lineItem}</td>
                    <td className={cn("px-4 py-1.5 text-right", (r.currentMonth ?? 0) < 0 && "text-behind")}>{fmt(r.currentMonth)}</td>
                    <td className={cn("px-4 py-1.5 text-right text-muted-foreground", (r.lastMonth ?? 0) < 0 && "text-behind")}>{fmt(r.lastMonth)}</td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function BalanceSheet() {
  const fin = useFinance();
  const d = useDashboard();

  const [hotel, setHotel] = useState<HotelCode>(() => (d.property !== "ALL" ? d.property : "BKS"));
  const [ccy, setCcy] = useState<Currency>("IDR");
  const [downloading, setDownloading] = useState(false);

  const viewing = d.selectedPeriod && fin.periods.includes(d.selectedPeriod) ? d.selectedPeriod : fin.latestPeriod;

  const q = useQuery({
    queryKey: ["bs", viewing],
    queryFn: () => fetchBalanceSheet(viewing!),
    enabled: Boolean(fin.live && viewing),
    staleTime: 5 * 60_000,
  });

  const nameOf = (c: HotelCode) => fin.hotels.find((h) => h.code === c)?.name ?? c;

  const lines = (q.data?.lines ?? []).filter((l) => l.hotel === hotel && l.currency === ccy);
  const schedules = (q.data?.schedules ?? []).filter((s) => s.hotel === hotel);
  const assets = lines.filter((l) => l.side === "asset");
  const liabilities = lines.filter((l) => l.side === "liability");

  const totalAssets = findTotal(assets, "TOTAL ASSETS");
  const totalLiabCap = findTotal(liabilities, "TOTAL LIABILITIES & CAPITAL");
  const diff = totalAssets != null && totalLiabCap != null ? totalAssets - totalLiabCap : null;
  const balanced = diff != null && Math.abs(diff) < 1;

  const kpis = [
    { label: "Total assets", v: totalAssets },
    { label: "Current assets", v: findTotal(assets, "TOTAL CURRENT ASSETS") },
    { label: "Current liabilities", v: findTotal(liabilities, "TOTAL CURRENT LIABILITIES") },
    { label: "Retained earning", v: findTotal(liabilities, "TOTAL RETAINED EARNING") },
  ];

  const bySchedule = new Map<string, BsSchedule[]>();
  for (const s of schedules) {
    const arr = bySchedule.get(s.schedule);
    if (arr) arr.push(s);
    else bySchedule.set(s.schedule, [s]);
  }
  const scheds = [...bySchedule.entries()].sort((a, b) => scheduleRank(a[0]) - scheduleRank(b[0]));

  async function handleDownload() {
    if (!viewing || !q.data) return;
    setDownloading(true);
    try {
      await exportBalanceSheetXlsx(
        hotel, nameOf(hotel), viewing, fin.currentPeriod,
        q.data.lines.filter((l) => l.hotel === hotel),
        q.data.schedules.filter((s) => s.hotel === hotel),
        q.data.accounts.filter((a) => a.hotel === hotel),
      );
      toast.success(`Downloaded ${hotel} balance sheet · ${fin.currentPeriod}`);
    } catch (e) {
      toast.error(`Export failed: ${String((e as Error).message ?? e)}`);
    } finally {
      setDownloading(false);
    }
  }

  const canDownload = fin.live && !q.isLoading && lines.length > 0;

  return (
    <>
      <PageHeader
        eyebrow={`Balance Sheet · ${fin.currentPeriod}`}
        title="Statement of financial position"
        subtitle="Assets, liabilities and capital as captured from the monthly workbook — this month vs last month, with the 23 supporting schedules and a balance check. Pick a property below; change the month from the bar above."
        action={
          <Button size="sm" onClick={handleDownload} disabled={!canDownload || downloading}>
            {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Excel
          </Button>
        }
      />

      {!fin.live ? (
        <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
          The balance sheet reads the live database. It isn't available in sample mode — sign in to the deployed dashboard to view it.
        </div>
      ) : (
        <>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <Tabs value={hotel} onValueChange={(v) => setHotel(v as HotelCode)}>
              <TabsList>
                {CODES.map((c) => (
                  <TabsTrigger key={c} value={c}>{c} · {nameOf(c).replace("Blue Karma ", "")}</TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            <Tabs value={ccy} onValueChange={(v) => setCcy(v as Currency)}>
              <TabsList>
                <TabsTrigger value="IDR">IDR</TabsTrigger>
                <TabsTrigger value="USD">USD</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          {q.isLoading ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border bg-card p-12 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading the balance sheet…
            </div>
          ) : q.error ? (
            <div className="rounded-xl border border-behind/40 bg-card p-6 text-sm text-behind">
              Couldn't load the balance sheet: {String((q.error as Error).message ?? q.error)}
            </div>
          ) : lines.length === 0 ? (
            <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
              No balance sheet stored for {nameOf(hotel)} in {fin.currentPeriod}. Load it with the balance-sheet parser, then refresh.
            </div>
          ) : (
            <>
              <div className="fade-up mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {kpis.map((k) => (
                  <div key={k.label} className="rounded-xl border bg-card p-4 shadow-soft">
                    <p className="eyebrow mb-1">{k.label}</p>
                    <p className="font-serif text-2xl text-foreground">{k.v != null ? fmt(k.v) : "—"}</p>
                  </div>
                ))}
              </div>

              <div className={cn(
                "fade-up mb-6 flex items-center gap-2 rounded-xl border p-3 text-sm",
                balanced ? "border-ahead/40 text-ahead" : "border-watch/50 text-watch",
              )}>
                {balanced ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                {balanced
                  ? `Balanced · Total assets = Total liabilities & capital = ${fmt(totalAssets)} ${ccy}`
                  : `Out of balance by ${fmt(diff)} ${ccy} — assets ${fmt(totalAssets)} vs liabilities & capital ${fmt(totalLiabCap)}`}
              </div>

              <div className="grid gap-5 lg:grid-cols-2">
                <StatementSide title="Assets" rows={assets} />
                <StatementSide title="Liabilities & Capital" rows={liabilities} />
              </div>

              {scheds.length > 0 && (
                <div className="mt-8">
                  <p className="eyebrow mb-3">Supporting schedules · {scheds.length}</p>
                  <div className="space-y-2.5">
                    {scheds.map(([id, rows]) => (
                      <ScheduleCard key={id} sched={id} rows={rows} />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
