/**
 * Full-fidelity P&L line items from Supabase (the `line_items` table).
 *
 * Where live-finance.ts loads the 13 headline metrics, this loads the COMPLETE
 * monthly statement: every labeled line of every department sheet, with all
 * value columns (actual, budget, variance, last month, last year, YTD actual,
 * YTD budget) — exactly as captured from the source workbook.
 *
 * Source workbooks label the same department inconsistently across months
 * ('SPA' vs 'Spa ' vs 'Spa & wellnes', 'Gallery' vs 'GALLERY', …). We keep each
 * row's RAW sheet name for fidelity and add a normalized `department` label so
 * the statement groups cleanly.
 */
import { supabase } from "@/lib/supabase";
import type { HotelCode } from "./live-finance";

export interface PnlLine {
  hotel: HotelCode;
  sheet: string; // raw sheet name, exactly as captured
  department: string; // normalized, for grouping/headers
  section: string | null;
  lineItem: string;
  rowIndex: number;
  actual: number | null;
  budget: number | null;
  variance: number | null;
  lastMonth: number | null;
  lastYear: number | null;
  ytdActual: number | null;
  ytdBudget: number | null;
}

export interface PnlData {
  period: string; // ISO 'YYYY-MM-01'
  lines: PnlLine[];
}

/** Collapse the many raw sheet-name variants onto one canonical department. */
export function normalizeDept(sheet: string): string {
  const s = sheet.trim().toUpperCase();
  if (s.includes("CONSOLIDATION") || s.includes("CONSILIDATION"))
    return s.includes("USD") ? "Consolidation (USD)" : "Consolidation (IDR)";
  if (s.includes("SPA") || s.includes("WELLNES")) return "Spa & Wellness";
  if (s.includes("F&B") || s.includes("FOOD")) return "Food & Beverage";
  if (s.includes("ROOM")) return "Rooms";
  if (s.includes("GALLERY")) return "Gallery";
  if (s.includes("A&G") || s.includes("ADMIN")) return "Administrative & General";
  if (s.includes("S&M") || s.includes("SALES") || s.includes("MARKET")) return "Sales & Marketing";
  if (s.includes("POMEC") || s.includes("ENGINEER")) return "POMEC (Engineering)";
  if (s === "OOD" || s.includes("OTHER OPERAT")) return "Other Operated Depts";
  if (s.includes("NON OP") || s.includes("NON-OP")) return "Non-Operating";
  return sheet.trim(); // unknown → keep the raw label
}

/** Preferred reading order for departments; anything else sorts after, A–Z. */
export const DEPT_ORDER = [
  "Rooms",
  "Food & Beverage",
  "Spa & Wellness",
  "Gallery",
  "Other Operated Depts",
  "Administrative & General",
  "Sales & Marketing",
  "POMEC (Engineering)",
  "Non-Operating",
  "Consolidation (IDR)",
  "Consolidation (USD)",
];

export function deptRank(dept: string): number {
  const i = DEPT_ORDER.indexOf(dept);
  return i === -1 ? DEPT_ORDER.length : i;
}

const COLS =
  "hotel_id,sheet,section,line_item,row_index,actual,budget,variance,last_month,last_year,ytd_actual,ytd_budget";

/** Every line item for one reporting month, across all hotels. */
export async function fetchPnl(period: string): Promise<PnlData | null> {
  if (!supabase) return null;

  const hotelsRes = await supabase.from("hotels").select("id,code,name").order("code");
  if (hotelsRes.error) throw hotelsRes.error;
  const idToCode: Record<string, HotelCode> = {};
  for (const h of hotelsRes.data ?? []) idToCode[(h as any).id] = (h as any).code;

  // Supabase caps a response (default 1000 rows); page through with range().
  const PAGE = 1000;
  const lines: PnlLine[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("line_items")
      .select(COLS)
      .eq("period", period)
      .order("hotel_id")
      .order("sheet")
      .order("row_index")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const batch = (data ?? []) as any[];
    for (const r of batch) {
      const code = idToCode[r.hotel_id];
      if (!code) continue;
      lines.push({
        hotel: code,
        sheet: r.sheet,
        department: normalizeDept(r.sheet),
        section: r.section,
        lineItem: r.line_item,
        rowIndex: r.row_index,
        actual: r.actual,
        budget: r.budget,
        variance: r.variance,
        lastMonth: r.last_month,
        lastYear: r.last_year,
        ytdActual: r.ytd_actual,
        ytdBudget: r.ytd_budget,
      });
    }
    if (batch.length < PAGE) break;
  }
  return { period, lines };
}
