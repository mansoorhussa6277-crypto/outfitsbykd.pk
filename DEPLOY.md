# Deploying Outfits By KD on Cloudflare Workers (Static Assets)

## 1. Connect your GitHub repo in Cloudflare Dashboard
1. Open **Cloudflare Dashboard** → **Workers & Pages** → **Create** → **Workers** → **Connect to Git**.
2. Select your GitHub repository and branch **`main`**.
3. Set the Worker name to **`outfitsbykd-pk`** (matches `wrangler.jsonc`).

## 2. Build & Deploy settings
- **Build command**: `npm run build`
- **Deploy command**: `npx wrangler deploy`
- **Root directory**: `/` (default)

Cloudflare automatically reads `wrangler.jsonc`:
- Entry file: `worker/index.ts` (handles all `/api/*` routes)
- Static assets: `./dist` with `"not_found_handling": "single-page-application"`
- Compatibility: `"nodejs_compat"`

## 3. Environment variables & secrets (Production)
Go to **Workers & Pages** → **outfitsbykd-pk** → **Settings** → **Variables and Secrets** and add:

- `SUPABASE_URL` — your Supabase project URL (`https://<project-ref>.supabase.co`)
- `SUPABASE_SERVICE_ROLE_KEY` — your Supabase `service_role` key (**store as Secret; never expose in `VITE_` variables**)

Optional (recommended):
- `SUPABASE_ANON_KEY` — your Supabase public `anon` key
- `SESSION_SECRET` — random secret string (16–32+ chars) for signing auth tokens
- `ADMIN_PASSCODE` — optional emergency owner passcode for admin login
- `MY_GEMINI_KEY` — Gemini API key (**store as Secret**) to enable the Admin AI Website Editor
- `APP_URL` — your deployed Workers URL

## 4. Database setup & seed (Supabase)
1. Open **Supabase Dashboard** → **SQL Editor**.
2. Run `supabase_setup.sql` (if tables do not exist yet).
3. Run `supabase_seed.sql` to insert starter products, collections, showcase items, homepage sections, shipping zones, and blog posts. It never deletes or overwrites existing rows.
4. *(Alternative)* After signing in as admin, call `POST /api/admin/seed` — it only inserts into empty tables.

## 5. Redeploy
After saving your Secrets/Variables, trigger a **Retry deployment** (or push to `main`).
