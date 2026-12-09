# Blue Karma — Finance Intelligence Platform · Build Plan

**Owner:** Putu Agnes Andika (ota@bluekarmasecrets.com)
**Properties:** BKDS (Seminyak), BKDU (Ubud), BKV (Nusa Dua)
**Status:** Phase 0 in progress · v1.1 · 2026-12-09

This is the working build plan. It supersedes the original
`Blue_Karma_Finance_Dashboard_-_Project_Plan_2.md` where they differ, and records
the four architecture decisions locked on 2026-12-09.

---

## 1. Locked decisions (2026-12-09)

| # | Decision | Choice |
|---|----------|--------|
| D1 | **ERM dashboard** | Yes — **Enterprise Risk Management** for hospitality (risk KRIs with green/amber/red thresholds). Built as **Phase 4**. See `ERM_DASHBOARD.md`. |
| D2 | **Frontend hosting** | **Static site** (React build → static files) on the **cPanel dedicated server**; all data in **Supabase**. Keeps the server light. See `DEPLOYMENT_CPANEL.md`. |
| D3 | **AI provider** | **Groq API** (user holds a key). Agent runs server-side (Supabase Edge Function or small API), never exposing the key to the browser. |
| D4 | **Excel parsing** | **Python service** on the dedicated server (openpyxl/pandas). The real P&L is large with many segment reports → needs real processing, not browser parsing. |

**Critical dependency:** the metric catalog and parser are built from a **real
sample P&L** the owner will provide. Phase 1 does not start until that file is in hand.

---

## 2. Infrastructure reality

- **Server:** Standard Dedicated NVMe 32, **cPanel/WHM on AlmaLinux 9**, root access, 1 TB NVMe, static IP `129.121.74.170`, Ashburn. (Referred to as "Bluehost" by the owner — it is a dedicated cPanel box, far more capable than shared hosting.)
- **Database:** **Supabase free tier** — 500 MB Postgres, 1 GB storage, 5 GB egress/mo, 2 active projects. Finance data is tiny (≈ <1 MB/year of metrics), so capacity is a non-issue. **One caveat:** free projects **pause after 7 days of inactivity**. Mitigation: a daily keep-alive ping now; upgrade to Pro ($25/mo, no pause) when this goes to real owner use. Sources: supabase.com/pricing.

---

## 3. Target architecture

```
          ┌──────────────────────────────────────────────┐
Browser ──│ React SPA (static build)                     │
          │ TanStack Router · Tailwind v4 · shadcn/ui    │
          │ Recharts · "Quiet Luxury" design system      │
          └───────┬───────────────────────┬──────────────┘
      served from │ (static files)        │ HTTPS (anon key + RLS)
  ┌───────────────┴──────────┐   ┌─────────┴───────────────────────┐
  │ cPanel dedicated server  │   │ Supabase                        │
  │ public_html + Nginx/TLS  │   │ Postgres · Auth · Storage · RLS │
  │                          │   │ Edge Functions (AI, server fns) │
  │ ┌──────────────────────┐ │   └─────────┬───────────────────────┘
  │ │ Parser service       │ │             │ writes metrics (service role)
  │ │ Python: openpyxl +   │─┼─────────────┘
  │ │ pandas, FastAPI      │ │
  │ └──────────────────────┘ │   ┌─────────────────────────────────┐
  └──────────────────────────┘   │ Groq API (LLM) ◄── Edge Function│
                                  └─────────────────────────────────┘
```

**Why this shape**
- Static frontend = trivial, robust cPanel deploy; nothing to crash, nothing to patch.
- Supabase = Postgres + auth + storage + row-level security without running a DB server.
- Parser as its own Python service = reuses existing openpyxl logic, isolates Excel edge-cases, scales with file size.
- AI calls go through a server-side function so the Groq key never ships to the browser.

---

## 4. Repository layout

```
financedashboard/
├─ apps/
│  └─ web/            # React SPA (Vite + TanStack Router). Builds to apps/web/dist.
├─ services/
│  └─ parser/         # Python FastAPI: P&L extraction + quality scoring (Phase 1)
├─ packages/
│  └─ metric-catalog/ # shared USALI metric definitions (seeded from real P&L)
├─ supabase/
│  └─ migrations/     # SQL schema (0001_init.sql live)
├─ infra/             # cPanel deploy + keep-alive scripts
├─ docs/              # this plan, ERM design, deployment, schema notes
└─ .github/workflows/ # CI (build + typecheck + tests)
```

---

## 5. Data model

See `supabase/migrations/0001_init.sql` for the live DDL. Core tables:
`profiles`, `hotels`, `metric_catalog`, `uploads`, `metrics` (with `source_cell`),
`budgets` (BP2027), `audit_findings`, `commentary`, `comparisons`.
ERM tables are added in Phase 4 (see `ERM_DASHBOARD.md` §4).

The frontend currently reads synthetic data through `apps/web/src/data/finance.ts`.
Phase 2 swaps that module's functions for Supabase queries — screens don't change.

---

## 6. Phased roadmap

Each phase ships something usable and has a Definition of Done (DoD).

### Phase 0 — Foundation  *(in progress)*
- [x] Port scratch UI into `apps/web` as a clean static SPA (builds, typechecks, tests pass).
- [x] Supabase schema (`0001_init.sql`) + web Supabase client + `.env.example`.
- [ ] Create Supabase project; apply migration; seed 3 hotels.
- [ ] Auth (email/password, single-tenant) + protected routes.
- [ ] Deploy static build to cPanel over TLS; CI green.
- **DoD:** login works; the app is live on the server reading an empty Supabase.

### Phase 1 — Ingestion  *(blocked on sample P&L)*
- Freeze the metric catalog from the real workbook; seed `metric_catalog`.
- Python parser service: auto-detect hotel/period/format, extract metrics by cell map,
  record `source_cell`, quality score /100, validation gate, versioning.
- Upload Center wired to real upload + history.
- **DoD:** a real BKDS/BKDU/BKV P&L → metrics stored with source cells + quality score.

### Phase 2 — Core dashboards on real data
- Swap `finance.ts` for Supabase queries; vs-budget / vs-LY; portfolio + per-property.
- **UI/UX uplift** beyond the prototype (see §7).
- **DoD:** dashboards reproduce one real closed month; Executive/Analyst, responsive, dark mode.

### Phase 3 — Audit & Trust
- 5-layer pipeline, findings store + UI, confidence roll-up, acknowledge/resolve.
- **DoD:** a deliberately broken file is caught and explained at the right layer.

### Phase 4 — ERM dashboard  *(see ERM_DASHBOARD.md)*
- Risk categories × property heat map, KRI tiles, configurable appetite thresholds, alerts.
- **DoD:** each KRI shows value vs threshold with trend; a breach raises a flagged alert.

### Phase 5 — AI agent (Groq)
- Read-only metric view → summaries, natural-language Q&A, draft BP from current data.
- **DoD:** "why did profit miss in October?" answered with numbers + a drafted budget line.

### Phase 6 — Export, alerts, polish
- PDF/Excel export in house style, threshold email/push alerts, forecast/pace, reconciliation seam.

---

## 7. UI/UX uplift goals (beyond the prototype)

The ported prototype is the baseline. Improvements to layer in during Phase 2:
- Executive ↔ Analyst toggle as the primary density control (U1).
- Drill-down from any KPI/heatmap cell to breakdown + source cell (U2, F4).
- One status colour scale everywhere, never colour alone (U3) — already centralised in `finance-format.ts`.
- Responsive + dark mode, skeleton/empty/error states (U4, U5).
- Global period control: This Month / YTD / MoM / YoY / custom (U8).
- One-click PDF/Excel export in house style (U7).

---

## 8. Open items

- ⚑ Provide the **real sample P&L** (unblocks Phase 1 + metric catalog).
- ⚑ Confirm **BP 2027** source: imported workbook vs entered in-app.
- ⚑ Domain/subdomain on the server for the app (e.g. `finance.dijiwasanctuaries.com`).
- ⚑ Groq model choice + monthly cost ceiling for the AI agent.
- ⚑ Single-tenant now; revisit multi-tenant if offered to other hotels later.
