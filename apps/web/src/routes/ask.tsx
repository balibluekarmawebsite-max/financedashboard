import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { Sparkles, Send, Loader2, AlertTriangle, User } from "lucide-react";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { useDashboard } from "@/components/fin/dashboard-context";
import { useFinance } from "@/components/fin/finance-data";
import { PageHeader, Panel } from "@/components/fin/panel";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/ask")({
  component: Ask,
});

interface Turn { q: string; a: string | null; error?: string }

const SUGGESTIONS = [
  "Why was owner profit below budget this month?",
  "Which property is the biggest drag, and why?",
  "How does ADR compare to budget across the three hotels?",
  "Summarise the portfolio's performance vs last year.",
];

function Ask() {
  const { property } = useDashboard();
  const fin = useFinance();
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const scopeLabel = property === "ALL" ? "All properties" : property;

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    setInput("");
    setTurns((t) => [...t, { q, a: null }]);
    setBusy(true);
    try {
      if (!supabase) throw new Error("not-configured");
      const { data, error } = await supabase.functions.invoke("ask", {
        body: { question: q, property },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, a: data.answer as string } : x)));
    } catch (e: any) {
      const msg =
        e?.message === "not-configured"
          ? "The AI assistant needs the live Supabase backend. It's unavailable in sample mode."
          : String(e?.message ?? e);
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, a: null, error: msg } : x)));
    } finally {
      setBusy(false);
      requestAnimationFrame(() => endRef.current?.scrollIntoView({ behavior: "smooth" }));
    }
  };

  return (
    <>
      <PageHeader
        eyebrow={`Ask AI · ${scopeLabel} · ${fin.currentPeriod}`}
        title="Ask your finances"
        subtitle="Grounded in your live numbers — answers come from the actual P&L data, never invented."
      />

      {!isSupabaseConfigured && (
        <div className="mb-6 flex items-center gap-2 rounded-lg border border-watch/40 bg-watch-soft/40 p-3 text-sm">
          <AlertTriangle className="h-4 w-4 text-watch" />
          Sample mode — connect Supabase to enable the live AI assistant.
        </div>
      )}

      <Panel className="flex min-h-[60vh] flex-col">
        <div className="flex-1 space-y-5 overflow-y-auto pr-1">
          {turns.length === 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => ask(s)}
                  className="rounded-xl border bg-background p-4 text-left text-sm transition hover:border-gold/60"
                >
                  <Sparkles className="mb-2 h-4 w-4 text-gold" />
                  {s}
                </button>
              ))}
            </div>
          ) : (
            turns.map((t, i) => (
              <div key={i} className="space-y-3">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"><User className="h-3.5 w-3.5" /></span>
                  <p className="pt-1 text-sm font-medium">{t.q}</p>
                </div>
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gold-soft text-gold"><Sparkles className="h-3.5 w-3.5" /></span>
                  <div className="min-w-0 flex-1 pt-1 text-sm">
                    {t.a == null && !t.error ? (
                      <span className="inline-flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Thinking…</span>
                    ) : t.error ? (
                      <span className="inline-flex items-start gap-2 text-behind"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{t.error}</span>
                    ) : (
                      <div className="whitespace-pre-wrap leading-relaxed">{t.a}</div>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); ask(input); }}
          className="mt-4 flex items-center gap-2 border-t pt-4"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask about ${scopeLabel}…`}
            disabled={busy}
            className="flex-1 rounded-lg border bg-background px-4 py-2.5 text-sm outline-none focus:border-gold/60 disabled:opacity-60"
          />
          <Button type="submit" disabled={busy || !input.trim()} className={cn("gap-1.5")}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Ask
          </Button>
        </form>
      </Panel>
      <p className="mt-3 text-center text-xs text-muted-foreground">
        The assistant reads only your stored actuals and budgets for the selected scope. It can be wrong — verify material figures against the report.
      </p>
    </>
  );
}
