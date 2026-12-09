import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { CheckCircle2, Circle, ShieldAlert } from "lucide-react";
import { auditLayers, findings as seed, hotels, type Finding } from "@/data/finance";
import { Panel, PageHeader } from "@/components/fin/panel";
import { ConfidenceBadge } from "@/components/fin/status";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/audit")({
  component: Audit,
});

const sev = { critical: "text-behind bg-behind-soft", warning: "text-watch bg-watch-soft", info: "text-muted-foreground bg-muted" };

function Audit() {
  const [items, setItems] = useState<Finding[]>(seed);
  const setStatus = (id: string, status: Finding["status"]) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, status } : x)));
  return (
    <>
      <PageHeader eyebrow="Audit & Trust" title="Can we trust the numbers?" subtitle="Every upload passes five audit layers. The worst open finding sets each property's confidence." />
      <div className="mb-8 grid gap-4 md:grid-cols-3">
        {hotels.map((h) => {
          const open = items.filter((f) => f.hotel === h.code && f.status === "open").length;
          return (
            <div key={h.code} className="fade-up rounded-xl border bg-card p-5 shadow-soft">
              <div className="flex items-center justify-between"><p className="font-serif text-2xl">{h.code}</p><ConfidenceBadge c={h.confidence} /></div>
              <p className="text-xs text-muted-foreground">{h.name}</p>
              <p className="mt-4 text-sm">{open === 0 ? "No open findings" : `${open} open finding${open > 1 ? "s" : ""}`}</p>
            </div>
          );
        })}
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.8fr)]">
        <Panel eyebrow="Pipeline" title="Five audit layers">
          <ol className="relative space-y-6 border-l border-gold/40 pl-6">
            {auditLayers.map((l) => {
              const n = items.filter((f) => f.layer === l.n && f.status === "open").length;
              return (
                <li key={l.n} className="relative">
                  <span className={cn("absolute -left-[33px] grid h-4 w-4 place-items-center rounded-full bg-card", n ? "text-watch" : "text-ahead")}>{n ? <Circle className="h-4 w-4 fill-current" /> : <CheckCircle2 className="h-4 w-4" />}</span>
                  <p className="eyebrow">Layer {l.n}</p>
                  <p className="font-serif text-xl">{l.name}</p>
                  <p className="text-xs text-muted-foreground">{l.desc}</p>
                  {n > 0 && <p className="mt-1 text-xs font-medium text-watch">{n} open</p>}
                </li>
              );
            })}
          </ol>
        </Panel>
        <Panel eyebrow="Findings" title="What the audit flagged">
          <ul className="space-y-3">
            {items.map((f) => (
              <li key={f.id} className={cn("rounded-lg border bg-background p-4 transition", f.status === "resolved" && "opacity-55")}>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={cn("rounded-full px-2 py-0.5 font-medium capitalize", sev[f.severity])}><ShieldAlert className="mr-1 inline h-3 w-3" />{f.severity}</span>
                  <span className="font-medium">{f.hotel}</span>
                  <span className="text-muted-foreground">Layer {f.layer} · {f.rule} · {f.cell}</span>
                  <span className="ml-auto capitalize text-muted-foreground">{f.status}</span>
                </div>
                <p className="mt-2 text-sm">{f.message}</p>
                {f.status !== "resolved" && (
                  <div className="mt-3 flex gap-2">
                    {f.status === "open" && <Button size="sm" variant="outline" onClick={() => setStatus(f.id, "acknowledged")}>Acknowledge</Button>}
                    <Button size="sm" onClick={() => setStatus(f.id, "resolved")}>Resolve</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
