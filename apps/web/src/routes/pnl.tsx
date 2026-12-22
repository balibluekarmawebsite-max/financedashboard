import { Fragment, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download, Loader2, TableProperties } from "lucide-react";
import { toast } from "sonner";
import { idr } from "@/lib/finance-format";
import { useFinance, type HotelCode } from "@/components/fin/finance-data";
import { useDashboard } from "@/components/fin/dashboard-context";
import { fetchPnl, deptRank, type PnlLine } from "@/data/live-pnl";
import { exportHotelMonthXlsx } from "@/lib/pnl-export";
import { PageHeader } from "@/components/fin/panel";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/pnl")({
  component: FullPnl,
});

const CODES: HotelCode[] = ["BKS", "BKU", "BKV"];

/** Statement figure: grouped thousands; keep up to 2 decimals for small values. */
function cell(v: number | null): string {
  if (v == null) return "—";
  return Math.abs(v) >= 1000
    ? Math.round(v).toLocaleString("en-US")
    : v.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

const VALUE_COLS: { key: keyof PnlLine; label: string }[] = [
  { key: "actual", label: "Actual" },
  { key: "budget", label: "Budget" },
  { key: "variance", label: "Variance" },
  { key: "lastMonth", label: "Last month" },
  { key: "lastYear", label: "Last year" },
  { key: "ytdActual", label: "YTD actual" },
  { key: "ytdBudget", label: "YTD budget" },
];

function DepartmentTable({ dept, rows }: { dept: string; rows: PnlLine[] }) {
  // Raw sheets within a department, in source order; section subheaders inside.
  rows = [...rows].sort((a, b) => a.sheet.localeCompare(b.sheet) || a.rowIndex - b.rowIndex);
  let lastKey = ""; // "sheet|section" so a section re-prints when the sheet changes
  return (
    <details open className="fade-up overflow-hidden rounded-xl border bg-card shadow-soft">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3.5 hover:bg-muted/40">
        <span className="font-serif text-xl text-foreground">{dept}</span>
        <span className="text-xs text-muted-foreground">{rows.length} lines</span>
      </summary>
      <div className="overflow-x-auto border-t">
        <table className="w-full min-w-[1040px] text-sm tabular-nums">
          <thead className="bg-primary text-primary-foreground">
            <tr className="text-left">
              <th className="min-w-[240px] px-4 py-2.5 text-[11px] font-medium uppercase tracking-wider">Line item</th>
              {VALUE_COLS.map((c) => (
                <th key={c.key} className="px-4 py-2.5 text-right text-[11px] font-medium uppercase tracking-wider">{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const key = `${r.sheet}|${r.section ?? ""}`;
              const header = r.section && key !== lastKey ? r.section : null;
              lastKey = key;
              return (
                <Fragment key={`${r.sheet}-${r.rowIndex}-${i}`}>
                  {header && (
                    <tr className="bg-muted/50">
                      <td colSpan={VALUE_COLS.length + 1} className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {header}
                      </td>
                    </tr>
                  )}
                  <tr className="border-t">
                    <td className="px-4 py-2 text-foreground">{r.lineItem}</td>
                    {VALUE_COLS.map((c) => {
                      const v = r[c.key] as number | null;
                      return (
                        <td key={c.key} className={cn("px-4 py-2 text-right", v != null && v < 0 && "text-behind")}>
                          {cell(v)}
                        </td>
                      );
                    })}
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

function FullPnl() {
  const fin = useFinance();
  const d = useDashboard();

  const [hotel, setHotel] = useState<HotelCode>(() => (d.property !== "ALL" ? d.property : "BKS"));
  const [downloading, setDownloading] = useState(false);

  const viewing = d.selectedPeriod && fin.periods.includes(d.selectedPeriod) ? d.selectedPeriod : fin.latestPeriod;

  const q = useQuery({
    queryKey: ["pnl", viewing],
    queryFn: () => fetchPnl(viewing!),
    enabled: Boolean(fin.live && viewing),
    staleTime: 5 * 60_000,
  });

  const nameOf = (c: HotelCode) => fin.hotels.find((h) => h.code === c)?.name ?? c;

  // Headline numbers from the reliable 13-metric data (not re-summed from line items).
  const s = fin.scope(hotel, viewing ?? undefined).actual;
  const kpis = [
    { label: "Total revenue", v: s.revenue },
    { label: "GOP", v: s.gop },
    { label: "EBITDA", v: s.ebitda },
    { label: "Owner profit", v: s.ownerProfit },
  ];

  const lines = (q.data?.lines ?? []).filter((l) => l.hotel === hotel);
  const byDept = new Map<string, PnlLine[]>();
  for (const l of lines) {
    const arr = byDept.get(l.department);
    if (arr) arr.push(l);
    else byDept.set(l.department, [l]);
  }
  const depts = [...byDept.entries()].sort(
    (a, b) => deptRank(a[0]) - deptRank(b[0]) || a[0].localeCompare(b[0]),
  );

  async function handleDownload() {
    if (!viewing || lines.length === 0) return;
    setDownloading(true);
    try {
      await exportHotelMonthXlsx(hotel, nameOf(hotel), viewing, fin.currentPeriod, lines);
      toast.success(`Downloaded ${hotel} · ${fin.currentPeriod}`);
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
        eyebrow={`Full P&L · ${fin.currentPeriod}`}
        title="Complete profit & loss"
        subtitle="Every line of every department, exactly as captured from the monthly workbook — with actual, budget, variance, last month, last year and year-to-date. Pick a property below; change the month from the bar above."
        action={
          <Button size="sm" onClick={handleDownload} disabled={!canDownload || downloading}>
            {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Excel
          </Button>
        }
      />

      {!fin.live ? (
        <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
          The full P&L reads the live database. It isn't available in sample mode — sign in to the deployed dashboard to view it.
        </div>
      ) : (
        <>
          <Tabs value={hotel} onValueChange={(v) => setHotel(v as HotelCode)} className="mb-6">
            <TabsList>
              {CODES.map((c) => (
                <TabsTrigger key={c} value={c}>{c} · {nameOf(c).replace("Blue Karma ", "")}</TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          <div className="fade-up mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {kpis.map((k) => (
              <div key={k.label} className="rounded-xl border bg-card p-4 shadow-soft">
                <p className="eyebrow mb-1">{k.label}</p>
                <p className="font-serif text-2xl text-foreground">{k.v ? idr(k.v) : "—"}</p>
              </div>
            ))}
          </div>

          {q.isLoading ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border bg-card p-12 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading the full statement…
            </div>
          ) : q.error ? (
            <div className="rounded-xl border border-behind/40 bg-card p-6 text-sm text-behind">
              Couldn't load the statement: {String((q.error as Error).message ?? q.error)}
            </div>
          ) : lines.length === 0 ? (
            <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
              No line items stored for {nameOf(hotel)} in {fin.currentPeriod}.
            </div>
          ) : (
            <div className="space-y-5">
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <TableProperties className="h-3.5 w-3.5" />
                {lines.length.toLocaleString("en-US")} line items across {depts.length} departments · figures in IDR unless the line says otherwise
              </p>
              {depts.map(([dept, rows]) => (
                <DepartmentTable key={dept} dept={dept} rows={rows} />
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
