import { createFileRoute } from "@tanstack/react-router";
import { idr } from "@/lib/finance-format";
import { useFinance } from "@/components/fin/finance-data";
import { Panel, PageHeader } from "@/components/fin/panel";

export const Route = createFileRoute("/budget")({
  component: Budget,
});

function Budget() {
  const fin = useFinance();
  const rows = fin.hotels.map((h) => ({ h, t: fin.scope(h.code).trend("ownerProfit") }));
  const months = rows[0]?.t.map((r) => r.month) ?? [];
  const portfolio = fin.scope("ALL").trend("ownerProfit");

  return (
    <>
      <PageHeader eyebrow="Budget" title="Budget targets" subtitle="The single source of truth for every vs-budget comparison. Owner profit by month, trailing 13 months." />
      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-sm">
            <thead><tr className="border-b"><th className="eyebrow px-3 py-3 text-left">Property</th>{months.map((m) => <th key={m} className="eyebrow px-3 py-3 text-right">{m}</th>)}</tr></thead>
            <tbody>
              {rows.map(({ h, t }) => (
                <tr key={h.code} className="border-b">
                  <td className="px-3 py-3 font-serif text-lg">{h.code}</td>
                  {t.map((r) => <td key={r.month} className="px-3 py-3 text-right">{r.budget == null ? "—" : idr(r.budget)}</td>)}
                </tr>
              ))}
              <tr className="bg-muted/60 font-medium">
                <td className="px-3 py-3 font-serif text-lg">Portfolio</td>
                {portfolio.map((r) => <td key={r.month} className="px-3 py-3 text-right">{r.budget == null ? "—" : idr(r.budget)}</td>)}
              </tr>
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
