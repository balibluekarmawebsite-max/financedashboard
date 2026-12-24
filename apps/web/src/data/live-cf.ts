/**
 * Cash Flow Statement from Supabase.
 *
 * Loads cf_lines for a reporting month, across all hotels. A three-section
 * statement (OPERATING / INVESTMENT / FUNDING) with inflow/outflow lines,
 * per-group totals and an activity subtotal, then NET CASH FLOW and the
 * beginning / ending cash balances. Reconciles: beginning + net = ending =
 * the Balance Sheet's "Cash And Bank". Mirrors live-bs.ts.
 */
import { supabase } from "@/lib/supabase";
import type { HotelCode } from "./live-finance";

export interface CfLine {
  hotel: HotelCode;
  section: string | null; // OPERATING | INVESTMENT | FUNDING | null (summary)
  lineItem: string;
  flow: string; // section|inflow|outflow|inflow_total|outflow_total|activity|net|beginning|ending
  rowIndex: number;
  amount: number | null;
  pct: number | null;
  amountLy: number | null;
  pctLy: number | null;
  isTotal: boolean;
}

export interface CfData {
  period: string;
  lines: CfLine[];
}

/** The whole Cash Flow statement for one reporting month, across all hotels. */
export async function fetchCashFlow(period: string): Promise<CfData | null> {
  if (!supabase) return null;

  const hotelsRes = await supabase.from("hotels").select("id,code").order("code");
  if (hotelsRes.error) throw hotelsRes.error;
  const idToCode: Record<string, HotelCode> = {};
  for (const h of hotelsRes.data ?? []) idToCode[(h as any).id] = (h as any).code;

  const PAGE = 1000;
  const lines: CfLine[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("cf_lines")
      .select("hotel_id,section,line_item,flow,row_index,amount,pct,amount_ly,pct_ly,is_total")
      .eq("period", period)
      .order("hotel_id")
      .order("row_index")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const batch = (data ?? []) as any[];
    for (const r of batch) {
      const code = idToCode[r.hotel_id];
      if (code)
        lines.push({
          hotel: code,
          section: r.section,
          lineItem: r.line_item,
          flow: r.flow,
          rowIndex: r.row_index,
          amount: r.amount,
          pct: r.pct,
          amountLy: r.amount_ly,
          pctLy: r.pct_ly,
          isTotal: r.is_total,
        });
    }
    if (batch.length < PAGE) break;
  }

  return { period, lines };
}
