# Blue Karma — Finance Intelligence Platform

Multi-property hotel finance dashboard for Blue Karma / Dijiwa Sanctuaries
(BKDS · BKDU · BKV). Turns each hotel's monthly Excel P&L into comparable,
portfolio-level intelligence, with an Enterprise Risk Management (ERM) dashboard
and a Groq-powered AI agent.

## Architecture (summary)

- **Frontend** — React SPA (Vite + TanStack Router, Tailwind v4, shadcn/ui, Recharts),
  built to **static files** and served from the **cPanel dedicated server**.
- **Database/Auth** — **Supabase** (Postgres + Auth + Storage + Row-Level Security).
- **Parser** — **Python** service (openpyxl/pandas) on the server, turns P&L workbooks
  into stored metrics.
- **AI agent** — **Groq** via a server-side function (summaries, Q&A, draft budgets).

Full plan: [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) ·
ERM design: [`docs/ERM_DASHBOARD.md`](docs/ERM_DASHBOARD.md) ·
Deploy: [`docs/DEPLOYMENT_CPANEL.md`](docs/DEPLOYMENT_CPANEL.md)

## Layout

```
apps/web/            React SPA  (static build → cPanel public_html)
services/parser/     Python P&L parser  (Phase 1)
packages/metric-catalog/  shared USALI metric definitions
supabase/migrations/ Postgres schema
infra/               deploy + keep-alive scripts
docs/                plan, ERM, deployment
```

## Develop the web app

```bash
cd apps/web
npm install
cp .env.example .env.local   # fill in Supabase URL + anon key (optional until Phase 2)
npm run dev                  # http://localhost:5173
npm run build                # static output in apps/web/dist
npm run typecheck && npm test
```

Until Supabase is wired (Phase 2), screens render from synthetic data in
`apps/web/src/data/finance.ts`.

## Status

Phase 0 (foundation) in progress. See the plan for the phase-by-phase roadmap.
