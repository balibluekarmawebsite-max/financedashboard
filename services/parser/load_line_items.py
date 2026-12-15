"""Load full-fidelity P&L line items into Supabase (the `line_items` table).

For each P&L workbook: detect the hotel and reporting month, extract every line
item with extract_full.py, and load them. Idempotent per (hotel, period): the
existing rows for that month are deleted, then re-inserted, so re-running loads
a clean set.

Run 0005_line_items.sql first (creates the table).

Auth: same model as load_supabase.py — the Secret (service_role) key writes.
Pass it as SUPABASE_KEY; in this cloud session the egress proxy injects it, so a
placeholder apikey is fine. The key is never written here or passed on the CLI.

Usage:
  SUPABASE_KEY=sb_secret_xxx \
  python load_line_items.py --url https://<ref>.supabase.co <file-or-folder> [...] [--dry-run]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request

from extract_full import detect_period, extract_line_items, VALUE_FIELDS

# Filename token → canonical hotel code (handles the legacy BKD* names).
CODE_ALIASES = {
    "BKDS": "BKS", "BKDU": "BKU", "BKDV": "BKV",
    "BKS": "BKS", "BKU": "BKU", "BKV": "BKV",
}
_EXTS = (".xls", ".xlsx", ".xlsm")


def detect_code(filename: str) -> str | None:
    up = filename.upper()
    # Longest tokens first so BKDU matches before BKU.
    for token in sorted(CODE_ALIASES, key=len, reverse=True):
        if token in up:
            return CODE_ALIASES[token]
    return None


class Supa:
    def __init__(self, url: str, dry: bool = False):
        self.url = url.rstrip("/")
        self.dry = dry
        self.key = os.environ.get("SUPABASE_KEY", "proxy-injected")

    def _req(self, method: str, path: str, body=None, prefer=None):
        url = f"{self.url}/rest/v1/{path}"
        headers = {"apikey": self.key, "Content-Type": "application/json"}
        if prefer:
            headers["Prefer"] = prefer
        if self.dry and method in ("POST", "DELETE", "PATCH"):
            return {"_dry": True, "method": method, "path": path,
                    "n": len(body) if isinstance(body, list) else 1}
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                raw = r.read().decode()
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"{method} {path} -> {e.code}: {e.read().decode()[:300]}")

    def hotels(self) -> dict[str, str]:
        return {r["code"]: r["id"] for r in self._req("GET", "hotels?select=id,code")}

    def delete_month(self, hotel_id: str, period: str):
        self._req("DELETE", f"line_items?hotel_id=eq.{hotel_id}&period=eq.{period}")

    def insert(self, rows: list[dict]):
        # chunk to keep each request modest
        for i in range(0, len(rows), 500):
            self._req("POST", "line_items", rows[i:i + 500], prefer="return=minimal")


def _usable(name: str) -> bool:
    # Real workbook, not a macOS resource fork (._foo) or a lock/temp file (~$foo).
    return (
        name.lower().endswith(_EXTS)
        and not name.startswith("~")
        and not name.startswith("._")
    )


def gather(paths: list[str]) -> list[str]:
    files: list[str] = []
    for p in paths:
        if os.path.isdir(p):
            for root, dirs, names in os.walk(p):
                # Don't descend into macOS metadata folders.
                dirs[:] = [d for d in dirs if d != "__MACOSX"]
                for n in names:
                    if _usable(n):
                        files.append(os.path.join(root, n))
        elif _usable(os.path.basename(p)):
            files.append(p)
    return sorted(files)


def _ext_rank(name: str) -> int:
    # Prefer the modern format when the same month exists twice.
    return 1 if name.lower().endswith((".xlsx", ".xlsm")) else 0


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("paths", nargs="+", help="P&L workbook(s) or folder(s)")
    ap.add_argument("--url", required=True)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)

    supa = Supa(args.url, dry=args.dry_run)
    id_by_code = {} if args.dry_run else supa.hotels()

    # Pass 1 — read every workbook; collect one candidate per file.
    candidates: list[dict] = []
    errors = 0
    for path in gather(args.paths):
        name = os.path.basename(path)
        code = detect_code(name)
        if not code:
            print(f"SKIP {name}: could not detect hotel code")
            continue
        try:
            period = detect_period(path)
            if not period:
                print(f"SKIP {name}: could not detect accounting period")
                continue
            items = extract_line_items(path)
        except Exception as e:  # keep the batch going; report the bad file
            errors += 1
            print(f"ERR  {name}: {type(e).__name__}: {str(e)[:160]}")
            continue
        if not items:
            print(f"SKIP {name}: no line items extracted")
            continue
        candidates.append(
            {"code": code, "period": period, "name": name, "items": items,
             "score": (len(items), _ext_rank(name))}
        )

    # Pass 2 — one winner per (hotel, month); a whole month is deleted then
    # reinserted, so two files for one month must not both load.
    best: dict[tuple[str, str], dict] = {}
    for c in candidates:
        key = (c["code"], c["period"])
        if key not in best or c["score"] > best[key]["score"]:
            if key in best:
                print(f"DUP  {c['code']} {c['period']}: keeping richer file, "
                      f"dropping {best[key]['name']}")
            best[key] = c
        else:
            print(f"DUP  {c['code']} {c['period']}: dropping {c['name']} "
                  f"(kept {best[key]['name']})")

    # Pass 3 — load the winners.
    total = 0
    for key in sorted(best):
        c = best[key]
        code, period = key
        hotel_id = id_by_code.get(code, f"<{code}>")
        rows = [
            {
                "hotel_id": hotel_id, "period": period,
                "sheet": it.sheet, "section": it.section or None,
                "line_item": it.line_item, "row_index": it.row_index,
                **{f: it.values.get(f) for f in VALUE_FIELDS},
            }
            for it in c["items"]
        ]
        if args.dry_run:
            print(f"DRY  {code} {period}: would load {len(rows)} line items from {c['name']}")
        else:
            supa.delete_month(hotel_id, period)
            supa.insert(rows)
            print(f"OK   {code} {period}: loaded {len(rows)} line items from {c['name']}")
        total += len(rows)

    tail = f" ({errors} file(s) errored)" if errors else ""
    print(f"\n{len(best)} hotel-months. "
          f"{'Would load' if args.dry_run else 'Loaded'} {total} line items.{tail}")


if __name__ == "__main__":
    sys.exit(main())
