import { Link, useRouterState } from "@tanstack/react-router";
import { ArrowLeftRight, BarChart3, Building2, FileText, Landmark, Scale, ShieldCheck, Sparkles, Table2, UploadCloud } from "lucide-react";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel,
  SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar,
} from "@/components/ui/sidebar";
import { useAuth } from "@/components/fin/auth-context";

const items = [
  { title: "Portfolio", url: "/", icon: BarChart3 },
  { title: "Ask AI", url: "/ask", icon: Sparkles },
  { title: "Properties", url: "/properties", icon: Building2 },
  { title: "Performance Report", url: "/report", icon: FileText },
  { title: "Full P&L", url: "/pnl", icon: Table2 },
  { title: "Balance Sheet", url: "/balance-sheet", icon: Scale },
  { title: "Cash Flow", url: "/cash-flow", icon: ArrowLeftRight },
  { title: "Audit & Trust", url: "/audit", icon: ShieldCheck },
  { title: "Upload Center", url: "/upload", icon: UploadCloud },
  { title: "BP 2027 Budget", url: "/budget", icon: Landmark },
] as const;

export function AppSidebar() {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const path = useRouterState({ select: (r) => r.location.pathname });
  const { email, demo } = useAuth();
  const who = email ?? (demo ? "Sample data" : "Signed in");
  const sub = demo ? "Demo mode · 3 properties" : "Signed in · 3 properties";
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="px-4 py-6">
        <div className="flex items-center gap-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-sidebar-primary/60 font-serif text-lg text-sidebar-primary">B</div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate font-serif text-xl leading-none text-sidebar-accent-foreground">Blue Karma</p>
              <p className="mt-1 text-[10px] uppercase tracking-[0.2em] text-sidebar-foreground/60">Finance Intelligence</p>
            </div>
          )}
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          {!collapsed && <SidebarGroupLabel className="text-[10px] uppercase tracking-[0.2em] text-sidebar-foreground/50">Navigate</SidebarGroupLabel>}
          <SidebarGroupContent>
            <SidebarMenu>
              {items.map((it) => {
                const active = it.url === "/" ? path === "/" : path.startsWith(it.url);
                return (
                  <SidebarMenuItem key={it.url}>
                    <SidebarMenuButton asChild isActive={active} tooltip={it.title} className="h-10 data-[active=true]:text-sidebar-primary">
                      <Link to={it.url}>
                        <it.icon className="h-4 w-4" />
                        <span>{it.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      {!collapsed && (
        <SidebarFooter className="p-4">
          <div className="rounded-lg border border-sidebar-border p-3 text-xs text-sidebar-foreground/70">
            <p className="truncate font-medium text-sidebar-accent-foreground" title={who}>{who}</p>
            <p>{sub}</p>
          </div>
        </SidebarFooter>
      )}
    </Sidebar>
  );
}
