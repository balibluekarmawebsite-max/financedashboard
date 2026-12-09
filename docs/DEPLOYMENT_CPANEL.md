# Deployment — cPanel dedicated server + Supabase

Server: cPanel/WHM on AlmaLinux 9, root access, IP `129.121.74.170`.

## 1. Frontend (static SPA) → cPanel

The React app builds to **static files** — no Node process needed for the frontend.

```bash
cd apps/web
# set the two public vars for the build
VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... npm run build
# produces apps/web/dist/
```

Upload `apps/web/dist/` to the site's `public_html` (cPanel File Manager, or rsync/SFTP).
Because it's a client-side router, add a SPA fallback so deep links work. In
`public_html/.htaccess` (Apache, the cPanel default):

```apache
<IfModule mod_rewrite.c>
  RewriteEngine On
  RewriteBase /
  RewriteRule ^index\.html$ - [L]
  RewriteCond %{REQUEST_FILENAME} !-f
  RewriteCond %{REQUEST_FILENAME} !-d
  RewriteRule . /index.html [L]
</IfModule>
```

TLS: cPanel → **SSL/TLS Status** → run AutoSSL for the domain. Point a subdomain
(e.g. `finance.…`) at the box and deploy there.

## 2. Database → Supabase

1. Create a project at supabase.com (free tier).
2. Apply the schema: SQL Editor → paste `supabase/migrations/0001_init.sql` → run.
   (Or use the Supabase CLI: `supabase db push`.)
3. Copy **Project URL** and **anon public key** into the build env vars above.
4. Keep-alive (free tier pauses after 7 days idle): add `infra/keepalive.sh` to cron
   (WHM → Cron, daily) hitting a trivial Supabase REST endpoint. Upgrade to Pro to remove.

## 3. Parser service (Python) → systemd on the box (Phase 1)

With root you don't need CloudLinux's Node app feature. Run the parser as a service:

```bash
# /opt/bk-parser  (deploy target)
python3.11 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
# run FastAPI under uvicorn on localhost only
uvicorn app:app --host 127.0.0.1 --port 8800
```

Front it with the existing Apache/Nginx as a reverse proxy on a subdomain
(e.g. `parser.…` → `127.0.0.1:8800`), protected by an API token. The parser uses the
Supabase **service-role** key (server-side only) to write metrics. Full steps land with
Phase 1 once the service exists.

## 4. AI agent (Groq) → Supabase Edge Function (Phase 5)

The agent runs as a Supabase Edge Function (Deno) or a small route on the parser box, so
the **Groq API key stays server-side** (Edge Function secret / server `.env`). The browser
calls the function; the function queries a read-only metric view and calls Groq.

## 5. CI

`.github/workflows/ci.yml` runs build + typecheck + tests on every push. Deploy stays
manual (upload `dist/`) until we add an automated rsync/FTP deploy step.
