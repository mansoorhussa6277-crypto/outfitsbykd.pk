# Deploying Outfits By KD on Cloudflare Pages

## 1. Connect your GitHub repo
1. Open the **Cloudflare Dashboard** → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
2. Select your GitHub repository for **Outfits By KD**.

## 2. Build settings
- **Framework preset**: `Vite`
- **Build command**: `npm run build`
- **Build output directory**: `dist`

Cloudflare automatically detects and deploys all backend routes inside `/functions/api/` as **Pages Functions**.

## 3. Environment variables & secrets
Go to **Settings** → **Variables and Secrets** → **Production** (and optionally **Preview**) and add:

- `SUPABASE_URL` — your Supabase project URL (`https://<project-ref>.supabase.co`)
- `SUPABASE_SERVICE_ROLE_KEY` — your Supabase `service_role` key (**store as Secret; never expose in `VITE_` variables**)

Optional (recommended):
- `SUPABASE_ANON_KEY` — your Supabase public `anon` key
- `SESSION_SECRET` — random string (at least 16–32 chars) used to sign session tokens
- `ADMIN_PASSCODE` — optional emergency owner passcode for admin login
- `APP_URL` — your public Pages URL (e.g. `https://outfits-by-kd.pages.dev`)

## 4. Database setup & seed (Supabase)
1. Open your **Supabase Dashboard** → **SQL Editor**.
2. Run `supabase_setup.sql` (if tables are not created yet).
3. Run `supabase_seed.sql` to insert the starter products, collections, showcase items, homepage sections, shipping zones, and blog posts. It uses `ON CONFLICT DO NOTHING` / `WHERE NOT EXISTS` so it never deletes or overwrites existing data.
4. *(Alternative)* After logging into the admin panel, you can call `POST /api/admin/seed` — it only inserts seed rows into empty tables.

## 5. Redeploy
After saving the variables, trigger a **Retry deployment** (or push a new commit) so the Functions pick up the new secrets.

## 6. Local preview
- Frontend only: `npm run dev`
- Full-stack (frontend + Pages Functions):
  1. Copy `.dev.vars.example` to `.dev.vars` and fill in your Supabase keys.
  2. Run `npm run build`
  3. Run `npx wrangler pages dev dist`
