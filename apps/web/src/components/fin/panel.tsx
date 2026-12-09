import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Panel({ title, eyebrow, action, children, className }: { title?: string; eyebrow?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("fade-up rounded-xl border bg-card p-6 shadow-soft", className)}>
      {(title || eyebrow) && (
        <header className="mb-5 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
          <div className="min-w-0">
            {eyebrow && <p className="eyebrow mb-1">{eyebrow}</p>}
            {title && <h2 className="truncate text-2xl font-medium text-foreground">{title}</h2>}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ eyebrow, title, subtitle, action }: { eyebrow: string; title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="fade-up mb-8">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-4">
        <div className="min-w-0">
          <p className="eyebrow mb-2 text-gold">{eyebrow}</p>
          <h1 className="text-4xl font-medium text-foreground md:text-5xl">{title}</h1>
          {subtitle && <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className="gold-rule mt-6 opacity-60" />
    </div>
  );
}
