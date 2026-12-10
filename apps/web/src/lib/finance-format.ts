/** Full rupiah, grouped with thousands separators — e.g. "Rp 164,759,829". */
export function idr(v: number): string {
  const sign = v < 0 ? "−" : "";
  return `${sign}Rp ${Math.round(Math.abs(v)).toLocaleString("en-US")}`;
}

/** Compact rupiah for tight spaces like chart axis ticks — e.g. "Rp 1.35 B". */
export function idrCompact(v: number): string {
  const a = Math.abs(v);
  const sign = v < 0 ? "−" : "";
  if (a >= 1e9) return `${sign}Rp ${(a / 1e9).toFixed(2)} B`;
  if (a >= 1e6) return `${sign}Rp ${(a / 1e6).toFixed(1)} M`;
  if (a >= 1e3) return `${sign}Rp ${(a / 1e3).toFixed(0)} K`;
  return `${sign}Rp ${a.toFixed(0)}`;
}
export const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`;
export const num = (v: number) => Math.round(v).toLocaleString("en-US");

export type Status = "ahead" | "watch" | "behind";
/** One status scale for every delta: ahead of plan, within 5% (watch), or behind. */
export function variance(actual: number, ref: number, higherIsBetter = true) {
  const d = ref === 0 ? 0 : (actual - ref) / Math.abs(ref);
  const good = higherIsBetter ? d : -d;
  const status: Status = good >= 0 ? "ahead" : good > -0.05 ? "watch" : "behind";
  return { delta: d, status };
}
export const signedPct = (d: number) => `${d >= 0 ? "+" : "−"}${Math.abs(d * 100).toFixed(1)}%`;
