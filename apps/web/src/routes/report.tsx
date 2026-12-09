import { Fragment } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Download, FileSpreadsheet, Pin } from "lucide-react";
import { toast } from "sonner";
import { idr, pct, num, signedPct, variance } from "@/lib/finance-format";
import { useFinance } from "@/components/fin/finance-data";
import { costPct, payrollPct, type LiveMetrics } from "@/data/live-finance";
import { PageHeader } from "@/components/fin/panel";
import { StatusIcon, statusText } from "@/components/fin/status";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/report")({
  component: Report,
});

type M = Partial<LiveMetrics>;
type Row = { label: string; fmt: (v: number) => string; hib?: boolean; get: (m: M) => number | null };
const field = (k: keyof LiveMetrics) => (m: M) => (m[k] ?? null) as number | null;

const sections: { n: string; title: string; rows: Row[] }[] = [
  { n: "02", title: "Rooms", rows: [
    { label: "Rooms sold", fmt: num, get: field("roomsSold") },
    { label: "Occupancy", fmt: (v) => pct(v), get: field("occupancy") },
    { label: "ADR (gross)", fmt: idr, get: field("adr") },
    { label: "RevPAR", fmt: idr, get: field("revpar") },
  ] },
  { n: "03", title: "Revenue", rows: [
    { label: "Total revenue", fmt: idr, get: field("revenue") },
    { label: "Room revenue", fmt: idr, get: field("roomRevenue") },
    { label: "F&B revenue", fmt: idr, get: field("fnbRevenue") },
    { label: "Spa revenue", fmt: idr, get: field("spaRevenue") },
  ] },
  { n: "04", title: "Cost Management", rows: [
    { label: "Cost of sales %", fmt: (v) => pct(v), hib: false, get: costPct },
    { label: "Payroll %", fmt: (v) => pct(v), hib: false, get: payrollPct },
  ] },
  { n: "05", title: "Profitability", rows: [
    { label: "GOP", fmt: idr, get: field("gop") },
    { label: "EBITDA", fmt: idr, get: field("ebitda") },
    { label: "Owner profit", fmt: idr, get: field("ownerProfit") },
  ] },
];

const show = (r: Row, m: M) => { const v = r.get(m); return v == null ? "—" : r.fmt(v); };

function Report() {
  const fin = useFinance();
  const p = fin.scope("ALL");
  const port = { actual: p.actual, budget: p.budget, lastYear: p.lastYear };

  // Data-driven headline: the portfolio ADR gap vs budget — the dataset's core pattern.
  const adrV = variance(port.actual.adr ?? 0, port.budget.adr ?? port.actual.adr ?? 0);
  const occV = variance(port.actual.occupancy ?? 0, port.budget.occupancy ?? port.actual.occupancy ?? 0);

  const exportIt = (k: string) => toast(`${k} export will be available once the report service is connected.`);
  return (
    <>
      <PageHeader eyebrow={`Performance Report · ${fin.currentPeriod}`} title="Monthly performance" subtitle="Each metric compared to budget and last year, with a portfolio total."
        action={<div className="flex gap-2"><Button variant="outline" size="sm" onClick={() => exportIt("Excel")}><FileSpreadsheet className="h-4 w-4" />Excel</Button><Button size="sm" onClick={() => exportIt("PDF")}><Download className="h-4 w-4" />PDF</Button></div>} />

      <aside className="fade-up mb-10 rounded-xl border border-gold/40 bg-gold-soft/40 p-5">
        <p className="eyebrow mb-2 flex items-center gap-1.5 text-gold"><Pin className="h-3 w-3" />Headline</p>
        <p className="font-serif text-xl leading-snug">Average daily rate is running {signedPct(adrV.delta)} against plan while occupancy holds ({signedPct(occV.delta)}). The gap between a held occupancy and an under-plan rate is the portfolio's main profit lever this period.</p>
        <p className="mt-2 text-xs text-muted-foreground">Derived from live actuals · {fin.currentPeriod}</p>
      </aside>

      <article className="mx-auto max-w-5xl space-y-14">
        {sections.map((sec) => {
          const ranked = sec.rows
            .map((r) => ({ r, v: variance(r.get(port.actual) ?? 0, r.get(port.budget) ?? r.get(port.actual) ?? 0, r.hib ?? true) }))
            .sort((a, b) => (b.v.status === "ahead" ? 1 : 0) - (a.v.status === "ahead" ? 1 : 0) || b.v.delta - a.v.delta);
          const beat = ranked[0]!, gap = ranked[ranked.length - 1]!;
          return (
            <section key={sec.n} className="fade-up">
              <div className="mb-4 flex items-baseline gap-4">
                <span className="font-serif text-3xl text-gold">{sec.n}</span>
                <h2 className="text-3xl font-medium">{sec.title}</h2>
              </div>
              <div className="overflow-x-auto rounded-xl border bg-card shadow-soft">
                <table className="w-full min-w-[760px] text-sm">
                  <thead className="bg-primary text-primary-foreground">
                    <tr className="text-left">
                      <th className="px-4 py-3 text-[11px] font-medium uppercase tracking-wider">Metric</th>
                      <th className="px-4 py-3 text-[11px] font-medium uppercase tracking-wider">Property</th>
                      <th className="px-4 py-3 text-right text-[11px] font-medium uppercase tracking-wider">This month</th>
                      <th className="px-4 py-3 text-right text-[11px] font-medium uppercase tracking-wider">Budget</th>
                      <th className="px-4 py-3 text-right text-[11px] font-medium uppercase tracking-wider">vs Budget</th>
                      <th className="px-4 py-3 text-right text-[11px] font-medium uppercase tracking-wider">Last year</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sec.rows.map((r) => (
                      <Fragment key={r.label}>
                        {fin.hotels.map((h, i) => {
                          const l = fin.scope(h.code);
                          const av = r.get(l.actual);
                          const bv = r.get(l.budget);
                          const v = variance(av ?? 0, bv ?? av ?? 0, r.hib ?? true);
                          return (
                            <tr key={r.label + h.code} className="border-t">
                              <td className="px-4 py-2.5 font-medium">{i === 0 ? r.label : ""}</td>
                              <td className="px-4 py-2.5 text-muted-foreground">{h.code}</td>
                              <td className="px-4 py-2.5 text-right">{show(r, l.actual)}</td>
                              <td className="px-4 py-2.5 text-right text-muted-foreground">{show(r, l.budget)}</td>
                              <td className={cn("px-4 py-2.5 text-right font-medium", statusText[v.status])}><span className="inline-flex items-center gap-1"><StatusIcon status={v.status} />{bv == null ? "—" : signedPct(v.delta)}</span></td>
                              <td className="px-4 py-2.5 text-right text-muted-foreground">{show(r, l.lastYear)}</td>
                            </tr>
                          );
                        })}
                        <tr key={r.label + "p"} className="border-t bg-muted/60 font-medium">
                          <td className="px-4 py-2.5" />
                          <td className="px-4 py-2.5 font-serif text-base">Portfolio</td>
                          <td className="px-4 py-2.5 text-right">{show(r, port.actual)}</td>
                          <td className="px-4 py-2.5 text-right">{show(r, port.budget)}</td>
                          <td className={cn("px-4 py-2.5 text-right", statusText[variance(r.get(port.actual) ?? 0, r.get(port.budget) ?? r.get(port.actual) ?? 0, r.hib ?? true).status])}>{r.get(port.budget) == null ? "—" : signedPct(variance(r.get(port.actual) ?? 0, r.get(port.budget) ?? 0, r.hib ?? true).delta)}</td>
                          <td className="px-4 py-2.5 text-right">{show(r, port.lastYear)}</td>
                        </tr>
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <p className="rounded-lg border-l-2 border-ahead bg-card p-3 text-sm"><span className="eyebrow block">Biggest beat</span>{beat.r.label} at {signedPct(beat.v.delta)} vs budget.</p>
                <p className="rounded-lg border-l-2 border-behind bg-card p-3 text-sm"><span className="eyebrow block">Biggest gap</span>{gap.r.label} at {signedPct(gap.v.delta)} vs budget.</p>
              </div>
            </section>
          );
        })}
        <section className="rounded-xl border bg-card p-6">
          <div className="mb-3 flex items-baseline gap-4"><span className="font-serif text-3xl text-gold">06</span><h2 className="text-3xl font-medium">How to read this</h2></div>
          <p className="text-sm text-muted-foreground">Every figure is an actual from the ingested monthly P&L. "vs Budget" compares it to the stored budget for the same month; "Last year" is this property's own actual for the same month a year earlier — never the spreadsheet's "Last Year" column, which can be stale. A dash means the figure was not present in that month's file.</p>
        </section>
      </article>
    </>
  );
}
