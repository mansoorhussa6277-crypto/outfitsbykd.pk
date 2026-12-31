-- Navy Premium Theme switch migration for Outfits By KD
-- Run once in Supabase SQL Editor.
-- Reuses existing public.site_settings table and its existing RLS policies:
--   - public_read_site_settings: FOR SELECT USING (TRUE)
--   - admin_all_site_settings:   FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin())

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS navy_theme_enabled BOOLEAN NOT NULL DEFAULT FALSE;

-- Ensure row id = 1 keeps default FALSE if already present
UPDATE public.site_settings
   SET navy_theme_enabled = COALESCE(navy_theme_enabled, FALSE)
 WHERE id = 1;

-- Safety: ensure RLS remains enabled with public read & admin-only write
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'site_settings' AND policyname = 'public_read_site_settings'
  ) THEN
    CREATE POLICY public_read_site_settings ON public.site_settings
      FOR SELECT USING (TRUE);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'site_settings' AND policyname = 'admin_all_site_settings'
  ) THEN
    CREATE POLICY admin_all_site_settings ON public.site_settings
      FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
  END IF;
END $$;
