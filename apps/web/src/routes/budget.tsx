import { createFileRoute } from "@tanstack/react-router";
import { hotels, series } from "@/data/finance";
import { idr } from "@/lib/finance-format";
import { Panel, PageHeader } from "@/components/fin/panel";

export const Route = createFileRoute("/budget")({
  component: Budget,
});

function Budget() {
  const rows = hotels.map((h) => ({ h, s: series(h.code).slice(1) }));
  const ms = rows[0]!.s.map((r) => r.month);
  return (
    <>
      <PageHeader eyebrow="BP 2027" title="Budget targets" subtitle="The single source of truth for every vs-budget comparison. Owner profit by month." />
      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-sm">
            <thead><tr className="border-b"><th className="eyebrow px-3 py-3 text-left">Property</th>{ms.map((m) => <th key={m} className="eyebrow px-3 py-3 text-right">{m}</th>)}</tr></thead>
            <tbody>
              {rows.map(({ h, s }) => (
                <tr key={h.code} className="border-b last:border-0">
                  <td className="px-3 py-3 font-serif text-lg">{h.code}</td>
                  {s.map((r) => <td key={r.month} className="px-3 py-3 text-right">{idr(r.budget.ownerProfit)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
