/**
 * Full-fidelity Balance Sheet from Supabase.
 *
 * Loads the three captured layers for a reporting month, across all hotels:
 *   - lines      : the BS-Rp (IDR) and BS-US$ statement, two-sided
 *   - schedules  : the 23 supporting schedules (A.1..A.23)
 *   - accounts   : the Macro COA trial-balance input
 *
 * Mirrors live-pnl.ts: fetch hotels once, then page through each table.
 */
import { supabase } from "@/lib/supabase";
import type { HotelCode } from "./live-finance";

export interface BsLine {
  hotel: HotelCode;
  currency: "IDR" | "USD";
  side: "asset" | "liability";
  section: string | null;
  lineItem: string;
  schRef: string | null;
  rowIndex: number;
  thisMonth: number | null;
  lastMonth: number | null;
  isTotal: boolean;
}

export interface BsSchedule {
  hotel: HotelCode;
  schedule: string; // 'A.1' .. 'A.23'
  scheduleTitle: string | null;
  section: string | null;
  lineItem: string;
  rowIndex: number;
  currentMonth: number | null;
  lastMonth: number | null;
  isTotal: boolean;
}

export interface BsAccount {
  hotel: HotelCode;
  coaGroup: string | null;
  coaCode: string | null;
  description: string | null;
  rowIndex: number;
  currentMonth: number | null;
  lastMonth: number | null;
  lastYear: number | null;
}

export interface BsData {
  period: string;
  lines: BsLine[];
  schedules: BsSchedule[];
  accounts: BsAccount[];
}

/** Order schedules A.1, A.2, … A.23 numerically (not lexically). */
export function scheduleRank(id: string): number {
  const n = Number(id.replace(/[^0-9]/g, ""));
  return Number.isFinite(n) ? n : 999;
}

async function pageAll<T>(
  table: string,
  cols: string,
  period: string,
  idToCode: Record<string, HotelCode>,
  map: (r: any, code: HotelCode) => T,
): Promise<T[]> {
  if (!supabase) return [];
  const PAGE = 1000;
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(table)
      .select(cols)
      .eq("period", period)
      .order("hotel_id")
      .order("row_index")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const batch = (data ?? []) as any[];
    for (const r of batch) {
      const code = idToCode[r.hotel_id];
      if (code) out.push(map(r, code));
    }
    if (batch.length < PAGE) break;
  }
  return out;
}

/** The whole Balance Sheet for one reporting month, across all hotels. */
export async function fetchBalanceSheet(period: string): Promise<BsData | null> {
  if (!supabase) return null;

  const hotelsRes = await supabase.from("hotels").select("id,code").order("code");
  if (hotelsRes.error) throw hotelsRes.error;
  const idToCode: Record<string, HotelCode> = {};
  for (const h of hotelsRes.data ?? []) idToCode[(h as any).id] = (h as any).code;

  const [lines, schedules, accounts] = await Promise.all([
    pageAll<BsLine>(
      "bs_lines",
      "hotel_id,currency,side,section,line_item,sch_ref,row_index,this_month,last_month,is_total",
      period, idToCode,
      (r, code) => ({
        hotel: code, currency: r.currency, side: r.side, section: r.section,
        lineItem: r.line_item, schRef: r.sch_ref, rowIndex: r.row_index,
        thisMonth: r.this_month, lastMonth: r.last_month, isTotal: r.is_total,
      }),
    ),
    pageAll<BsSchedule>(
      "bs_schedule_items",
      "hotel_id,schedule,schedule_title,section,line_item,row_index,current_month,last_month,is_total",
      period, idToCode,
      (r, code) => ({
        hotel: code, schedule: r.schedule, scheduleTitle: r.schedule_title,
        section: r.section, lineItem: r.line_item, rowIndex: r.row_index,
        currentMonth: r.current_month, lastMonth: r.last_month, isTotal: r.is_total,
      }),
    ),
    pageAll<BsAccount>(
      "bs_accounts",
      "hotel_id,coa_group,coa_code,description,row_index,current_month,last_month,last_year",
      period, idToCode,
      (r, code) => ({
        hotel: code, coaGroup: r.coa_group, coaCode: r.coa_code, description: r.description,
        rowIndex: r.row_index, currentMonth: r.current_month, lastMonth: r.last_month, lastYear: r.last_year,
      }),
    ),
  ]);

  return { period, lines, schedules, accounts };
}
