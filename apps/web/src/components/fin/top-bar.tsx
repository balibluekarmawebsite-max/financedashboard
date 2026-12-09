import { Moon, Sun } from "lucide-react";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { hotels, currentPeriod, type HotelCode } from "@/data/finance";
import { useDashboard, type PeriodMode } from "./dashboard-context";

export function TopBar() {
  const d = useDashboard();
  return (
    <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 md:px-8">
        <SidebarTrigger aria-label="Toggle sidebar" />
        <div className="hidden min-w-0 md:block">
          <p className="eyebrow">Reporting period</p>
          <p className="font-serif text-lg leading-tight">{currentPeriod}</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Select value={d.property} onValueChange={(v) => d.setProperty(v as HotelCode | "ALL")}>
            <SelectTrigger className="h-9 w-[150px] bg-card" aria-label="Property"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All properties</SelectItem>
              {hotels.map((h) => <SelectItem key={h.code} value={h.code}>{h.code} · {h.location.split(",")[0]}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={d.period} onValueChange={(v) => d.setPeriod(v as PeriodMode)}>
            <SelectTrigger className="h-9 w-[130px] bg-card" aria-label="Period"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="month">This Month</SelectItem>
              <SelectItem value="ytd">Year to Date</SelectItem>
              <SelectItem value="mom">Month on Month</SelectItem>
              <SelectItem value="yoy">Year on Year</SelectItem>
            </SelectContent>
          </Select>
          <label className="flex h-9 items-center gap-2 rounded-md border bg-card px-3 text-xs">
            <span className={d.analyst ? "text-muted-foreground" : "font-medium"}>Executive</span>
            <Switch checked={d.analyst} onCheckedChange={d.setAnalyst} aria-label="Analyst view" />
            <span className={d.analyst ? "font-medium" : "text-muted-foreground"}>Analyst</span>
          </label>
          <Button variant="outline" size="icon" className="h-9 w-9 bg-card" onClick={() => d.setDark(!d.dark)} aria-label="Toggle dark mode">
            {d.dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
        </div>
      </div>
    </header>
  );
}
