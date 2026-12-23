// Supabase Edge Function: "ingest" — the API your VHP scraper posts to.
//
// Your scraper pulls the monthly numbers out of VHP and POSTs them here as JSON.
// This function authenticates the caller with a shared API key, validates the
// (untrusted) payload, and writes it idempotently into the dashboard tables:
//   dataset "pnl"           -> line_items              (the full P&L)
//   dataset "balance_sheet" -> bs_lines / bs_schedule_items / bs_accounts
// Once a month is ingested, the dashboard shows it and the Download buttons
// regenerate the styled workbook — so one POST feeds both the dashboard and the
// Excel. The service-role key never leaves the server; the scraper only ever
// holds the ingest API key.
//
// Secrets (set with `supabase secrets set`):
//   INGEST_API_KEY — required. A long random string the scraper sends in the
//                    `X-API-Key` header. Generate with: openssl rand -hex 32
//   ALLOWED_ORIGIN — optional. Only matters for browser callers; the scraper is
//                    server-side so it is not CORS-gated. Defaults to "*".
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected automatically.
//
// Deploy WITHOUT the JWT gate (the API key is the gate):
//   supabase functions deploy ingest --no-verify-jwt --project-ref <ref>
//
// Request (one hotel + one month + one dataset per call):
//   POST /functions/v1/ingest
//   Headers: X-API-Key: <INGEST_API_KEY>,  Content-Type: application/json
//   Body (pnl):
//     { "hotel": "BKS", "period": "2026-12", "dataset": "pnl",
//       "rows": [ { "sheet": "F&B", "section": "REVENUE",
//                   "line_item": "Food Revenue", "row_index": 12,
//                   "actual": 123456, "budget": 130000, "variance": -6544,
//                   "last_month": 120000, "last_year": 110000,
//                   "ytd_actual": 1200000, "ytd_budget": 1300000 }, ... ] }
//   Body (balance_sheet): same hotel/period, dataset "balance_sheet", with
//     "statement": [ { currency, side, section, line_item, sch_ref, row_index,
//                      this_month, last_month, is_total }, ... ],
//     "schedules": [ { schedule, schedule_title, section, line_item, row_index,
//                      current_month, last_month, is_total }, ... ],
//     "accounts":  [ { coa_group, coa_code, description, row_index,
//                      current_month, last_month, last_year }, ... ]
// Response: { ok, hotel, period, dataset, loaded: { <table>: <count>, ... } }
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigin = Deno.env.get("ALLOWED_ORIGIN") ?? "*";
const cors = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, x-api-key, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Constant-time compare so the API key can't be guessed by timing.
function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a), bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

// Accept the canonical codes and the legacy VHP/report tokens.
const CODE_ALIASES: Record<string, string> = {
  BKDS: "BKS", BKDU: "BKU", BKDV: "BKV", BKS: "BKS", BKU: "BKU", BKV: "BKV",
};

// "2026-12" or "2026-12-01" -> "2026-12-01" (first of month). null if invalid.
function resolvePeriod(s: string): string | null {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(s.trim());
  if (!m) return null;
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  return `${m[1]}-${m[2]}-01`;
}

// Tolerant number coercion: numbers pass through; strings like "1,234" parse;
// blanks / nulls / non-numeric ("#REF!") become null (stored as NULL).
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : null;
};
const str = (v: unknown, max = 300): string => String(v ?? "").slice(0, max).trim();
const idx = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
};

const MAX_ROWS = 6000;          // per dataset array; one hotel-month is ~100–600
const MAX_BYTES = 8_000_000;    // ~8 MB payload ceiling

async function chunkInsert(supa: any, table: string, rows: any[]): Promise<string | null> {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supa.from(table).insert(rows.slice(i, i + 500));
    if (error) return `insert ${table}: ${error.message}`;
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  // 1) Auth — the scraper's API key. The service role is never exposed; this key
  // is the only credential the scraper holds, and it gates all writes.
  const expected = Deno.env.get("INGEST_API_KEY");
  if (!expected) return json({ error: "Server not configured: INGEST_API_KEY is missing." }, 500);
  const provided = (req.headers.get("x-api-key")
    ?? req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!provided || !safeEqual(provided, expected)) return json({ error: "Unauthorized." }, 401);

  // 2) Size guard before parsing.
  const len = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(len) && len > MAX_BYTES) return json({ error: "Payload too large (max 8 MB)." }, 413);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON body." }, 400); }
  if (!body || typeof body !== "object") return json({ error: "Body must be a JSON object." }, 400);

  // 3) Common fields.
  const rawHotel = str(body.hotel, 16).toUpperCase();
  const code = CODE_ALIASES[rawHotel];
  if (!code) return json({ error: `Unknown hotel '${str(body.hotel, 16)}'. Use BKS, BKU or BKV.` }, 400);
  const period = resolvePeriod(str(body.period, 16));
  if (!period) return json({ error: `Invalid period '${str(body.period, 16)}'. Use "YYYY-MM".` }, 400);
  const dataset = str(body.dataset, 24).toLowerCase();

  const supa = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // Resolve hotel code -> id.
  const { data: hotels, error: hErr } = await supa.from("hotels").select("id,code");
  if (hErr || !hotels) return json({ error: "Could not read hotels." }, 500);
  const hotelId = hotels.find((h: any) => h.code === code)?.id;
  if (!hotelId) return json({ error: `Hotel ${code} is not in the database.` }, 400);

  // 4) Dataset handlers. Each is idempotent: the month is deleted, then
  // re-inserted, so re-posting a corrected month is always safe.
  if (dataset === "pnl") {
    const rows = Array.isArray(body.rows) ? body.rows : null;
    if (!rows || rows.length === 0) return json({ error: "pnl needs a non-empty 'rows' array." }, 400);
    if (rows.length > MAX_ROWS) return json({ error: `Too many rows (${rows.length} > ${MAX_ROWS}).` }, 413);

    const mapped: any[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] ?? {};
      const sheet = str(r.sheet, 120);
      const line_item = str(r.line_item, 300);
      const row_index = idx(r.row_index);
      if (!sheet || !line_item || row_index === null) {
        return json({ error: `Row ${i}: pnl rows need 'sheet', 'line_item' and an integer 'row_index'.` }, 400);
      }
      mapped.push({
        hotel_id: hotelId, period, sheet,
        section: r.section != null && str(r.section, 200) ? str(r.section, 200) : null,
        line_item, row_index,
        actual: num(r.actual), budget: num(r.budget), variance: num(r.variance),
        last_month: num(r.last_month), last_year: num(r.last_year),
        ytd_actual: num(r.ytd_actual), ytd_budget: num(r.ytd_budget),
      });
    }
    const del = await supa.from("line_items").delete().eq("hotel_id", hotelId).eq("period", period);
    if (del.error) return json({ error: `delete line_items: ${del.error.message}` }, 500);
    const insErr = await chunkInsert(supa, "line_items", mapped);
    if (insErr) return json({ error: insErr }, 500);
    return json({ ok: true, hotel: code, period, dataset, loaded: { line_items: mapped.length } });
  }

  if (dataset === "balance_sheet") {
    const statement = Array.isArray(body.statement) ? body.statement : [];
    const schedules = Array.isArray(body.schedules) ? body.schedules : [];
    const accounts = Array.isArray(body.accounts) ? body.accounts : [];
    if (statement.length === 0 && accounts.length === 0) {
      return json({ error: "balance_sheet needs a 'statement' and/or 'accounts' array." }, 400);
    }
    if (statement.length > MAX_ROWS || schedules.length > MAX_ROWS * 2 || accounts.length > MAX_ROWS) {
      return json({ error: "Too many rows in one of statement/schedules/accounts." }, 413);
    }

    const bsLines: any[] = [];
    for (let i = 0; i < statement.length; i++) {
      const r = statement[i] ?? {};
      const line_item = str(r.line_item, 300);
      const row_index = idx(r.row_index);
      if (!line_item || row_index === null) {
        return json({ error: `statement[${i}]: needs 'line_item' and an integer 'row_index'.` }, 400);
      }
      bsLines.push({
        hotel_id: hotelId, period,
        currency: str(r.currency, 8).toUpperCase() === "USD" ? "USD" : "IDR",
        side: str(r.side, 12).toLowerCase() === "liability" ? "liability" : "asset",
        section: r.section != null && str(r.section, 200) ? str(r.section, 200) : null,
        line_item,
        sch_ref: r.sch_ref != null && str(r.sch_ref, 16) ? str(r.sch_ref, 16) : null,
        row_index,
        this_month: num(r.this_month), last_month: num(r.last_month),
        is_total: Boolean(r.is_total),
      });
    }

    const bsSched: any[] = [];
    for (let i = 0; i < schedules.length; i++) {
      const r = schedules[i] ?? {};
      const line_item = str(r.line_item, 300);
      const row_index = idx(r.row_index);
      const schedule = str(r.schedule, 16);
      if (!schedule || !line_item || row_index === null) {
        return json({ error: `schedules[${i}]: needs 'schedule', 'line_item' and an integer 'row_index'.` }, 400);
      }
      bsSched.push({
        hotel_id: hotelId, period, schedule,
        schedule_title: r.schedule_title != null && str(r.schedule_title, 200) ? str(r.schedule_title, 200) : null,
        section: r.section != null && str(r.section, 200) ? str(r.section, 200) : null,
        line_item, row_index,
        current_month: num(r.current_month), last_month: num(r.last_month),
        is_total: Boolean(r.is_total),
      });
    }

    const bsAcct: any[] = [];
    for (let i = 0; i < accounts.length; i++) {
      const r = accounts[i] ?? {};
      const row_index = idx(r.row_index);
      if (row_index === null) {
        return json({ error: `accounts[${i}]: needs an integer 'row_index'.` }, 400);
      }
      bsAcct.push({
        hotel_id: hotelId, period,
        coa_group: r.coa_group != null && str(r.coa_group, 200) ? str(r.coa_group, 200) : null,
        coa_code: r.coa_code != null && str(r.coa_code, 60) ? str(r.coa_code, 60) : null,
        description: r.description != null && str(r.description, 300) ? str(r.description, 300) : null,
        row_index,
        current_month: num(r.current_month), last_month: num(r.last_month), last_year: num(r.last_year),
      });
    }

    for (const t of ["bs_lines", "bs_schedule_items", "bs_accounts"]) {
      const del = await supa.from(t).delete().eq("hotel_id", hotelId).eq("period", period);
      if (del.error) return json({ error: `delete ${t}: ${del.error.message}` }, 500);
    }
    for (const [t, rows] of [["bs_lines", bsLines], ["bs_schedule_items", bsSched], ["bs_accounts", bsAcct]] as const) {
      if (rows.length) {
        const insErr = await chunkInsert(supa, t, rows);
        if (insErr) return json({ error: insErr }, 500);
      }
    }
    return json({
      ok: true, hotel: code, period, dataset,
      loaded: { bs_lines: bsLines.length, bs_schedule_items: bsSched.length, bs_accounts: bsAcct.length },
    });
  }

  return json({ error: `Unknown dataset '${dataset}'. Use 'pnl' or 'balance_sheet'.` }, 400);
});
