import { createFileRoute, Link } from "@tanstack/react-router";
import { CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { idr, idrCompact, pct, num, variance, type Status } from "@/lib/finance-format";
import { useFinance, type HotelCode } from "@/components/fin/finance-data";
import { costPct, payrollPct } from "@/data/live-finance";
import { Panel, PageHeader } from "@/components/fin/panel";
import { Delta, StatusPill } from "@/components/fin/status";
import { cn } from "@/lib/utils";

const codes: HotelCode[] = ["BKS", "BKU", "BKV"];
export const Route = createFileRoute("/properties")({
  validateSearch: (s: Record<string, unknown>): { hotel?: HotelCode } => {
    const h = s["hotel"];
    return codes.includes(h as HotelCode) ? { hotel: h as HotelCode } : {};
  },
  component: Properties,
});

const grade = (s: Status) => (s === "ahead" ? "A" : s === "watch" ? "B" : "D");

function Properties() {
  const { hotel = "BKS" } = Route.useSearch();
  const fin = useFinance();
  const h = fin.hotels.find((x) => x.code === hotel) ?? fin.hotels[0];
  const code = h?.code ?? "BKS";
  const sc = fin.scope(code);
  const a = sc.actual;
  const b = sc.budget;

  // Scorecard dimensions (efficiency uses payroll %, lower is better).
  const aPayroll = payrollPct(a) ?? 0;
  const bPayroll = payrollPct(b) ?? aPayroll;
  const aCost = costPct(a) ?? 0;
  const bCost = costPct(b) ?? aCost;
  const dimsG = [
    { n: "Revenue", v: variance(a.revenue, b.revenue ?? a.revenue) },
    { n: "Profit", v: variance(a.ownerProfit, b.ownerProfit ?? a.ownerProfit) },
    { n: "Operations", v: variance(a.occupancy, b.occupancy ?? a.occupancy) },
    { n: "Efficiency", v: variance(aPayroll, bPayroll, false) },
  ];

  const mix = [
    { name: "Rooms", value: a.roomRevenue, c: "var(--chart-1)" },
    { name: "F&B", value: a.fnbRevenue, c: "var(--chart-2)" },
    { name: "Spa", value: a.spaRevenue, c: "var(--chart-3)" },
    { name: "Other", value: Math.max(0, a.revenue - a.roomRevenue - a.fnbRevenue - a.spaRevenue), c: "var(--chart-5)" },
  ].filter((m) => m.value > 0);

  // Pace: cumulative owner profit for the current calendar year, actual vs
  // budget, with a run-rate projection to year end for the remaining months.
  const t = sc.trend("ownerProfit");
  const yr = t[t.length - 1]?.period?.slice(0, 4);
  const ytd = t.filter((p) => p.period?.slice(0, 4) === yr);
  let ca = 0, cb = 0;
  const pace = ytd.map((r) => {
    ca += r.actual ?? 0;
    cb += r.budget ?? r.actual ?? 0;
    return { m: r.month, actual: ca, budget: cb, forecast: undefined as number | undefined };
  });
  const n = ytd.length;
  const remaining = Math.max(0, 12 - n);
  const forecast = [...pace];
  if (remaining > 0 && n > 0) {
    const avgA = ca / n;
    const avgB = cb / n;
    const lastPt = forecast[forecast.length - 1];
    if (lastPt) lastPt.forecast = lastPt.actual; // anchor the dashed line to the last actual
    forecast.push({ m: "Year end", actual: undefined as unknown as number, budget: cb + avgB * remaining, forecast: ca + avgA * remaining });
  }

  return (
    <>
      <PageHeader
        eyebrow="Property detail"
        title={h?.name ?? code}
        subtitle={`${h?.location ?? ""}${h?.rooms ? ` · ${h.rooms} keys` : ""}`}
        action={<span className="rounded-full bg-gold-soft px-3 py-1 text-xs font-medium text-gold">{fin.currentPeriod}</span>}
      />
      <div className="mb-6 flex flex-wrap gap-2">
        {fin.hotels.map((x) => (
          <Link key={x.code} to="/properties" search={{ hotel: x.code }} className={cn("rounded-full border px-4 py-1.5 text-sm transition", x.code === code ? "border-gold bg-gold-soft font-medium" : "bg-card hover:border-gold/60")}>{x.code}</Link>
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
            <div className="rounded-lg border-l-2 border-ahead bg-ahead-soft/50 p-3"><p className="eyebrow">Rate (ADR)</p><p className="mt-1">{idr(a.adr)} · {variance(a.adr, b.adr ?? a.adr).status === "ahead" ? "above" : "below"} plan</p></div>
            <div className="rounded-lg border-l-2 border-behind bg-behind-soft/50 p-3"><p className="eyebrow">Cost of sales</p><p className="mt-1">{pct(aCost)} of revenue</p></div>
          </div>
        </Panel>
        <Panel eyebrow="Forecast" title="Pace vs budget">
          <p className="-mt-3 mb-3 text-xs text-muted-foreground">Cumulative owner profit, {yr} year to date · dashed gold = run-rate projection to year end</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={forecast} margin={{ left: 0, right: 8 }}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="m" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} interval={0} />
                <YAxis tickFormatter={(v: number) => idrCompact(v)} tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} width={80} />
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
            {[["Rooms sold", num(a.roomsSold), a.roomsSold, b.roomsSold ?? a.roomsSold, true], ["Occupancy", pct(a.occupancy), a.occupancy, b.occupancy ?? a.occupancy, true], ["ADR (gross)", idr(a.adr), a.adr, b.adr ?? a.adr, true], ["RevPAR", idr(a.revpar), a.revpar, b.revpar ?? a.revpar, true]].map(([nm, v, x, y, hib]) => (
              <div key={nm as string} className="border-b pb-3 last:border-0">
                <div className="flex items-baseline justify-between"><dt className="text-sm text-muted-foreground">{nm as string}</dt><dd className="font-serif text-2xl">{v as string}</dd></div>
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
            {mix.map((m) => <li key={m.name} className="flex items-center justify-between"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: m.c }} />{m.name}</span><span className="text-muted-foreground">{idr(m.value)} · {pct(a.revenue ? m.value / a.revenue : 0, 0)}</span></li>)}
          </ul>
        </Panel>
        <Panel eyebrow="Costs" title="Cost ratios">
          <dl className="space-y-4">
            {[["Cost of sales", aCost, bCost], ["Payroll", aPayroll, bPayroll]].map(([nm, x, y]) => (
              <div key={nm as string}>
                <div className="mb-1 flex items-baseline justify-between"><dt className="text-sm text-muted-foreground">{nm as string}</dt><dd className="font-serif text-2xl">{pct(x as number)}</dd></div>
                <div className="h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-gold" style={{ width: `${Math.min(100, (x as number) * 250)}%` }} /></div>
                <div className="mt-1"><Delta actual={x as number} ref={y as number} label={`Budget ${pct(y as number)}`} higherIsBetter={false} /></div>
              </div>
            ))}
            <div className="rounded-lg border bg-background p-3 text-xs text-muted-foreground">
              Payroll {pct(aPayroll)} and cost of sales {pct(aCost)} consume {pct(aPayroll + aCost)} of revenue before other operating costs.
            </div>
          </dl>
        </Panel>
      </div>
    </>
  );
}
