import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { CheckCircle2, Circle, ShieldAlert } from "lucide-react";
import { useFinance, type LiveUpload } from "@/components/fin/finance-data";
import { Panel, PageHeader } from "@/components/fin/panel";
import { ConfidenceBadge } from "@/components/fin/status";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/audit")({
  component: Audit,
});

// The five stages every workbook passes through in the parser pipeline.
const auditLayers = [
  { n: 1, name: "Format & structure", desc: ".xls (BIFF) or .xlsx opened; consolidation sheet located." },
  { n: 2, name: "Hotel & period", desc: "Property and accounting month read from the header, not the filename." },
  { n: 3, name: "Extraction", desc: "Actual, budget and statistic columns mapped to the metric catalog." },
  { n: 4, name: "Quality scoring", desc: "Coverage, consistency and cleanliness combined into a 0–100 score." },
  { n: 5, name: "Load", desc: "Idempotent write to Supabase; prior-year actuals drive the YoY view." },
];

type Severity = "critical" | "warning" | "info";
type Status = "open" | "acknowledged" | "resolved";
interface Finding { id: string; hotel: string; layer: number; severity: Severity; rule: string; cell: string; message: string; status: Status; }

const sev: Record<Severity, string> = {
  critical: "text-behind bg-behind-soft",
  warning: "text-watch bg-watch-soft",
  info: "text-muted-foreground bg-muted",
};

/** Build findings from the ingested uploads: anything not HIGH-confidence or below the quality bar. */
function deriveFindings(uploads: LiveUpload[]): Finding[] {
  const out: Finding[] = [];
  for (const u of uploads) {
    if (u.confidence !== "HIGH" || u.quality < 90) {
      const critical = u.confidence === "LOW" || u.quality < 75;
      out.push({
        id: `${u.hotel}-${u.period}`,
        hotel: u.hotel,
        layer: 4,
        severity: critical ? "critical" : "warning",
        rule: "Quality score",
        cell: u.periodLabel,
        message: `${u.periodLabel}: quality ${u.quality}% (${u.confidence}). ${critical ? "Review before relying on these figures." : "Minor gaps flagged — figures usable with a note."}`,
        status: "open",
      });
    }
  }
  // Design-policy note: we never trust the spreadsheet's own "Last Year" column.
  out.push({
    id: "policy-yoy",
    hotel: "ALL",
    layer: 5,
    severity: "info",
    rule: "Derived YoY",
    cell: "—",
    message: "Year-over-year is computed from each property's own stored actual a year earlier, never the workbook's 'Last Year' column — which was proven stale in at least one file.",
    status: "open",
  });
  return out;
}

function Audit() {
  const fin = useFinance();
  const seed = useMemo(() => deriveFindings(fin.uploads), [fin.uploads]);
  const [overrides, setOverrides] = useState<Record<string, Status>>({});
  const items = seed.map((f) => ({ ...f, status: overrides[f.id] ?? f.status }));
  const setStatus = (id: string, status: Status) => setOverrides((o) => ({ ...o, [id]: status }));

  // Latest upload per hotel drives the trust card.
  const latestByHotel = (code: string) => fin.uploads.find((u) => u.hotel === code);

  return (
    <>
      <PageHeader eyebrow="Audit & Trust" title="Can we trust the numbers?" subtitle="Every upload passes five pipeline stages. The latest upload's quality sets each property's confidence." />
      <div className="mb-8 grid gap-4 md:grid-cols-3">
        {fin.hotels.map((h) => {
          const u = latestByHotel(h.code);
          const open = items.filter((f) => f.hotel === h.code && f.status === "open").length;
          return (
            <div key={h.code} className="fade-up rounded-xl border bg-card p-5 shadow-soft">
              <div className="flex items-center justify-between"><p className="font-serif text-2xl">{h.code}</p>{u ? <ConfidenceBadge c={u.confidence} /> : null}</div>
              <p className="text-xs text-muted-foreground">{h.name}</p>
              <div className="mt-4 flex items-baseline justify-between">
                <p className="text-sm">{open === 0 ? "No open findings" : `${open} open finding${open > 1 ? "s" : ""}`}</p>
                {u ? <p className="font-serif text-xl text-gold">{u.quality}%</p> : null}
              </div>
              {u ? <p className="mt-1 text-xs text-muted-foreground">Latest: {u.periodLabel}</p> : null}
            </div>
          );
        })}
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.8fr)]">
        <Panel eyebrow="Pipeline" title="Five pipeline stages">
          <ol className="relative space-y-6 border-l border-gold/40 pl-6">
            {auditLayers.map((l) => {
              const n = items.filter((f) => f.layer === l.n && f.severity !== "info" && f.status === "open").length;
              return (
                <li key={l.n} className="relative">
                  <span className={cn("absolute -left-[33px] grid h-4 w-4 place-items-center rounded-full bg-card", n ? "text-watch" : "text-ahead")}>{n ? <Circle className="h-4 w-4 fill-current" /> : <CheckCircle2 className="h-4 w-4" />}</span>
                  <p className="eyebrow">Stage {l.n}</p>
                  <p className="font-serif text-xl">{l.name}</p>
                  <p className="text-xs text-muted-foreground">{l.desc}</p>
                  {n > 0 && <p className="mt-1 text-xs font-medium text-watch">{n} open</p>}
                </li>
              );
            })}
          </ol>
        </Panel>
        <Panel eyebrow="Findings" title="What the audit flagged">
          {items.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No findings — every upload scored HIGH confidence.</p>
          ) : (
            <ul className="space-y-3">
              {items.map((f) => (
                <li key={f.id} className={cn("rounded-lg border bg-background p-4 transition", f.status === "resolved" && "opacity-55")}>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={cn("rounded-full px-2 py-0.5 font-medium capitalize", sev[f.severity])}><ShieldAlert className="mr-1 inline h-3 w-3" />{f.severity}</span>
                    <span className="font-medium">{f.hotel}</span>
                    <span className="text-muted-foreground">Stage {f.layer} · {f.rule} · {f.cell}</span>
                    <span className="ml-auto capitalize text-muted-foreground">{f.status}</span>
                  </div>
                  <p className="mt-2 text-sm">{f.message}</p>
                  {f.status !== "resolved" && f.severity !== "info" && (
                    <div className="mt-3 flex gap-2">
                      {f.status === "open" && <Button size="sm" variant="outline" onClick={() => setStatus(f.id, "acknowledged")}>Acknowledge</Button>}
                      <Button size="sm" onClick={() => setStatus(f.id, "resolved")}>Resolve</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
