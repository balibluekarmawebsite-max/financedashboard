import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import { signedPct, variance, type Status } from "@/lib/finance-format";
import type { Confidence } from "@/data/finance";

const label: Record<Status, string> = { ahead: "Ahead", watch: "Watch", behind: "Behind" };
const tone: Record<Status, string> = {
  ahead: "text-ahead bg-ahead-soft",
  watch: "text-watch bg-watch-soft",
  behind: "text-behind bg-behind-soft",
};
export const statusText: Record<Status, string> = { ahead: "text-ahead", watch: "text-watch", behind: "text-behind" };
export const statusBg: Record<Status, string> = { ahead: "bg-ahead-soft", watch: "bg-watch-soft", behind: "bg-behind-soft" };

export function StatusIcon({ status, className }: { status: Status; className?: string }) {
  const I = status === "ahead" ? ArrowUpRight : status === "behind" ? ArrowDownRight : Minus;
  return <I className={cn("h-3.5 w-3.5", className)} aria-hidden />;
}

export function StatusPill({ status, className }: { status: Status; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", tone[status], className)}>
      <StatusIcon status={status} className="h-3 w-3" />
      {label[status]}
    </span>
  );
}

export function Delta({ actual, ref, label: l, higherIsBetter = true }: { actual: number; ref: number; label: string; higherIsBetter?: boolean }) {
  const v = variance(actual, ref, higherIsBetter);
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-muted-foreground">{l}</span>
      <span className={cn("inline-flex items-center gap-1 font-medium", statusText[v.status])}>
        <StatusIcon status={v.status} />
        {signedPct(v.delta)}
      </span>
    </div>
  );
}

const confTone: Record<Confidence, string> = { HIGH: "text-ahead bg-ahead-soft", REVIEW: "text-watch bg-watch-soft", LOW: "text-behind bg-behind-soft" };
export function ConfidenceBadge({ c }: { c: Confidence }) {
  return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wider", confTone[c])}>{c}</span>;
}
