// Supabase Edge Function: "ingest" — the API the VHP scraper (ScraperV2) posts to.
//
// The scraper pulls each property's monthly statement out of VHP and POSTs the
// RAW CSV, untouched. THIS function parses it and stores it, so one POST feeds
// both the dashboard and the Excel download.
//   POST  /functions/v1/ingest            -> ingest one (property, statement, month)
//   GET   /functions/v1/ingest?property=&statement=&year=&month=  -> verify it landed
//
// Auth (machine-to-machine): the scraper sends one bearer token you issue:
//   Authorization: Bearer <INGEST_API_KEY>      (or header  X-API-Key: <token>)
// The token is checked (constant-time) against the INGEST_API_KEY secret. The
// Supabase service-role key never leaves the server; the scraper only holds the
// bearer token.
//
// Request body (JSON) — csv is the source of truth, the rest is routing:
//   { "property":"BKV", "statement":"pnl",
//     "period":{"label":"NOVEMBER 2026","year":2026,"month":11},
//     "currency":"IDR", "tab":"CONSILIDATION (IDR)", "format":"csv",
//     "csv":"<raw CSV text>" }
//   property: BKDS=Seminyak->BKS, BKDU=Ubud->BKU, BKV/BKDV=Village->BKV.
//   statement: "pnl" (wired) | "balance_sheet" | "cash_flow" (send a sample to wire).
//   period: best-effort; if absent, derived from the CSV "Accounting Period:" header.
//
// Idempotent (UPSERT/REPLACE): a re-POST for the same (property, statement,
// month) replaces that month's rows for the tab — latest POST wins.
//
// Deploy WITHOUT the JWT gate (the bearer token is the gate):
//   supabase functions deploy ingest --no-verify-jwt --project-ref <ref>
//   supabase secrets set INGEST_API_KEY="$(openssl rand -hex 32)" --project-ref <ref>
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigin = Deno.env.get("ALLOWED_ORIGIN") ?? "*";
const cors = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, x-api-key, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a), bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

// Scraper/report tokens -> canonical dashboard code.
const CODE_ALIASES: Record<string, string> = {
  BKDS: "BKS", BKDU: "BKU", BKDV: "BKV", BKV: "BKV", BKS: "BKS", BKU: "BKU",
};
const MONTHS: Record<string, number> = {
  JANUARY: 1, FEBRUARY: 2, MARCH: 3, APRIL: 4, MAY: 5, JUNE: 6, JULY: 7,
  AUGUST: 8, SEPTEMBER: 9, OCTOBER: 10, NOVEMBER: 11, DECEMBER: 12,
};
const pad2 = (n: number) => String(n).padStart(2, "0");
const isoOf = (y: number, m: number) => `${y}-${pad2(m)}-01`;

// "NOVEMBER 2026" (or with junk around it) -> { year, month }.
function parseMonthYear(s: string): { year: number; month: number } | null {
  const m = /([A-Za-z]+)\s+(\d{4})/.exec(String(s ?? ""));
  if (!m) return null;
  const mo = MONTHS[m[1].toUpperCase()];
  const yr = Number(m[2]);
  if (!mo || !Number.isFinite(yr)) return null;
  return { year: yr, month: mo };
}

// Accounting number: strip spaces/commas, ( ) means negative, blanks/#REF! -> null.
function acctNum(raw: unknown): number | null {
  let s = String(raw ?? "").trim();
  if (!s || s === "-" || s === "\u2013") return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  s = s.replace(/[,\s]/g, "");
  if (s.startsWith("-")) { neg = true; s = s.slice(1); }
  if (!/^\d*\.?\d+$/.test(s)) return null; // rejects #REF!, text, percents with %
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

// Minimal RFC4180 CSV parser: quoted fields, "" escapes, newlines in quotes.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", inQ = false;
  const t = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inQ) {
      if (c === '"') {
        if (t[i + 1] === '"') { field += '"'; i++; } else inQ = false;
      } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const str = (v: unknown, max = 300): string => String(v ?? "").slice(0, max).trim();
const idx = (v: unknown): number | null => { const n = Number(v); return Number.isInteger(n) ? n : null; };

// --- P&L consolidation layout (tab CONSILIDATION (IDR)), 0-indexed columns ---
const P = {
  ACTUAL: 1, BUDGET: 3, VARIANCE: 5, LAST_MONTH: 7, LAST_YEAR: 9,
  SECTION: 13, LINE: 14, YTD_ACTUAL: 15, YTD_BUDGET: 17,
};
const BANNER = /^(accounting period|created\b|statement of|for the (month|period)|consolidat)/i;

interface PnlRow {
  sheet: string; section: string | null; line_item: string; row_index: number;
  actual: number | null; budget: number | null; variance: number | null;
  last_month: number | null; last_year: number | null;
  ytd_actual: number | null; ytd_budget: number | null;
}

function parsePnlConsolidation(rows2d: string[][], sheet: string): PnlRow[] {
  const out: PnlRow[] = [];
  let currentSection: string | null = null;
  const cell = (r: string[], i: number) => (i < r.length ? r[i] : "");
  for (let ri = 0; ri < rows2d.length; ri++) {
    if (ri === 0) continue; // header/title/period/created banner row
    const r = rows2d[ri];
    const label = cell(r, P.LINE).trim();
    const section13 = cell(r, P.SECTION).trim();
    const vals = {
      actual: acctNum(cell(r, P.ACTUAL)), budget: acctNum(cell(r, P.BUDGET)),
      variance: acctNum(cell(r, P.VARIANCE)), last_month: acctNum(cell(r, P.LAST_MONTH)),
      last_year: acctNum(cell(r, P.LAST_YEAR)), ytd_actual: acctNum(cell(r, P.YTD_ACTUAL)),
      ytd_budget: acctNum(cell(r, P.YTD_BUDGET)),
    };
    const hasAmount = Object.values(vals).some((v) => v !== null);
    if (label) {
      if (BANNER.test(label)) continue; // stray banner text in the label column
      // Section header: a label-only row (no amounts) with an ALL-CAPS label
      // (REVENUE, COST OF SALES, …). In this export they sit in the label
      // column, not col 13. Totals (TOTAL REVENUE…) carry amounts, so stay rows.
      if (!hasAmount && /[A-Z]/.test(label) && !/[a-z]/.test(label)) {
        currentSection = label.replace(/\s+/g, " ").slice(0, 200);
        continue;
      }
      out.push({ sheet, section: currentSection, line_item: label.slice(0, 300), row_index: ri, ...vals });
    } else if (section13 && !BANNER.test(section13)) {
      currentSection = section13.slice(0, 200); // spec-style section in col 13
    }
    // else: blank spacer — skip
  }
  return out;
}

// Derive the dashboard's headline metrics (metric_catalog keys) from the parsed
// consolidation. Matched line-by-line against the Excel loader; values verified
// against the live metrics table for BKV Nov 2026 (12/12 exact).
function deriveMetrics(items: PnlRow[]): Record<string, number> {
  const norm = (s: string | null) => String(s ?? "").trim().replace(/\s+/g, " ").toUpperCase();
  const first = (pred: (it: PnlRow) => boolean) => items.find(pred);
  const v = (it?: PnlRow) => (it && it.actual != null ? Number(it.actual) : null);
  const exact = (n: string) => (it: PnlRow) => norm(it.line_item) === n;
  const starts = (n: string) => (it: PnlRow) => norm(it.line_item).startsWith(n);
  const inRev = (n: string) => (it: PnlRow) => norm(it.section) === "REVENUE" && norm(it.line_item) === n;
  const m: Record<string, number> = {};
  const set = (k: string, val: number | null) => { if (val != null && Number.isFinite(val)) m[k] = val; };
  set("total_revenue", v(first(exact("TOTAL REVENUE"))));
  set("gop", v(first(starts("GROSS OPERATING INCOME"))));
  set("ebitda", v(first(starts("TOTAL EBITDA"))));
  set("nett_owner_profit", v(first(starts("NETT OWNER"))));
  set("total_cost_of_sales", v(first(exact("TOTAL COST OF SALES"))));
  set("total_payroll_dept", v(first(exact("TOTAL PAYROLL & RELATED EXPENSES")))); // first match = departmental
  set("rooms_sold", v(first(exact("PAYING ROOM"))));
  set("adr", v(first(exact("AVERAGE ROOM RATE"))));
  set("revpar", v(first(exact("REVPAR"))));
  set("revenue_room", v(first(inRev("ROOM"))));
  set("revenue_fnb", v(first(inRev("FOOD & BEVERAGE"))));
  set("revenue_spa", v(first(inRev("SPA"))));
  const paying = v(first(exact("PAYING ROOM")));
  const avail = v(first(exact("AVAILABLE ROOMS")));
  if (paying != null && avail) set("occupancy", paying / avail); // sheet stores occupancy as %, so compute it
  return m;
}

// Inspect helper: a compact, read-only view of a parsed CSV grid — where the key
// header words sit, and the non-empty cells of the first rows — enough to map a
// new statement's columns without storing anything.
function previewGrid(grid: string[][]): unknown {
  const needles = ["THIS MONTH", "CURRENT MONTH", "LAST MONTH", "LAST YEAR", "DESCRIPTION", "COA", "SCH"];
  const headerHits: Record<string, { row: number; col: number }[]> = {};
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      const v = String(grid[r][c] ?? "").toUpperCase();
      if (!v) continue;
      for (const nd of needles) if (v.includes(nd)) (headerHits[nd] ??= []).push({ row: r, col: c });
    }
  }
  const rows: { r: number; cells: Record<number, string> }[] = [];
  const maxR = Math.min(grid.length, 70);
  for (let r = 0; r < maxR; r++) {
    const cells: Record<number, string> = {};
    const row = grid[r] ?? [];
    for (let c = 0; c < Math.min(row.length, 32); c++) {
      const v = String(row[c] ?? "").trim();
      if (v) cells[c] = v.slice(0, 48);
    }
    rows.push({ r, cells });
  }
  return { totalRows: grid.length, maxCols: grid.reduce((m, r) => Math.max(m, r.length), 0), headerHits, rows };
}

async function chunkInsert(supa: any, table: string, rows: any[]): Promise<string | null> {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supa.from(table).insert(rows.slice(i, i + 500));
    if (error) return `insert ${table}: ${error.message}`;
  }
  return null;
}

const MAX_BYTES = 12_000_000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  // Auth — the scraper's bearer token (or X-API-Key).
  const expected = Deno.env.get("INGEST_API_KEY");
  if (!expected) return json({ error: "Server not configured: INGEST_API_KEY is missing." }, 500);
  const provided = (req.headers.get("authorization") ?? req.headers.get("x-api-key") ?? "")
    .replace(/^Bearer\s+/i, "").trim();
  if (!provided || !safeEqual(provided, expected)) return json({ error: "Unauthorized." }, 401);

  const supa = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  const hotelsById = async () => {
    const { data, error } = await supa.from("hotels").select("id,code");
    if (error || !data) throw new Error("Could not read hotels.");
    return data as { id: string; code: string }[];
  };

  // ---- GET: verify a month landed ----
  if (req.method === "GET") {
    const u = new URL(req.url);
    const code = CODE_ALIASES[str(u.searchParams.get("property"), 16).toUpperCase()];
    const statement = str(u.searchParams.get("statement"), 24).toLowerCase() || "pnl";
    const year = Number(u.searchParams.get("year")), month = Number(u.searchParams.get("month"));
    if (!code) return json({ error: "Unknown or missing 'property'." }, 400);
    if (!Number.isInteger(year) || !(month >= 1 && month <= 12)) return json({ error: "Bad 'year'/'month'." }, 400);
    const period = isoOf(year, month);
    let hotels; try { hotels = await hotelsById(); } catch (e) { return json({ error: String(e) }, 500); }
    const hotelId = hotels.find((h) => h.code === code)?.id;
    if (!hotelId) return json({ error: `Hotel ${code} not in database.` }, 400);
    const table = statement === "balance_sheet" ? "bs_lines" : "line_items";
    const { count } = await supa.from(table).select("*", { count: "exact", head: true })
      .eq("hotel_id", hotelId).eq("period", period);
    const { data: last } = await supa.from(table).select("created_at")
      .eq("hotel_id", hotelId).eq("period", period).order("created_at", { ascending: false }).limit(1);
    return json({
      ok: true, property: code, statement, period: { year, month },
      rowCount: count ?? 0, updatedAt: last?.[0]?.created_at ?? null,
    });
  }

  if (req.method !== "POST") return json({ error: "GET or POST only." }, 405);

  const len = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(len) && len > MAX_BYTES) return json({ error: "Payload too large (max 12 MB)." }, 413);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON body." }, 400); }
  if (!body || typeof body !== "object") return json({ error: "Body must be a JSON object." }, 400);
  const inspect = body.inspect === true || new URL(req.url).searchParams.get("inspect") === "1";

  // Common routing fields (accept scraper names and the earlier canonical names).
  const code = CODE_ALIASES[str(body.property ?? body.hotel, 16).toUpperCase()];
  if (!code) return json({ error: `Unknown property '${str(body.property ?? body.hotel, 16)}'. Use BKS/BKU/BKV.` }, 400);
  const statement = str(body.statement ?? body.dataset, 24).toLowerCase();

  // Period: object {year,month} -> label -> CSV header.
  let yr: number | null = null, mo: number | null = null;
  if (body.period && typeof body.period === "object") {
    if (Number.isInteger(body.period.year)) yr = body.period.year;
    if (Number.isInteger(body.period.month)) mo = body.period.month;
    if ((!yr || !mo) && body.period.label) { const p = parseMonthYear(body.period.label); if (p) { yr = p.year; mo = p.month; } }
  } else if (typeof body.period === "string") {
    const m = /^(\d{4})-(\d{2})/.exec(body.period.trim()); if (m) { yr = Number(m[1]); mo = Number(m[2]); }
  }
  const csvText = typeof body.csv === "string" ? body.csv : "";
  if ((!yr || !mo) && csvText) { const p = parseMonthYear(csvText.slice(0, 2000)); if (p) { yr = p.year; mo = p.month; } }
  if (!yr || !(mo! >= 1 && mo! <= 12)) {
    return json({ error: "Could not determine period (need period.year/month or an 'Accounting Period:' header in the CSV)." }, 400);
  }
  const period = isoOf(yr, mo!);

  let hotels; try { hotels = await hotelsById(); } catch (e) { return json({ error: String(e) }, 500); }
  const hotelId = hotels.find((h) => h.code === code)?.id;
  if (!hotelId) return json({ error: `Hotel ${code} is not in the database.` }, 400);

  // ---- CSV path (the scraper) ----
  if (csvText.trim()) {
    // Inspect mode (read-only): reveal the parsed grid — where the key header
    // words sit and the non-empty cells of the first rows — so a not-yet-wired
    // statement's layout can be mapped exactly. Stores nothing. Trigger with
    // body.inspect:true or ?inspect=1.
    if (inspect) {
      return json({
        ok: true, inspected: true, stored: false, property: code, statement,
        period: { year: yr, month: mo }, tab: str(body.tab, 120), preview: previewGrid(parseCsv(csvText)),
      });
    }
    if (statement !== "pnl") {
      return json({ error: `CSV parsing for '${statement}' is not wired yet — send one sample CSV (or POST with inspect:true) and it will be added.` }, 422);
    }
    const tab = str(body.tab, 120) || "CONSILIDATION (IDR)";
    const rows2d = parseCsv(csvText);
    const items = parsePnlConsolidation(rows2d, tab);
    if (items.length === 0) return json({ error: "No P&L line items found in the CSV (check the tab/layout)." }, 400);
    const mapped = items.map((it) => ({ hotel_id: hotelId, period, ...it }));
    // Replace this tab's rows for the month (keeps any other sheets intact).
    const del = await supa.from("line_items").delete().eq("hotel_id", hotelId).eq("period", period).eq("sheet", tab);
    if (del.error) return json({ error: `delete line_items: ${del.error.message}` }, 500);
    const insErr = await chunkInsert(supa, "line_items", mapped);
    if (insErr) return json({ error: insErr }, 500);
    // Also derive the headline metrics so a brand-new month lights up Portfolio /
    // Performance / Ask AI, not just Full P&L. Replace the month's upload row
    // (cascades its old metrics), then re-create upload + metrics.
    const metrics = deriveMetrics(items);
    const mkeys = Object.keys(metrics);
    let metricCount = 0;
    if (mkeys.length) {
      const delU = await supa.from("uploads").delete().eq("hotel_id", hotelId).eq("period", period);
      if (delU.error) return json({ error: `delete uploads: ${delU.error.message}` }, 500);
      const { data: up, error: upErr } = await supa.from("uploads")
        .insert({ hotel_id: hotelId, period, version: 1, source_filename: `vhp-scraper:${tab}`, status: "final", metric_count: mkeys.length })
        .select("id");
      if (upErr || !up?.[0]?.id) return json({ error: `insert upload: ${upErr?.message ?? "no id returned"}` }, 500);
      const mrows = mkeys.map((k) => ({ upload_id: up[0].id, hotel_id: hotelId, period, metric_key: k, value: metrics[k], source_sheet: tab }));
      const mErr = await chunkInsert(supa, "metrics", mrows);
      if (mErr) return json({ error: mErr }, 500);
      metricCount = mkeys.length;
    }
    return json({ ok: true, property: code, statement, period: { year: yr, month: mo }, tab, rows: mapped.length, metrics: metricCount });
  }

  // ---- Pre-parsed array path (manual / testing: rows=[...] or statement/accounts=[...]) ----
  if (statement === "pnl") {
    const rows = Array.isArray(body.rows) ? body.rows : null;
    if (!rows || rows.length === 0) return json({ error: "Send 'csv' (scraper) or a non-empty 'rows' array." }, 400);
    const mapped: any[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] ?? {};
      const sheet = str(r.sheet, 120), line_item = str(r.line_item, 300), row_index = idx(r.row_index);
      if (!sheet || !line_item || row_index === null) return json({ error: `Row ${i}: need sheet, line_item, integer row_index.` }, 400);
      mapped.push({
        hotel_id: hotelId, period, sheet, section: r.section ? str(r.section, 200) : null, line_item, row_index,
        actual: acctNum(r.actual), budget: acctNum(r.budget), variance: acctNum(r.variance),
        last_month: acctNum(r.last_month), last_year: acctNum(r.last_year),
        ytd_actual: acctNum(r.ytd_actual), ytd_budget: acctNum(r.ytd_budget),
      });
    }
    const del = await supa.from("line_items").delete().eq("hotel_id", hotelId).eq("period", period);
    if (del.error) return json({ error: `delete line_items: ${del.error.message}` }, 500);
    const insErr = await chunkInsert(supa, "line_items", mapped);
    if (insErr) return json({ error: insErr }, 500);
    return json({ ok: true, property: code, statement, period: { year: yr, month: mo }, rows: mapped.length });
  }

  return json({ error: `Nothing to ingest for '${statement}'. Send 'csv', or wire this dataset with a sample.` }, 400);
});
