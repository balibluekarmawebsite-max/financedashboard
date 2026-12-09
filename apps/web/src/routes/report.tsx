import { Fragment } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Download, FileSpreadsheet, Pin } from "lucide-react";
import { toast } from "sonner";
import { hotels, latest, portfolio, currentPeriod, type MetricKey } from "@/data/finance";
import { idr, pct, num, signedPct, variance } from "@/lib/finance-format";
import { PageHeader } from "@/components/fin/panel";
import { StatusIcon, statusText } from "@/components/fin/status";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/report")({
  component: Report,
});

type Row = { key: MetricKey; label: string; fmt: (v: number) => string; hib?: boolean };
const sections: { n: string; title: string; rows: Row[] }[] = [
  { n: "02", title: "Rooms", rows: [{ key: "roomsSold", label: "Rooms sold", fmt: num }, { key: "occupancy", label: "Occupancy", fmt: (v) => pct(v) }, { key: "adr", label: "ADR (gross)", fmt: idr }, { key: "revpar", label: "RevPAR", fmt: idr }] },
  { n: "03", title: "Revenue", rows: [{ key: "revenue", label: "Total revenue", fmt: idr }, { key: "roomRevenue", label: "Room revenue", fmt: idr }, { key: "fnbRevenue", label: "F&B revenue", fmt: idr }, { key: "spaRevenue", label: "Spa revenue", fmt: idr }] },
  { n: "04", title: "F&B & Spa Operations", rows: [{ key: "covers", label: "F&B covers", fmt: num }, { key: "spaCapture", label: "Spa capture rate", fmt: (v) => pct(v) }] },
  { n: "06", title: "Cost Management", rows: [{ key: "costOfSales", label: "Cost of sales", fmt: (v) => pct(v), hib: false }, { key: "payrollPct", label: "Payroll %", fmt: (v) => pct(v), hib: false }] },
  { n: "07", title: "Profitability", rows: [{ key: "gop", label: "GOP", fmt: idr }, { key: "ebitda", label: "EBITDA", fmt: idr }, { key: "ownerProfit", label: "Owner profit", fmt: idr }] },
];

function Report() {
  const p = portfolio();
  const exportIt = (k: string) => toast(`${k} export will be available once the report service is connected.`);
  return (
    <>
      <PageHeader eyebrow={`Performance Report · ${currentPeriod}`} title="Monthly performance" subtitle="Each metric compared to BP 2027 budget and last year, with a portfolio total."
        action={<div className="flex gap-2"><Button variant="outline" size="sm" onClick={() => exportIt("Excel")}><FileSpreadsheet className="h-4 w-4" />Excel</Button><Button size="sm" onClick={() => exportIt("PDF")}><Download className="h-4 w-4" />PDF</Button></div>} />

      <aside className="fade-up mb-10 rounded-xl border border-gold/40 bg-gold-soft/40 p-5">
        <p className="eyebrow mb-2 flex items-center gap-1.5 text-gold"><Pin className="h-3 w-3" />Manager's note · pinned</p>
        <p className="font-serif text-xl leading-snug">"BKDU F&amp;B cost spike reflects the one-off wedding season stock-up; expect normalisation in December. BKV OTA mix is being shifted to direct through the new booking engine."</p>
        <p className="mt-2 text-xs text-muted-foreground">— Putu Agnes Andika, 05 Dec 2026</p>
      </aside>

      <article className="mx-auto max-w-5xl space-y-14">
        {sections.map((sec) => {
          const ranked = sec.rows.map((r) => ({ r, v: variance(p.actual[r.key], p.budget[r.key], r.hib ?? true) })).sort((a, b) => (b.v.status === "ahead" ? 1 : 0) - (a.v.status === "ahead" ? 1 : 0) || b.v.delta - a.v.delta);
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
                      <Fragment key={r.key}>
                        {hotels.map((h, i) => {
                          const l = latest(h.code); const v = variance(l.actual[r.key], l.budget[r.key], r.hib ?? true);
                          return (
                            <tr key={r.key + h.code} className="border-t">
                              <td className="px-4 py-2.5 font-medium">{i === 0 ? r.label : ""}</td>
                              <td className="px-4 py-2.5 text-muted-foreground">{h.code}</td>
                              <td className="px-4 py-2.5 text-right">{r.fmt(l.actual[r.key])}</td>
                              <td className="px-4 py-2.5 text-right text-muted-foreground">{r.fmt(l.budget[r.key])}</td>
                              <td className={cn("px-4 py-2.5 text-right font-medium", statusText[v.status])}><span className="inline-flex items-center gap-1"><StatusIcon status={v.status} />{signedPct(v.delta)}</span></td>
                              <td className="px-4 py-2.5 text-right text-muted-foreground">{r.fmt(l.lastYear[r.key])}</td>
                            </tr>
                          );
                        })}
                        <tr key={r.key + "p"} className="border-t bg-muted/60 font-medium">
                          <td className="px-4 py-2.5" />
                          <td className="px-4 py-2.5 font-serif text-base">Portfolio</td>
                          <td className="px-4 py-2.5 text-right">{r.fmt(p.actual[r.key])}</td>
                          <td className="px-4 py-2.5 text-right">{r.fmt(p.budget[r.key])}</td>
                          <td className={cn("px-4 py-2.5 text-right", statusText[variance(p.actual[r.key], p.budget[r.key], r.hib ?? true).status])}>{signedPct(variance(p.actual[r.key], p.budget[r.key], r.hib ?? true).delta)}</td>
                          <td className="px-4 py-2.5 text-right">{r.fmt(p.lastYear[r.key])}</td>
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
          <div className="mb-3 flex items-baseline gap-4"><span className="font-serif text-3xl text-gold">08</span><h2 className="text-3xl font-medium">Scoring methodology</h2></div>
          <p className="text-sm text-muted-foreground">Each property is graded A–F on four weighted dimensions from vs-budget and vs-last-year performance: Revenue 30%, Profit 35%, Operations 20%, Efficiency 15%. The weighted composite gives the score used for ranking.</p>
        </section>
      </article>
    </>
  );
}
