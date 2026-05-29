# net-worth-tracker

A personal net-worth dashboard + OBS stream overlay, backed by Plaid and a
Supabase (Postgres) database. Deployable to Vercel.

- **Public dashboard** at `/` — net-worth headline, a net-worth-over-time chart,
  debt/asset accounts with live-ticking interest, and recent activity. Reads
  only sanitized data, so it's safe to share publicly.
- **OBS overlay** at `/widget` — transparent 420×220 panel for a browser source.
- **Admin** at `/import` (and the write APIs) — password-protected. Used to sync
  Plaid, import CSVs, and reset data.

## Privacy model

This app is designed to be deployed publicly (e.g. as a portfolio project)
without leaking anything sensitive:

- **Public read path (`/api/public`)** returns only balances, APRs, account
  names, the net-worth series, and transaction descriptions/amounts. It is
  sanitized in `lib/public.ts`, which:
  - strips account-number fragments / masks from account names,
  - remaps internal IDs (which embed Plaid account IDs) to opaque ones,
  - omits Plaid item/account/institution IDs entirely.
- **Plaid access tokens** are stored in `plaid_items.access_token` and are
  **never** included in any vault object returned to a client — only the server
  reads them when calling Plaid (`lib/store.ts`).
- **Everything that writes** (raw `/api/data`, `/api/plaid/*`, `/api/import`,
  the `/import` page) is gated by `proxy.ts` behind a password.
- **The repo contains no real data.** `lib/seed.ts` is fake demo data; your real
  balances live only in your private Supabase database.

## Run locally

```bash
cd ~/Documents/net-worth-tracker
npm install
cp .env.example .env.local   # then fill in the values below
npm run dev
```

Open http://localhost:3000 (public dashboard) and http://localhost:3000/import
(admin — you'll be asked for the password).

## Environment variables

See `.env.example`. You need:

| Var | What |
|---|---|
| `PLAID_CLIENT_ID` / `PLAID_SECRET` / `PLAID_ENV` | Plaid keys (start with `sandbox`) |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | Supabase project URL + service-role key |
| `ADMIN_PASSWORD` | Password for the admin surface |
| `AUTH_SECRET` | Random 32+ byte string to sign the session cookie (`openssl rand -base64 32`) |

`.env.local` is gitignored. On Vercel, set the same vars under
**Project → Settings → Environment Variables**.

## Database setup (Supabase)

1. In the Vercel dashboard: **Storage → Create → Supabase** (or create a project
   at [supabase.com](https://supabase.com)). The Vercel integration auto-injects
   `SUPABASE_URL` and the keys into your project.
2. In Supabase: **SQL Editor → New query →** paste the contents of
   [`supabase/schema.sql`](supabase/schema.sql) → **Run**. This creates the
   tables with Row Level Security enabled and no public policies, so the
   database is reachable only via the server's service-role key.
3. Locally, copy `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`
   (Supabase → Settings → API) into `.env.local`.

On first load with an empty database, the app bootstraps the demo seed.

## Plaid setup

1. Sign up at [dashboard.plaid.com](https://dashboard.plaid.com/signup).
2. Developers → Keys → copy `client_id` and your `Sandbox secret` into the env.
3. In sandbox, link any bank with username `user_good` / password `pass_good`.
4. Hit **sync** to pull balances + transactions.

To use real accounts, switch `PLAID_ENV` to `production` and use your production
secret (requires Plaid production access).

## Deploy to Vercel

1. Push this repo to GitHub.
2. Import it in Vercel.
3. Add the Supabase storage integration (auto-sets the Supabase vars).
4. Add `PLAID_*`, `ADMIN_PASSWORD`, and `AUTH_SECRET` env vars.
5. Run `supabase/schema.sql` once (above).
6. Deploy.

## OBS browser source

1. OBS → Sources → `+` → Browser.
2. URL: your deployed `/widget` URL (or `http://localhost:3000/widget`).
3. Width 420, Height 220.

The widget reads `/api/public` and ticks interest every second.

## Files

| Path | Purpose |
|---|---|
| `app/page.tsx` | Public dashboard (sanitized data) |
| `app/widget/page.tsx` | Public OBS overlay (sanitized data) |
| `app/login/page.tsx` | Admin password form |
| `app/import/page.tsx` | Admin CSV import (gated) |
| `app/api/public/route.ts` | Sanitized public read endpoint |
| `app/api/data/route.ts` | Full vault GET/PUT/DELETE (gated) |
| `app/api/plaid/*` | Plaid link/exchange/sync/unlink/items (gated) |
| `app/api/import/route.ts` | CSV import (gated) |
| `app/api/login/route.ts` · `logout` | Session login/logout |
| `proxy.ts` | Route gating (Next 16's renamed middleware) |
| `lib/auth.ts` | HMAC-signed session cookie helpers |
| `lib/store.ts` | Supabase-backed vault + token storage |
| `lib/supabase.ts` | Server Supabase client (service role) |
| `lib/public.ts` | Sanitization for the public read path |
| `lib/usePublicVault.ts` | Read-only client hook (public pages) |
| `lib/useVault.ts` | Client hook for the admin/editing path |
| `lib/plaid.ts` | Plaid server client |
| `lib/seed.ts` | Demo seed data (no real data) |
| `supabase/schema.sql` | Database schema |

## Notes / not done yet

- **Plaid connect UI.** The exchange/sync APIs exist, but the in-app "Connect
  institution" button isn't built yet; linking is done via the API for now.
- **Plaid webhooks.** Sync is pull-only (the sync button). Adding
  `/api/plaid/webhook` with signature verification would let Plaid push updates.
