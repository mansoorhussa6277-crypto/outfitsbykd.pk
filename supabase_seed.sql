-- Outfits By KD — Idempotent Dummy Catalog Seed for Supabase
-- Safe to run multiple times: uses ON CONFLICT DO NOTHING and NEVER deletes or overwrites existing rows.
-- Run supabase_setup.sql first if you haven't created the tables yet.

-- 1. Site Settings (id = 1)
INSERT INTO public.site_settings (
  id, store_name, logo_text, primary_color, secondary_color, bg_color,
  announcement_messages, contact_email, contact_phone, whatsapp_number, address,
  currency, free_shipping_threshold, return_days, delivery_estimate
) VALUES (
  1,
  'Outfits By KD',
  'OUTFITS BY KD',
  '#14452F',
  '#18181B',
  '#FAF9F6',
  '["Free nationwide delivery on orders over PKR 5,000","7-day easy exchange across Pakistan","Order directly on WhatsApp for fast confirmation"]',
  'mansoorbalti112@gmail.com',
  '+923709317114',
  '923709317114',
  'Malikpur, Main Chakri Road Rawalpindi, Pakistan',
  'PKR',
  5000,
  7,
  '3-5 working days'
) ON CONFLICT (id) DO NOTHING;

-- 2. Collections
INSERT INTO public.collections (title, slug, description, image, type, rules, sort_order) VALUES
  ('Men', 'men', 'Tailored sherwanis, waistcoats, and long-staple Egyptian cotton kurtas.', '/src/assets/images/garment_charcoal_tunic_1796932376341.webp', 'manual', '[]', 1),
  ('Women', 'women', 'Fluid silk tunics, sandstone kaftans, and artisanal evening silhouettes.', '/src/assets/images/garment_champagne_silk_1796932375685.webp', 'manual', '[]', 2),
  ('Waistcoats & Layers', 'waistcoats', 'Structured espresso waistcoats and seasonal layering essentials.', '/src/assets/images/garment_espresso_waistcoat_1796932377177.webp', 'manual', '[]', 3),
  ('Footwear', 'footwear', 'Studio-built runners, court leather sneakers, and knit daily pairs.', '/src/assets/images/shoe_obsidian_court_1797095291050.webp', 'manual', '[]', 4),
  ('New Arrivals', 'new-arrivals', 'Fresh seasonal drops crafted in small atelier runs.', '/src/assets/images/garment_ivory_olive_kurta_1796932377024.webp', 'automatic', '[{"field":"is_new","operator":"eq","value":1}]', 5)
ON CONFLICT (slug) DO NOTHING;

-- 3. Products (Men, Women, Footwear)
INSERT INTO public.products (
  title, name, slug, description, vendor, product_type, category, tags, status,
  is_featured, is_new, fabric, colors, price, sale_price, sizes, stock,
  front_image, back_image, show_in_showcase, sort_order
) VALUES
  ('Charcoal Atelier Tunic', 'Charcoal Atelier Tunic', 'charcoal-atelier-tunic', 'Clean-cut charcoal tunic tailored from breathable brushed cotton with subtle tonal placket detailing.', 'Outfits By KD', 'Men', 'Men', '["men","kurta","tunic","featured"]', 'active', 1, 1, 'Brushed Cotton Slub', '["Charcoal"]', 8900, 7490, '["S","M","L","XL"]'::jsonb, 48, '/src/assets/images/garment_charcoal_tunic_1796932376341.webp', '/src/assets/images/cutout_charcoal_back.webp', 1, 1),
  ('Espresso Heritage Waistcoat', 'Espresso Heritage Waistcoat', 'espresso-heritage-waistcoat', 'Structured espresso waistcoat crafted in a rich wool blend to layer effortlessly over kurtas.', 'Outfits By KD', 'Men', 'Men', '["men","waistcoat","featured"]', 'active', 1, 0, 'Textured Wool Blend', '["Espresso"]', 9500, NULL, '["S","M","L","XL"]'::jsonb, 48, '/src/assets/images/garment_espresso_waistcoat_1796932377177.webp', '/src/assets/images/cutout_espresso_back.webp', 1, 2),
  ('Ivory Flax Linen Kurta', 'Ivory Flax Linen Kurta', 'ivory-flax-linen-kurta', 'Airy ivory linen kurta softened for warm-weather comfort with a crisp band collar and tailored drape.', 'Outfits By KD', 'Women', 'Women', '["women","linen","kurta","new"]', 'active', 0, 1, 'Washed European Flax', '["Ivory"]', 6800, 5950, '["S","M","L","XL"]'::jsonb, 48, '/src/assets/images/garment_ivory_olive_kurta_1796932377024.webp', '/src/assets/images/cutout_ivory_back.webp', 1, 3),
  ('Champagne Raw Silk Ensemble', 'Champagne Raw Silk Ensemble', 'champagne-raw-silk-ensemble', 'Luminous champagne silk tunic cut with a fluid drape for understated evening gatherings.', 'Outfits By KD', 'Women', 'Women', '["women","silk","featured","new"]', 'active', 1, 1, 'Handloom Raw Silk', '["Champagne"]', 11800, 9900, '["XS","S","M","L"]'::jsonb, 48, '/src/assets/images/garment_champagne_silk_1796932375685.webp', '/src/assets/images/cutout_champagne_back.webp', 1, 4),
  ('Olive Egyptian Cotton Kurta', 'Olive Egyptian Cotton Kurta', 'olive-egyptian-cotton-kurta', 'Deep olive cotton kurta finished with horn buttons and reinforced French seams.', 'Outfits By KD', 'Men', 'Men', '["men","cotton","kurta"]', 'active', 0, 1, 'Long-Staple Egyptian Cotton', '["Olive"]', 7200, NULL, '["S","M","L","XL"]'::jsonb, 48, '/src/assets/images/garment_ivory_olive_kurta_1796932377024.webp', '/src/assets/images/cutout_olive_back.webp', 1, 5),
  ('Sandstone Lounge Kaftan', 'Sandstone Lounge Kaftan', 'sandstone-lounge-kaftan', 'Relaxed sandstone kaftan with an effortless drape designed for quiet daytime elegance.', 'Outfits By KD', 'Women', 'Women', '["women","kaftan","featured"]', 'active', 1, 0, 'Soft Modal Silk', '["Sandstone"]', 8400, 7200, '["XS","S","M","L"]'::jsonb, 48, '/src/assets/images/garment_champagne_silk_1796932375685.webp', '/src/assets/images/cutout_champagne_back.webp', 1, 6),
  ('Slate Indigo Tailored Shirt', 'Slate Indigo Tailored Shirt', 'slate-indigo-tailored-shirt', 'Cool slate chambray silhouette with tailored cuffs and a minimal matte finish.', 'Outfits By KD', 'Men', 'Men', '["men","shirt","new"]', 'active', 0, 1, 'Fine Chambray Cotton', '["Slate"]', 6400, NULL, '["S","M","L","XL"]'::jsonb, 48, '/src/assets/images/cutout_slate_front.webp', '/src/assets/images/cutout_slate_back.webp', 1, 7),
  ('Aero Pulse Low', 'Aero Pulse Low', 'aero-pulse-low', 'Engineered with a breathable micro-knit upper, responsive dual-density midsole, and sculpted heel stabilizer.', 'Outfits By KD', 'Footwear', 'Footwear', '["shoes","footwear","runner","featured","new"]', 'active', 1, 1, 'Engineered Micro-Knit', '["Crimson"]', 12900, NULL, '["39","40","41","42","43","44"]'::jsonb, 72, '/src/assets/images/shoe_aero_pulse_1797095292211.webp', '', 0, 8),
  ('Obsidian Court 88', 'Obsidian Court 88', 'obsidian-court-88', 'Low-profile heritage court silhouette built from full-grain matte leather with a padded ankle collar.', 'Outfits By KD', 'Footwear', 'Footwear', '["shoes","footwear","leather"]', 'active', 0, 1, 'Full-Grain Leather', '["Obsidian"]', 14500, NULL, '["40","41","42","43","44","45"]'::jsonb, 72, '/src/assets/images/shoe_obsidian_court_1797095291050.webp', '', 0, 9),
  ('Cloudstride Ivory', 'Cloudstride Ivory', 'cloudstride-ivory', 'Clean tonal leather paired with warm sand suede accents and a gum-inspired outsole.', 'Outfits By KD', 'Footwear', 'Footwear', '["shoes","footwear","court","new"]', 'active', 0, 1, 'Tonal Leather & Suede', '["Ivory"]', 11800, NULL, '["38","39","40","41","42","43"]'::jsonb, 72, '/src/assets/images/shoe_cloudstride_ivory_1797095290707.webp', '', 0, 10),
  ('Apex High Cobalt', 'Apex High Cobalt', 'apex-high-cobalt', 'Extended padded ankle cuff for locked-in support with crisp cobalt contrast paneling.', 'Outfits By KD', 'Footwear', 'Footwear', '["shoes","footwear","hightop"]', 'active', 0, 0, 'Full-Grain Leather', '["Cobalt"]', 16200, NULL, '["40","41","42","43","44"]'::jsonb, 60, '/src/assets/images/shoe_apex_cobalt_1797095293696.webp', '', 0, 11),
  ('Dune Runner Suede', 'Dune Runner Suede', 'dune-runner-suede', 'Plush water-repellent suede layered over ripstop mesh with deep-lug traction pods.', 'Outfits By KD', 'Footwear', 'Footwear', '["shoes","footwear","suede"]', 'active', 0, 0, 'Brushed Suede & Mesh', '["Terracotta"]', 13600, NULL, '["39","40","41","42","43","44"]'::jsonb, 72, '/src/assets/images/shoe_dune_terracotta_1797095292302.webp', '', 0, 12),
  ('Verdant Knit Pro', 'Verdant Knit Pro', 'verdant-knit-pro', 'Sock-fit engineered weave hugs the foot with minimal seams over a responsive midsole.', 'Outfits By KD', 'Footwear', 'Footwear', '["shoes","footwear","knit","new"]', 'active', 0, 1, 'Engineered Weave Knit', '["Sage"]', 12400, NULL, '["38","39","40","41","42","43","44"]'::jsonb, 84, '/src/assets/images/shoe_verdant_knit_1797095292218.webp', '', 0, 13)
ON CONFLICT (slug) DO NOTHING;

-- 4. Product Images (only inserted for products that have no images yet)
INSERT INTO public.product_images (product_id, url, alt_text, position)
SELECT p.id, p.front_image, p.title, 0
FROM public.products p
WHERE p.front_image <> ''
  AND NOT EXISTS (SELECT 1 FROM public.product_images pi WHERE pi.product_id = p.id);

-- 5. Product Options & Variants (only inserted for products with no variants yet)
INSERT INTO public.product_options (product_id, name, position)
SELECT p.id,
       CASE WHEN p.product_type = 'Footwear' THEN 'EU Size' ELSE 'Size' END,
       0
FROM public.products p
WHERE NOT EXISTS (SELECT 1 FROM public.product_options po WHERE po.product_id = p.id);

INSERT INTO public.product_variants (product_id, sku, price, compare_at_price, stock_quantity, weight, option1, allow_backorder, track_inventory)
SELECT
  p.id,
  upper(replace(p.slug, '-', '_')) || '_' || sz.val,
  COALESCE(p.sale_price, p.price),
  CASE WHEN p.sale_price IS NOT NULL THEN p.price ELSE NULL END,
  12,
  0.45,
  sz.val,
  0,
  1
FROM public.products p
CROSS JOIN LATERAL jsonb_array_elements_text(p.sizes) AS sz(val)
WHERE NOT EXISTS (SELECT 1 FROM public.product_variants pv WHERE pv.product_id = p.id);

-- 6. Collection Links
INSERT INTO public.collection_products (collection_id, product_id, position)
SELECT c.id, p.id, p.sort_order
FROM public.collections c
JOIN public.products p
  ON (c.slug = 'men' AND p.product_type = 'Men')
  OR (c.slug = 'women' AND p.product_type = 'Women')
  OR (c.slug = 'footwear' AND p.product_type = 'Footwear')
  OR (c.slug = 'waistcoats' AND (p.slug LIKE '%waistcoat%' OR p.slug LIKE '%tunic%'))
  OR (c.slug = 'new-arrivals' AND p.is_new = 1)
ON CONFLICT (collection_id, product_id) DO NOTHING;

-- 7. Hanging Showcase Items
INSERT INTO public.showcase_items (
  key, product_id, title, front_image, back_image, side_image, price, sale_price, fabric, sizes, description, is_active, is_center, sort_order
)
SELECT
  s.key,
  p.id,
  s.title,
  s.front_image,
  s.back_image,
  s.side_image,
  s.price,
  s.sale_price,
  s.fabric,
  s.sizes,
  s.description,
  1,
  s.is_center,
  s.sort_order
FROM (VALUES
  ('kd-charcoal-sherwani-01', 'charcoal-atelier-tunic', 'Charcoal Atelier Tunic', '/src/assets/images/cutout_charcoal_front.webp', '/src/assets/images/cutout_charcoal_back.webp', '/src/assets/images/cutout_charcoal_side.webp', 8900, 7490, 'Brushed Cotton Slub', '["S","M","L","XL"]', 'Clean-cut charcoal tunic tailored from breathable brushed cotton.', 0, 1),
  ('kd-espresso-waistcoat-02', 'espresso-heritage-waistcoat', 'Espresso Heritage Waistcoat', '/src/assets/images/cutout_espresso_front.webp', '/src/assets/images/cutout_espresso_back.webp', '/src/assets/images/cutout_espresso_side.webp', 9500, NULL::INTEGER, 'Textured Wool Blend', '["S","M","L","XL"]', 'Structured espresso waistcoat designed to layer effortlessly over kurtas.', 0, 2),
  ('kd-ivory-linen-03', 'ivory-flax-linen-kurta', 'Ivory Flax Linen Kurta', '/src/assets/images/cutout_ivory_front.webp', '/src/assets/images/cutout_ivory_back.webp', '/src/assets/images/cutout_ivory_side.webp', 6800, 5950, 'Washed European Flax', '["S","M","L","XL"]', 'Airy ivory linen kurta softened for warm-weather comfort.', 0, 3),
  ('kd-champagne-silk-04', 'champagne-raw-silk-ensemble', 'Champagne Raw Silk Ensemble', '/src/assets/images/cutout_champagne_front.webp', '/src/assets/images/cutout_champagne_back.webp', '/src/assets/images/cutout_champagne_side.webp', 11800, 9900, 'Handloom Raw Silk', '["XS","S","M","L"]', 'Luminous champagne silk tunic cut with a fluid drape.', 1, 4),
  ('kd-olive-egyptian-05', 'olive-egyptian-cotton-kurta', 'Olive Egyptian Cotton Kurta', '/src/assets/images/cutout_olive_front.webp', '/src/assets/images/cutout_olive_back.webp', '/src/assets/images/cutout_olive_side.webp', 7200, NULL::INTEGER, 'Long-Staple Egyptian Cotton', '["S","M","L","XL"]', 'Deep olive cotton kurta finished with horn buttons.', 0, 5),
  ('kd-sandstone-kaftan-06', 'sandstone-lounge-kaftan', 'Sandstone Lounge Kaftan', '/src/assets/images/cutout_champagne_front.webp', '/src/assets/images/cutout_champagne_back.webp', '/src/assets/images/cutout_espresso_side.webp', 8400, 7200, 'Soft Modal Silk', '["XS","S","M","L"]', 'Relaxed sandstone kaftan with an effortless drape.', 0, 6),
  ('kd-slate-indigo-07', 'slate-indigo-tailored-shirt', 'Slate Indigo Tailored Shirt', '/src/assets/images/cutout_slate_front.webp', '/src/assets/images/cutout_slate_back.webp', '/src/assets/images/cutout_slate_side.webp', 6400, NULL::INTEGER, 'Fine Chambray Cotton', '["S","M","L","XL"]', 'Cool slate chambray silhouette with tailored cuffs.', 0, 7)
) AS s(key, slug, title, front_image, back_image, side_image, price, sale_price, fabric, sizes, description, is_center, sort_order)
LEFT JOIN public.products p ON p.slug = s.slug
ON CONFLICT (key) DO NOTHING;

-- 8. Homepage Sections (only inserted if homepage_sections is currently empty)
INSERT INTO public.homepage_sections (type, title, subtitle, content, position, is_visible)
SELECT s.type, s.title, s.subtitle, s.content, s.position, 1
FROM (VALUES
  ('hero', 'Crafted for Warm Days & Quiet Evenings', 'Long-staple Egyptian cotton, washed European flax, and hand-finished footwear.', '{"slides":[{"id":"slide-atelier-1","visible":true,"heroBannerDesktop":"/src/assets/images/hero_atelier_editorial_1796932376219.webp","heroBannerMobile":"/src/assets/images/hero_atelier_editorial_1796932376219.webp","fit":"cover","focalX":50,"focalY":32,"overlayColor":"#FFFFFF","overlayOpacity":28,"eyebrow":"Autumn / Summer Atelier Edit","heading":"Crafted for Warm Days & Quiet Evenings","subheading":"Long-staple Egyptian cotton, washed European flax, and studio footwear — tailored with delivery all over Pakistan.","buttonText":"Shop Now","buttonLink":"/collections/all","textAlign":"left","verticalAlign":"bottom","textColor":"#1F2937","fontSize":"lg"}],"slider":{"autoplay":true,"speedMs":5500,"showArrows":true,"showDots":true,"heightDesktopVh":86,"heightTabletVh":74,"heightMobileVh":70}}', 1),
  ('collections', 'Tailored Silhouettes for Every Season', 'Quality fabrics crafted for comfort, quiet refinement, and everyday wear.', '{}', 2),
  ('featured_products', 'Featured Pieces', 'Signature silhouettes chosen from our current atelier release.', '{"limit":4}', 3),
  ('sale_banner', 'Welcome to Outfits By KD — 10% Off First Order', 'Use code WELCOME10 at checkout on orders across Pakistan with 7-day easy exchanges.', '{"ctaText":"Shop All Pieces","ctaUrl":"/collections/all"}', 4),
  ('new_arrivals', 'New Arrivals & Best Sellers', 'Recently released tailoring and our most-requested footwear.', '{"limit":4}', 5),
  ('reviews', 'Client Notes & Reviews', 'Honest feedback from verified customers across Pakistan.', '{}', 6),
  ('newsletter', 'Join the Studio Dispatch', 'Receive early access to seasonal drops, restocks, and private archive edits.', '{}', 7)
) AS s(type, title, subtitle, content, position)
WHERE NOT EXISTS (SELECT 1 FROM public.homepage_sections);

-- 9. Shipping Zones (only if empty)
INSERT INTO public.shipping_zones (name, city, province, base_rate, rate_per_kg, free_shipping_above, estimated_days, is_active)
SELECT z.name, z.city, z.province, z.base_rate, 0, 5000, z.estimated_days, 1
FROM (VALUES
  ('Rawalpindi / Islamabad Express', 'Rawalpindi', 'Punjab', 200, '1-2 business days'),
  ('Nationwide Standard', 'All Cities', 'Pakistan', 250, '3-5 business days')
) AS z(name, city, province, base_rate, estimated_days)
WHERE NOT EXISTS (SELECT 1 FROM public.shipping_zones);

-- 10. Editorial Blog Posts
INSERT INTO public.blog_posts (title, slug, excerpt, content, cover_image, author) VALUES
  ('Choosing Long-Staple Cotton & Flax for Pakistani Summers', 'choosing-cotton-and-flax-for-summers', 'Why weave density and fiber length matter more than weight when dressing for heat.', 'Long-staple Egyptian cotton and washed European flax allow steady airflow while holding a clean architectural drape through long days.', '/src/assets/images/garment_ivory_olive_kurta_1796932377024.webp', 'Outfits By KD Editorial'),
  ('Inside Our Studio: Hand-Finished Leather & Footwear Craft', 'inside-our-studio-footwear-craft', 'A closer look at how our small-batch silhouettes are patterned, lasted, and packed.', 'Every pair begins with breathable linings, balanced cushioning, and understated matte leather selected for everyday wear.', '/src/assets/images/artisanal_leather_shawl_craft_1796932377362.webp', 'Outfits By KD Editorial')
ON CONFLICT (slug) DO NOTHING;
