import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Database, FileSpreadsheet, UploadCloud } from "lucide-react";
import { useFinance } from "@/components/fin/finance-data";
import { Panel, PageHeader } from "@/components/fin/panel";
import { ConfidenceBadge } from "@/components/fin/status";

export const Route = createFileRoute("/upload")({
  component: Upload,
});

function Ring({ v }: { v: number }) {
  const c = 2 * Math.PI * 14;
  return (
    <span className="inline-flex items-center gap-2">
      <svg width="34" height="34" viewBox="0 0 34 34" className="-rotate-90" aria-hidden>
        <circle cx="17" cy="17" r="14" fill="none" stroke="var(--muted)" strokeWidth="3" />
        <circle cx="17" cy="17" r="14" fill="none" stroke={v >= 90 ? "var(--ahead)" : v >= 75 ? "var(--watch)" : "var(--behind)"} strokeWidth="3" strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} strokeLinecap="round" />
      </svg>
      <span className="font-serif text-lg">{v}</span>
    </span>
  );
}

function Upload() {
  const fin = useFinance();
  const [file, setFile] = useState<string | null>(null);
  return (
    <>
      <PageHeader eyebrow="Upload Center" title="Monthly P&L submissions" subtitle="Drop a hotel's .xls or .xlsx P&L. Hotel, period and format are detected automatically."
        action={<span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Database className="h-3 w-3" />{fin.live ? `${fin.uploads.length} live uploads` : "Sample data"}</span>} />
      <Panel className="mb-8">
        <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-gold/40 bg-background px-6 py-14 text-center transition hover:border-gold">
          <input type="file" accept=".xls,.xlsx" className="sr-only" onChange={(e) => setFile(e.target.files?.[0]?.name ?? null)} />
          <UploadCloud className="h-10 w-10 text-gold" />
          <p className="mt-4 font-serif text-2xl">{file ?? "Drop your P&L workbook here"}</p>
          <p className="mt-1 text-sm text-muted-foreground">{file ? "Ready — hotel, period and format are detected when the file is ingested." : "or click to browse · .xls, .xlsx"}</p>
        </label>
      </Panel>
      <Panel eyebrow="History" title="Recent uploads">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead><tr className="border-b text-left">{["Ingested", "Hotel", "Period", "File", "Metrics", "Quality", "Confidence", "Version"].map((h) => <th key={h} className="eyebrow px-3 py-3">{h}</th>)}</tr></thead>
            <tbody>
              {fin.uploads.map((u) => (
                <tr key={u.hotel + u.period + u.file} className="border-b last:border-0">
                  <td className="px-3 py-3 text-muted-foreground">{u.date || "—"}</td>
                  <td className="px-3 py-3 font-medium">{u.hotel}</td>
                  <td className="px-3 py-3">{u.periodLabel}</td>
                  <td className="px-3 py-3"><span className="inline-flex items-center gap-2"><FileSpreadsheet className="h-4 w-4 text-gold" />{u.file || "—"}</span></td>
                  <td className="px-3 py-3">{u.metrics}</td>
                  <td className="px-3 py-3"><Ring v={u.quality} /></td>
                  <td className="px-3 py-3"><ConfidenceBadge c={u.confidence} /></td>
                  <td className="px-3 py-3"><span className="rounded-full border px-2 py-0.5 text-xs">v{u.version} · {u.status}</span></td>
                </tr>
              ))}
              {fin.uploads.length === 0 && (
                <tr><td colSpan={8} className="px-3 py-10 text-center text-muted-foreground">No uploads yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
