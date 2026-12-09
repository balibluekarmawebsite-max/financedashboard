import { createFileRoute, Link } from "@tanstack/react-router";
import { CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { hotels, latest, series, type HotelCode } from "@/data/finance";
import { idr, pct, num, variance, type Status } from "@/lib/finance-format";
import { Panel, PageHeader } from "@/components/fin/panel";
import { ConfidenceBadge, Delta, StatusPill } from "@/components/fin/status";
import { cn } from "@/lib/utils";

const codes: HotelCode[] = ["BKDS", "BKDU", "BKV"];
export const Route = createFileRoute("/properties")({
  validateSearch: (s: Record<string, unknown>): { hotel?: HotelCode } => {
    const h = s["hotel"];
    return codes.includes(h as HotelCode) ? { hotel: h as HotelCode } : {};
  },
  component: Properties,
});

const grade = (s: Status) => (s === "ahead" ? "A" : s === "watch" ? "B" : "D");

function Properties() {
  const { hotel = "BKDS" } = Route.useSearch();
  const h = hotels.find((x) => x.code === hotel) ?? hotels[0]!;
  const l = latest(h.code);
  const s = series(h.code);
  const a = l.actual, b = l.budget;
  const dimsG = [
    { n: "Revenue", v: variance(a.revenue, b.revenue) },
    { n: "Profit", v: variance(a.ownerProfit, b.ownerProfit) },
    { n: "Operations", v: variance(a.occupancy, b.occupancy) },
    { n: "Efficiency", v: variance(a.payrollPct, b.payrollPct, false) },
  ];
  const mix = [
    { name: "Rooms", value: a.roomRevenue, c: "var(--chart-1)" },
    { name: "F&B", value: a.fnbRevenue, c: "var(--chart-2)" },
    { name: "Spa", value: a.spaRevenue, c: "var(--chart-3)" },
    { name: "Other", value: a.revenue - a.roomRevenue - a.fnbRevenue - a.spaRevenue, c: "var(--chart-5)" },
  ];
  // Pace: cumulative YTD actual vs budget, with a run-rate projection for remaining months of the plan year.
  let ca = 0, cb = 0;
  const pace = s.slice(1).map((r, i) => { ca += r.actual.ownerProfit; cb += r.budget.ownerProfit; return { m: r.month, actual: ca, budget: cb, i }; });
  const avg = ca / pace.length;
  const forecast = [...pace.map((p) => ({ ...p, forecast: undefined as number | undefined })), { m: "Dec 26", actual: undefined, budget: cb + s[0]!.budget.ownerProfit, forecast: ca + avg, i: 12 }];
  const last = forecast[forecast.length - 2];
  if (last) last.forecast = last.actual;

  return (
    <>
      <PageHeader eyebrow="Property detail" title={h.name} subtitle={`${h.location} · ${h.rooms} keys`} action={<ConfidenceBadge c={h.confidence} />} />
      <div className="mb-6 flex flex-wrap gap-2">
        {hotels.map((x) => (
          <Link key={x.code} to="/properties" search={{ hotel: x.code }} className={cn("rounded-full border px-4 py-1.5 text-sm transition", x.code === h.code ? "border-gold bg-gold-soft font-medium" : "bg-card hover:border-gold/60")}>{x.code}</Link>
        ))}
      </div>
      <div className="mb-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Panel eyebrow="Scorecard" title="Grades this month">
          <div className="grid grid-cols-2 gap-3">
            {dimsG.map((d) => (
              <div key={d.n} className="rounded-lg border bg-background p-4">
                <div className="flex items-center justify-between"><p className="eyebrow">{d.n}</p><StatusPill status={d.v.status} /></div>
                <p className="mt-2 font-serif text-5xl text-gold">{grade(d.v.status)}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 text-sm">
            <div className="rounded-lg border-l-2 border-ahead bg-ahead-soft/50 p-3"><p className="eyebrow">Strongest signal</p><p className="mt-1">ADR {idr(a.adr)} — above plan</p></div>
            <div className="rounded-lg border-l-2 border-behind bg-behind-soft/50 p-3"><p className="eyebrow">Largest risk</p><p className="mt-1">Cost of sales {pct(a.costOfSales)}</p></div>
          </div>
        </Panel>
        <Panel eyebrow="Forecast" title="Pace vs BP 2027">
          <p className="-mt-3 mb-3 text-xs text-muted-foreground">Cumulative owner profit · dashed gold = run-rate projection to year end</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={forecast} margin={{ left: 0, right: 8 }}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="m" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} interval={1} />
                <YAxis tickFormatter={(v: number) => idr(v)} tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} width={80} />
                <Tooltip formatter={(v: number) => idr(v)} contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
                <Line dataKey="budget" name="Budget" stroke="var(--muted-foreground)" strokeDasharray="4 4" dot={false} />
                <Line dataKey="actual" name="Actual" stroke="var(--primary)" strokeWidth={2} dot={false} />
                <Line dataKey="forecast" name="Forecast" stroke="var(--gold)" strokeWidth={2} strokeDasharray="6 4" dot={false} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Panel eyebrow="Rooms" title="Room performance">
          <dl className="space-y-4">
            {[["Rooms sold", num(a.roomsSold), a.roomsSold, b.roomsSold, true], ["Occupancy", pct(a.occupancy), a.occupancy, b.occupancy, true], ["ADR (gross)", idr(a.adr), a.adr, b.adr, true], ["RevPAR", idr(a.revpar), a.revpar, b.revpar, true]].map(([n, v, x, y, hib]) => (
              <div key={n as string} className="border-b pb-3 last:border-0">
                <div className="flex items-baseline justify-between"><dt className="text-sm text-muted-foreground">{n as string}</dt><dd className="font-serif text-2xl">{v as string}</dd></div>
                <Delta actual={x as number} ref={y as number} label="vs Budget" higherIsBetter={hib as boolean} />
              </div>
            ))}
          </dl>
        </Panel>
        <Panel eyebrow="Revenue" title="Revenue mix">
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie isAnimationActive={false} data={mix} dataKey="value" innerRadius={52} outerRadius={78} paddingAngle={2} stroke="none">
                  {mix.map((m) => <Cell key={m.name} fill={m.c} />)}
                </Pie>
                <Tooltip formatter={(v: number) => idr(v)} contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="mt-2 space-y-1.5 text-sm">
            {mix.map((m) => <li key={m.name} className="flex items-center justify-between"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: m.c }} />{m.name}</span><span className="text-muted-foreground">{idr(m.value)} · {pct(m.value / a.revenue, 0)}</span></li>)}
          </ul>
        </Panel>
        <Panel eyebrow="Costs" title="Cost ratios">
          <dl className="space-y-4">
            {[["Cost of sales", a.costOfSales, b.costOfSales], ["Payroll", a.payrollPct, b.payrollPct], ["OTA commission", a.otaPct, b.otaPct]].map(([n, x, y]) => (
              <div key={n as string}>
                <div className="mb-1 flex items-baseline justify-between"><dt className="text-sm text-muted-foreground">{n as string}</dt><dd className="font-serif text-2xl">{pct(x as number)}</dd></div>
                <div className="h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-gold" style={{ width: `${Math.min(100, (x as number) * 250)}%` }} /></div>
                <div className="mt-1"><Delta actual={x as number} ref={y as number} label={`Budget ${pct(y as number)}`} higherIsBetter={false} /></div>
              </div>
            ))}
          </dl>
        </Panel>
      </div>
    </>
  );
}
