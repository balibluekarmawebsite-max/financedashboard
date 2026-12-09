import { createClient } from "@supabase/supabase-js";

// Static SPA: these are injected at build time (Vite only exposes VITE_* vars to
// the browser). The anon key is public by design — all access is gated by Postgres
// Row-Level Security. Never put the service-role key here; it belongs only in the
// parser service and Supabase Edge Functions.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(url && anonKey);

// A no-op-safe client: when env is absent (e.g. the current sample-data build),
// screens fall back to src/data/finance.ts instead of crashing.
export const supabase =
  isSupabaseConfigured
    ? createClient(url!, anonKey!, {
        auth: { persistSession: true, autoRefreshToken: true },
      })
    : null;
