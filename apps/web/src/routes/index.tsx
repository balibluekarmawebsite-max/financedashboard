import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { AlertTriangle, ArrowRight, Database, Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { idr, idrCompact, pct, signedPct, variance } from "@/lib/finance-format";
import { useDashboard } from "@/components/fin/dashboard-context";
import { useFinance, type LiveField } from "@/components/fin/finance-data";
import { KpiCard, type Kpi } from "@/components/fin/kpi-card";
import { Drilldown, type DrillTarget } from "@/components/fin/drilldown";
import { Panel, PageHeader } from "@/components/fin/panel";
import { StatusIcon, StatusPill, statusBg, statusText } from "@/components/fin/status";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  component: Portfolio,
});

const tooltipStyle = { background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 };

function Portfolio() {
  const { property, analyst } = useDashboard();
  const fin = useFinance();
  const s = fin.scope(property);
  const [drill, setDrill] = useState<DrillTarget | null>(null);

  const num = (f: LiveField) => s.actual[f] ?? 0;
  const bud = (f: LiveField) => s.budget[f] ?? num(f);
  const ly = (f: LiveField) => s.lastYear[f] ?? num(f);

  const mk = (id: LiveField, label: string, fmt: (v: number) => string, higherIsBetter = true): Kpi & { fmt: (v: number) => string } => {
    const t = s.trend(id);
    return { id, label, value: fmt(num(id)), actual: num(id), budget: bud(id), lastYear: ly(id), trend: t.map((r) => r.actual ?? 0), higherIsBetter, fmt };
  };
  const kpis = [
    mk("revenue", "Total Revenue", idr),
    mk("gop", "Gross Operating Profit", idr),
    mk("ownerProfit", "Nett Owner Profit", idr),
    mk("occupancy", "Avg Occupancy", (v) => pct(v)),
    mk("adr", "Average Daily Rate", idr),
    mk("ebitda", "EBITDA", idr),
  ];
  const open = (k: Kpi & { fmt: (v: number) => string }) =>
    setDrill({ kpi: k, budgetTrend: s.trend(k.id as LiveField).map((r) => r.budget ?? 0), format: k.fmt });

  const op = variance(num("ownerProfit"), bud("ownerProfit"));
  const opLy = variance(num("ownerProfit"), ly("ownerProfit"));

  // Per-hotel real variances (drives exceptions, drivers, trust, rate panel).
  const per = fin.hotels.map((h) => {
    const sc = fin.scope(h.code);
    const opV = variance(sc.actual.ownerProfit ?? 0, sc.budget.ownerProfit ?? sc.actual.ownerProfit ?? 0);
    const lyV = sc.lastYear.ownerProfit != null ? variance(sc.actual.ownerProfit ?? 0, sc.lastYear.ownerProfit) : null;
    const adrV = variance(sc.actual.adr ?? 0, sc.budget.adr ?? sc.actual.adr ?? 0);
    const occV = variance(sc.actual.occupancy ?? 0, sc.budget.occupancy ?? sc.actual.occupancy ?? 0);
    return { h, sc, opV, lyV, adrV, occV };
  });
  const ranked = [...per].sort((a, b) => a.opV.delta - b.opV.delta);
  const low = ranked[0]!;
  const best = ranked[ranked.length - 1]!;

  // Real exceptions: the two worst properties by owner-profit vs budget.
  const exceptions = ranked.slice(0, 2).map((r) => ({
    t: `${r.h.code} owner profit ${signedPct(r.opV.delta)} vs budget`,
    d: `ADR ${signedPct(r.adrV.delta)} vs plan${r.lyV ? `, ${signedPct(r.lyV.delta)} YoY` : ""}.`,
    s: r.opV.status,
  }));
  // Portfolio-level rate exception — the dataset's core pattern.
  const portAdr = variance(num("adr"), bud("adr"));
  if (portAdr.status !== "ahead") {
    exceptions.push({
      t: "Rate (ADR) running under plan across the portfolio",
      d: `Average daily rate ${signedPct(portAdr.delta)} vs budget while occupancy holds (${signedPct(variance(num("occupancy"), bud("occupancy")).delta)}).`,
      s: portAdr.status,
    });
  }

  // Strongest / weakest dimension by variance vs budget.
  const dimList: { key: LiveField; label: string }[] = [
    { key: "occupancy", label: "Occupancy" }, { key: "adr", label: "ADR" },
    { key: "revpar", label: "RevPAR" }, { key: "revenue", label: "Revenue" }, { key: "gop", label: "GOP" },
  ];
  const dimVar = dimList.map((d) => ({ ...d, v: variance(num(d.key), bud(d.key)) })).sort((a, b) => b.v.delta - a.v.delta);
  const strongest = dimVar[0]!;
  const weakest = dimVar[dimVar.length - 1]!;

  // Variance bridge: Budget owner profit → revenue effect → cost/other → Actual.
  const revImpact = num("revenue") - bud("revenue");
  const residual = num("ownerProfit") - bud("ownerProfit") - revImpact;
  const bridge = [
    { name: "Budget", base: 0, value: bud("ownerProfit"), kind: "total" },
    { name: "Revenue", base: Math.min(bud("ownerProfit"), bud("ownerProfit") + revImpact), value: Math.abs(revImpact), kind: revImpact >= 0 ? "up" : "down" },
    { name: "Cost & other", base: Math.min(num("ownerProfit"), num("ownerProfit") - residual), value: Math.abs(residual), kind: residual >= 0 ? "up" : "down" },
    { name: "Actual", base: 0, value: num("ownerProfit"), kind: "total" },
  ];
  const barColor = (k: string) => (k === "total" ? "var(--primary)" : k === "up" ? "var(--ahead)" : "var(--behind)");

  return (
    <>
      <PageHeader
        eyebrow={`Portfolio · ${fin.currentPeriod}`}
        title="Performance at a glance"
        subtitle="How did we do this month, where are we off plan, and can we trust the numbers."
      />

      {/* Hero */}
      <section className="fade-up relative mb-8 overflow-hidden rounded-2xl border bg-primary p-8 text-primary-foreground shadow-soft md:p-10">
        <div className="grid gap-8 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <p className="eyebrow text-gold">Owner Profit · {property === "ALL" ? "All properties" : property}</p>
            <p className="mt-3 font-serif text-6xl font-medium leading-none md:text-7xl">{idr(num("ownerProfit"))}</p>
            <p className="mt-5 max-w-xl text-base leading-relaxed opacity-85">
              {signedPct(op.delta)} against budget and {signedPct(opLy.delta)} on last year.
              {" "}{best.h.code} leads the month; {low.h.code} is the main drag.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-4 self-end">
            <HeroStat label="vs Budget" value={signedPct(op.delta)} status={op.status} />
            <HeroStat label="vs Last Year" value={signedPct(opLy.delta)} status={opLy.status} />
            <div className="col-span-2 rounded-lg border border-primary-foreground/15 p-4">
              <div className="flex items-center justify-between">
                <p className="eyebrow text-primary-foreground/60">Owner profit vs budget</p>
                <span className="inline-flex items-center gap-1 text-xs opacity-80">
                  <Database className="h-3 w-3" />{fin.live ? "Live data" : "Sample data"}
                </span>
              </div>
              <div className="mt-3 flex gap-2">
                {per.map((p) => (
                  <div key={p.h.code} className="flex flex-1 items-center justify-between rounded-md bg-primary-foreground/5 px-2 py-1.5 text-xs">
                    <span>{p.h.code}</span>
                    <span className={cn("inline-flex items-center gap-0.5", p.opV.status === "ahead" ? "text-gold" : "opacity-80")}>
                      <StatusIcon status={p.opV.status} className="h-3 w-3" />{signedPct(p.opV.delta)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        {kpis.map((k) => <KpiCard key={k.id} kpi={k} onOpen={() => open(k)} />)}
      </div>

      <div className="mb-8 grid gap-6 lg:grid-cols-2">
        <Panel eyebrow="Exceptions" title="What needs attention now">
          <ul className="divide-y">
            {exceptions.map((x) => (
              <li key={x.t} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 py-3.5">
                <span className={cn("mt-0.5 grid h-7 w-7 place-items-center rounded-full", statusBg[x.s])}><AlertTriangle className={cn("h-3.5 w-3.5", statusText[x.s])} /></span>
                <div className="min-w-0"><p className="text-sm font-medium">{x.t}</p><p className="text-xs text-muted-foreground">{x.d}</p></div>
                <StatusPill status={x.s} />
              </li>
            ))}
          </ul>
          <Link to="/audit" className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-gold hover:underline">Open Audit &amp; Trust <ArrowRight className="h-3 w-3" /></Link>
        </Panel>

        <Panel eyebrow="Drivers" title="What is driving the month">
          <div className="grid gap-3 sm:grid-cols-2">
            <Driver icon={<TrendingUp className="h-4 w-4 text-ahead" />} label="Top contributor" title={best.h.name} note={`Owner profit ${signedPct(best.opV.delta)} vs budget`} />
            <Driver icon={<TrendingDown className="h-4 w-4 text-behind" />} label="Bottom contributor" title={low.h.name} note={`Owner profit ${signedPct(low.opV.delta)} vs budget`} />
            <Driver icon={<Sparkles className="h-4 w-4 text-gold" />} label="Strongest dimension" title={strongest.label} note={`${signedPct(strongest.v.delta)} vs budget`} />
            <Driver icon={<AlertTriangle className="h-4 w-4 text-watch" />} label="Weakest dimension" title={weakest.label} note={`${signedPct(weakest.v.delta)} vs budget`} />
          </div>
        </Panel>
      </div>

      <div className="mb-8 grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Panel eyebrow="Variance bridge" title="Why owner profit moved">
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={bridge} margin={{ left: 0, right: 8, top: 8 }}>
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={(v: number) => idrCompact(v)} tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} width={80} />
                <Tooltip cursor={{ fill: "var(--muted)" }} contentStyle={tooltipStyle} formatter={(v: number, n: string) => (n === "base" ? null : idr(v))} />
                <Bar dataKey="base" stackId="a" fill="transparent" isAnimationActive={false} />
                <Bar dataKey="value" stackId="a" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                  {bridge.map((b) => <Cell key={b.name} fill={barColor(b.kind)} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel eyebrow="Rate strategy" title="ADR vs budget">
          <p className="mb-4 text-xs text-muted-foreground">Average daily rate, actual against plan — the portfolio's chronic gap.</p>
          <div className="space-y-5">
            {per.map((p) => {
              const a = p.sc.actual.adr ?? 0;
              const b = p.sc.budget.adr ?? a;
              return (
                <div key={p.h.code}>
                  <div className="mb-1.5 flex items-center justify-between text-sm">
                    <span className="font-medium">{p.h.code}</span>
                    <span className={cn("inline-flex items-center gap-1 text-xs font-medium", statusText[p.adrV.status])}>
                      <StatusIcon status={p.adrV.status} />{idr(a)} · {signedPct(p.adrV.delta)}
                    </span>
                  </div>
                  <div className="relative h-2 rounded-full bg-muted">
                    <div className="absolute inset-y-0 left-0 rounded-full bg-gold-soft" style={{ width: `${Math.min(100, (a / (b || 1)) * 100)}%` }} />
                    <div className="absolute -top-1 h-4 w-0.5 bg-primary" style={{ left: "100%" }} title="Budget" />
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>
      </div>

      {analyst ? <AnalystSection /> : (
        <p className="text-center text-xs text-muted-foreground">Switch to <span className="font-medium text-foreground">Analyst</span> view for the exception heatmap and property ranking.</p>
      )}

      <Drilldown target={drill} onClose={() => setDrill(null)} />
    </>
  );
}

function HeroStat({ label, value, status }: { label: string; value: string; status: "ahead" | "watch" | "behind" }) {
  return (
    <div className="rounded-lg border border-primary-foreground/15 p-4">
      <p className="eyebrow text-primary-foreground/60">{label}</p>
      <p className="mt-1 flex items-center gap-1 font-serif text-3xl"><StatusIcon status={status} className="h-5 w-5 text-gold" />{value}</p>
    </div>
  );
}

function Driver({ icon, label, title, note }: { icon: React.ReactNode; label: string; title: string; note: string }) {
  return (
    <div className="rounded-lg border bg-background p-4">
      <div className="flex items-center gap-2">{icon}<p className="eyebrow">{label}</p></div>
      <p className="mt-2 font-serif text-xl leading-tight">{title}</p>
      <p className="mt-1 text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

const dims: { key: LiveField; label: string; hib: boolean }[] = [
  { key: "occupancy", label: "Occupancy", hib: true },
  { key: "adr", label: "ADR", hib: true },
  { key: "revpar", label: "RevPAR", hib: true },
  { key: "revenue", label: "Revenue", hib: true },
  { key: "gop", label: "GOP", hib: true },
  { key: "ebitda", label: "EBITDA", hib: true },
];

function AnalystSection() {
  const fin = useFinance();
  const rows = fin.hotels.map((h) => {
    const sc = fin.scope(h.code);
    const cells = dims.map((d) => variance(sc.actual[d.key] ?? 0, sc.budget[d.key] ?? sc.actual[d.key] ?? 0, d.hib));
    const score = Math.round(70 + cells.reduce((a, c) => a + (c.status === "ahead" ? 4 : c.status === "watch" ? 0 : -4), 0));
    return { h, sc, cells, score };
  }).sort((a, b) => b.score - a.score);
  return (
    <div className="grid gap-6">
      <Panel eyebrow="Analyst" title="Exception scanner" action={<div className="hidden gap-2 sm:flex"><StatusPill status="ahead" /><StatusPill status="watch" /><StatusPill status="behind" /></div>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-separate border-spacing-1 text-sm">
            <thead><tr><th className="eyebrow p-2 text-left">Property</th>{dims.map((d) => <th key={d.key} className="eyebrow p-2 text-center">{d.label}</th>)}<th className="eyebrow p-2 text-center">Score</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.h.code}>
                  <td className="p-2 font-medium">{r.h.code}</td>
                  {r.cells.map((c, i) => (
                    <td key={i} className={cn("rounded-md p-2 text-center text-xs font-medium", statusBg[c.status], statusText[c.status])}>
                      <span className="inline-flex items-center gap-1"><StatusIcon status={c.status} className="h-3 w-3" />{signedPct(c.delta)}</span>
                    </td>
                  ))}
                  <td className="rounded-md bg-muted p-2 text-center font-serif text-lg">{r.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel eyebrow="Analyst" title="Property ranking">
        <div className="grid gap-4 md:grid-cols-3">
          {rows.map((r, i) => (
            <Link key={r.h.code} to="/properties" search={{ hotel: r.h.code }} className="rounded-xl border bg-background p-5 transition hover:border-gold/60">
              <div className="flex items-center justify-between"><span className="font-serif text-4xl text-gold">#{i + 1}</span><StatusPill status={variance(r.sc.actual.ownerProfit ?? 0, r.sc.budget.ownerProfit ?? r.sc.actual.ownerProfit ?? 0).status} /></div>
              <p className="mt-2 font-serif text-xl">{r.h.name}</p>
              <p className="text-xs text-muted-foreground">{r.h.location}</p>
              <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                <div><p className="eyebrow">Score</p><p className="font-serif text-2xl">{r.score}%</p></div>
                <div><p className="eyebrow">Owner profit</p><p className="font-serif text-2xl">{idr(r.sc.actual.ownerProfit ?? 0)}</p></div>
              </div>
            </Link>
          ))}
        </div>
      </Panel>
    </div>
  );
}
