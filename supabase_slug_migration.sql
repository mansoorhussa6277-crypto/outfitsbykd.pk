-- Outfits By KD — Permanent Unique Product Slugs Migration
-- Idempotent & non-destructive: deletes NO data, never changes existing valid unique slugs.

-- 1. Ensure slug column exists
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS slug TEXT;

-- 2. Backfill NULL or blank slugs from title/name + id
UPDATE public.products
SET slug = LOWER(
  COALESCE(
    NULLIF(
      TRIM(BOTH '-' FROM REGEXP_REPLACE(LOWER(COALESCE(title, name, 'product')), '[^a-z0-9]+', '-', 'g')),
      ''
    ),
    'product'
  )
) || '-' || id::TEXT
WHERE slug IS NULL OR BTRIM(slug) = '';

-- 3. Resolve any pre-existing duplicate slugs (keep the oldest row's slug untouched)
WITH ranked AS (
  SELECT
    id,
    slug,
    ROW_NUMBER() OVER (PARTITION BY LOWER(slug) ORDER BY id ASC) AS rn
  FROM public.products
)
UPDATE public.products p
SET slug = p.slug || '-' || p.id::TEXT
FROM ranked r
WHERE p.id = r.id
  AND r.rn > 1;

-- 4. Enforce NOT NULL and UNIQUE index on slug
ALTER TABLE public.products
  ALTER COLUMN slug SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_slug_unique
  ON public.products (slug);

-- 5. Lock permanent slugs: prevent updates (e.g., product renames) from changing an already-set slug
CREATE OR REPLACE FUNCTION public.preserve_product_slug()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.slug IS NOT NULL AND BTRIM(OLD.slug) <> '' THEN
    NEW.slug := OLD.slug;
  ELSIF NEW.slug IS NULL OR BTRIM(NEW.slug) = '' THEN
    NEW.slug := LOWER(
      COALESCE(
        NULLIF(
          TRIM(BOTH '-' FROM REGEXP_REPLACE(LOWER(COALESCE(NEW.title, NEW.name, 'product')), '[^a-z0-9]+', '-', 'g')),
          ''
        ),
        'product'
      )
    ) || '-' || COALESCE(NEW.id::TEXT, FLOOR(RANDOM() * 100000)::TEXT);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_preserve_product_slug ON public.products;

CREATE TRIGGER trg_preserve_product_slug
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.preserve_product_slug();
