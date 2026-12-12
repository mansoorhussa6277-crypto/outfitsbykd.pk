import { getDb, syncProductExplicitColumns } from './db.ts';
import { isSupabaseServerConfigured } from './supabase.ts';
import {
  buildBlogCoverSvgUrl,
  buildDesktopHeroSvgUrl,
  buildMobileHeroSvgUrl,
  getStarterCollectionCoverImages,
  getStarterProductSpecs,
  getStarterReviewsSpec,
  SHOWCASE_CUTOUT_ASSETS,
  STUDIO_PHOTO_ASSETS,
} from './dummyCatalog.ts';
import {
  hasShowcaseSideColumn,
  saveShowcaseSideMap,
} from './showcaseSideStore.ts';

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'object') return raw as T;
  try {
    return JSON.parse(String(raw)) as T;
  } catch {
    return fallback;
  }
}

async function isMigrationDone(key: string): Promise<boolean> {
  const { data } = await getDb().from('schema_migrations').select('key').eq('key', key).maybeSingle();
  return Boolean(data);
}

async function markMigrationDone(key: string): Promise<void> {
  await getDb().from('schema_migrations').upsert({ key }, { onConflict: 'key' });
}

async function migrateLegacyBrand(): Promise<void> {
  const db = getDb();
  const { data: settings } = await db
    .from('site_settings')
    .select('store_name, logo_text, contact_email, social_links')
    .eq('id', 1)
    .maybeSingle();
  if (!settings) return;

  if (settings.store_name === 'Zayr Atelier' || settings.logo_text === 'ZAYR ATELIER') {
    await db
      .from('site_settings')
      .update({
        store_name: 'Outfits By KD',
        logo_text: 'OUTFITS BY KD',
        contact_email:
          settings.contact_email === 'concierge@zayratelier.pk'
            ? 'concierge@outfitsbykd.pk'
            : settings.contact_email,
        social_links: String(settings.social_links || '').replace(/zayratelier/g, 'outfitsbykd'),
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1);
  }
}

async function ensureEnhancementSeeds(): Promise<void> {
  const db = getDb();

  await db.from('discounts').upsert(
    {
      code: 'LOOK10',
      type: 'percentage',
      value: 10,
      min_order: 8000,
      usage_limit: null,
      used_count: 0,
      per_customer_limit: 5,
      starts_at: null,
      ends_at: null,
      applies_to: 'all',
      is_active: 1,
    },
    { onConflict: 'code', ignoreDuplicates: true }
  );

  if (!(await isMigrationDone('return_policy_7_days_v1'))) {
    const policyLine =
      'Exchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days.';
    const { data: settingsRow } = await db
      .from('site_settings')
      .select('announcement_messages')
      .eq('id', 1)
      .maybeSingle();

    if (settingsRow) {
      const msgs = safeJsonParse<string[]>(settingsRow.announcement_messages, []);
      const updatedMsgs = msgs.map((m) =>
        String(m)
          .replace(/14[\s-]*days?/gi, '7-day')
          .replace(/\bfourteen\s+days?\b/gi, '7 days')
          .replace(/\btwo\s+weeks?\b/gi, '7 days')
      );
      await db
        .from('site_settings')
        .update({
          return_days: 7,
          announcement_messages: JSON.stringify(updatedMsgs),
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1);
    }

    await db
      .from('pages')
      .update({
        content: `We stand behind every stitch. ${policyLine} If sizing or fit is not right, request a size exchange or return through our Track Order page. Refunds are issued via JazzCash, Easypaisa, or IBFT bank transfer within 48 hours of inspection.`,
        updated_at: new Date().toISOString(),
      })
      .eq('slug', 'return-policy');

    await markMigrationDone('return_policy_7_days_v1');
  }

  if (!(await isMigrationDone('hero_banner_separate_fields_v1'))) {
    const { data: hero } = await db
      .from('homepage_sections')
      .select('id, title, subtitle, content')
      .eq('type', 'hero')
      .maybeSingle();
    if (hero) {
      const parsed = safeJsonParse<Record<string, any>>(hero.content, {});
      if (Array.isArray(parsed.slides) && parsed.slides.length > 0) {
        parsed.slides = parsed.slides.map((sl: any, idx: number) => {
          const desk =
            sl.heroBannerDesktop !== undefined
              ? String(sl.heroBannerDesktop || '')
              : sl.desktopImage !== undefined
              ? String(sl.desktopImage || '')
              : idx === 0 && parsed.heroBannerDesktop !== undefined
              ? String(parsed.heroBannerDesktop || '')
              : '';
          let mob = '';
          if (sl.heroBannerMobile !== undefined) {
            mob = String(sl.heroBannerMobile || '');
          } else if (sl.mobileImage !== undefined) {
            const legacyMob = String(sl.mobileImage || '');
            mob = legacyMob && legacyMob !== desk ? legacyMob : '';
          } else if (idx === 0 && parsed.heroBannerMobile !== undefined) {
            mob = String(parsed.heroBannerMobile || '');
          }
          const nextSlide = {
            ...sl,
            heroBannerDesktop: desk.startsWith('/src/assets/') && !desk.startsWith('/src/assets/images/') ? '' : desk,
            heroBannerMobile: mob.startsWith('/src/assets/') && !mob.startsWith('/src/assets/images/') ? '' : mob,
          };
          delete nextSlide.desktopImage;
          delete nextSlide.mobileImage;
          return nextSlide;
        });
        parsed.heroBannerDesktop = parsed.slides[0]?.heroBannerDesktop || '';
        parsed.heroBannerMobile = parsed.slides[0]?.heroBannerMobile || '';
      } else {
        const rawDesk =
          parsed.heroBannerDesktop !== undefined
            ? String(parsed.heroBannerDesktop || '')
            : parsed.image !== undefined
            ? String(parsed.image || '')
            : '';
        parsed.heroBannerDesktop = rawDesk.startsWith('/src/assets/') && !rawDesk.startsWith('/src/assets/images/') ? '' : rawDesk;
        parsed.heroBannerMobile =
          parsed.heroBannerMobile !== undefined &&
          !(String(parsed.heroBannerMobile).startsWith('/src/assets/') && !String(parsed.heroBannerMobile).startsWith('/src/assets/images/'))
            ? String(parsed.heroBannerMobile || '')
            : '';
      }
      await db
        .from('homepage_sections')
        .update({ content: JSON.stringify(parsed), updated_at: new Date().toISOString() })
        .eq('id', hero.id);
    }
    await markMigrationDone('hero_banner_separate_fields_v1');
  }

  if (!(await isMigrationDone('upgrade_starter_svg_to_photos_v1'))) {
    const isCartoonOrEmpty = (val: unknown) => {
      const s = String(val || '').trim();
      return !s || s.startsWith('svg:') || s.startsWith('data:image/svg+xml');
    };

    const { data: heroSec } = await db
      .from('homepage_sections')
      .select('id, content')
      .eq('type', 'hero')
      .maybeSingle();
    if (heroSec) {
      const parsed = safeJsonParse<Record<string, any>>(heroSec.content, {});
      let heroChanged = false;
      if (Array.isArray(parsed.slides) && parsed.slides.length > 0) {
        parsed.slides = parsed.slides.map((sl: any, idx: number) => {
          if (idx !== 0) return sl;
          const next = { ...sl };
          if (isCartoonOrEmpty(next.heroBannerDesktop)) {
            next.heroBannerDesktop = buildDesktopHeroSvgUrl();
            heroChanged = true;
          }
          if (isCartoonOrEmpty(next.heroBannerMobile)) {
            next.heroBannerMobile = buildMobileHeroSvgUrl();
            heroChanged = true;
          }
          return next;
        });
        if (heroChanged) {
          parsed.heroBannerDesktop = parsed.slides[0]?.heroBannerDesktop || buildDesktopHeroSvgUrl();
          parsed.heroBannerMobile = parsed.slides[0]?.heroBannerMobile || buildMobileHeroSvgUrl();
        }
      } else {
        if (isCartoonOrEmpty(parsed.heroBannerDesktop)) {
          parsed.heroBannerDesktop = buildDesktopHeroSvgUrl();
          heroChanged = true;
        }
        if (isCartoonOrEmpty(parsed.heroBannerMobile)) {
          parsed.heroBannerMobile = buildMobileHeroSvgUrl();
          heroChanged = true;
        }
      }
      if (heroChanged) {
        await db
          .from('homepage_sections')
          .update({ content: JSON.stringify(parsed), updated_at: new Date().toISOString() })
          .eq('id', heroSec.id);
      }
    }

    const coverMap = getStarterCollectionCoverImages();
    const { data: cols } = await db.from('collections').select('id, slug, image');
    for (const c of cols || []) {
      const photoUrl = coverMap[String(c.slug)];
      if (photoUrl && isCartoonOrEmpty(c.image)) {
        await db.from('collections').update({ image: photoUrl }).eq('id', c.id);
      }
    }

    const showcasePhotoByKey: Record<string, string> = {
      'kd-charcoal-sherwani-01': STUDIO_PHOTO_ASSETS.charcoalTunic,
      'kd-espresso-waistcoat-02': STUDIO_PHOTO_ASSETS.espressoWaistcoat,
      'kd-ivory-linen-03': STUDIO_PHOTO_ASSETS.oliveLinen,
      'kd-champagne-silk-04': STUDIO_PHOTO_ASSETS.champagneSilk,
      'kd-olive-egyptian-05': STUDIO_PHOTO_ASSETS.oliveLinen,
      'kd-sandstone-kaftan-06': STUDIO_PHOTO_ASSETS.espressoWaistcoat,
      'kd-slate-indigo-07': STUDIO_PHOTO_ASSETS.charcoalTunic,
    };
    const { data: showRows } = await db.from('showcase_items').select('id, key, front_image, back_image');
    for (const sr of showRows || []) {
      const replacement = showcasePhotoByKey[String(sr.key)] || STUDIO_PHOTO_ASSETS.charcoalTunic;
      const updatePatch: Record<string, any> = {};
      if (isCartoonOrEmpty(sr.front_image)) updatePatch.front_image = replacement;
      if (isCartoonOrEmpty(sr.back_image)) updatePatch.back_image = replacement;
      if (Object.keys(updatePatch).length > 0) {
        await db.from('showcase_items').update(updatePatch).eq('id', sr.id);
      }
    }

    const specsBySlug = new Map(getStarterProductSpecs().map((s) => [s.slug, s]));
    const { data: prodRows } = await db.from('products').select('id, slug, front_image, back_image');
    for (const pr of prodRows || []) {
      const sp = specsBySlug.get(String(pr.slug));
      if (!sp) continue;
      const patch: Record<string, any> = {};
      if (isCartoonOrEmpty(pr.front_image)) patch.front_image = sp.front_image;
      if (isCartoonOrEmpty(pr.back_image)) patch.back_image = sp.back_image;
      if (Object.keys(patch).length > 0) {
        await db.from('products').update(patch).eq('id', pr.id);
      }
      const { data: imgRows } = await db
        .from('product_images')
        .select('id, url, position')
        .eq('product_id', pr.id)
        .order('position', { ascending: true });
      for (const im of imgRows || []) {
        if (isCartoonOrEmpty(im.url)) {
          await db
            .from('product_images')
            .update({ url: Number(im.position) > 0 ? sp.back_image : sp.front_image })
            .eq('id', im.id);
        }
      }
    }

    const { data: blogRows } = await db.from('blog_posts').select('id, slug, cover_image');
    for (const br of blogRows || []) {
      if (isCartoonOrEmpty(br.cover_image)) {
        const nextCover =
          String(br.slug).includes('leather') || String(br.slug).includes('peshawari')
            ? buildBlogCoverSvgUrl('leather')
            : buildBlogCoverSvgUrl('cotton');
        await db.from('blog_posts').update({ cover_image: nextCover }).eq('id', br.id);
      }
    }

    await markMigrationDone('upgrade_starter_svg_to_photos_v1');
  }

  const { count: sectionsCount } = await db
    .from('homepage_sections')
    .select('*', { count: 'exact', head: true });
  if (!sectionsCount || sectionsCount === 0) {
    const saleEndsAt = new Date(Date.now() + 1000 * 60 * 60 * 72).toISOString();
    await db.from('homepage_sections').insert([
      {
        type: 'hero',
        title: 'Crafted for Warm Days & Quiet Evenings',
        subtitle:
          'Long-staple Egyptian cotton, washed European flax, and hand-burnished Peshawari leather — tailored with delivery all over Pakistan.',
        content: JSON.stringify({
          ctaText: 'Shop Now',
          ctaUrl: '/collections/all',
          secondaryText: 'New Arrivals',
          secondaryUrl: '/collections/new-arrivals',
          heroBannerDesktop: buildDesktopHeroSvgUrl(),
          heroBannerMobile: buildMobileHeroSvgUrl(),
          eyebrow: 'Autumn / Summer Atelier Edit',
        }),
        position: 1,
        is_visible: 1,
      },
      {
        type: 'collections',
        title: 'Curated Editions',
        subtitle: 'Four foundational silhouettes across apparel, heritage weaves, and leather footwear.',
        content: JSON.stringify({ limit: 4 }),
        position: 2,
        is_visible: 1,
      },
      {
        type: 'featured_products',
        title: 'Signature Atelier Pieces',
        subtitle: 'Small-batch garments cut and finished in our Gulberg workshop.',
        content: JSON.stringify({ limit: 4 }),
        position: 3,
        is_visible: 1,
      },
      {
        type: 'sale_banner',
        title: 'Seasonal Atelier Archive — Up to 18% Off',
        subtitle: 'Limited seasonal pricing on select Egyptian cotton kurtas and Swat handwoven shawls.',
        content: JSON.stringify({
          discountCode: 'WELCOME10',
          ctaText: 'Shop Seasonal Edit',
          ctaUrl: '/collections/under-8000',
          saleEndsAt,
        }),
        position: 4,
        is_visible: 1,
      },
      {
        type: 'new_arrivals',
        title: 'New Arrivals & Best Sellers',
        subtitle: 'Switch between fresh workshop releases and client favorites.',
        content: JSON.stringify({ limit: 4 }),
        position: 5,
        is_visible: 1,
      },
      {
        type: 'best_sellers',
        title: 'Best Sellers',
        subtitle: 'Client favorites crafted in small Lahore studio batches.',
        content: JSON.stringify({ limit: 4 }),
        position: 6,
        is_visible: 1,
      },
      {
        type: 'trust_badges',
        title: 'Studio Guarantees',
        subtitle: 'Built around reliability across every Pakistani city.',
        content: JSON.stringify({}),
        position: 7,
        is_visible: 1,
      },
      {
        type: 'reviews',
        title: 'Verified Client Notes',
        subtitle: 'Unfiltered impressions from patrons across Lahore, Karachi, and Islamabad.',
        content: JSON.stringify({}),
        position: 8,
        is_visible: 1,
      },
      {
        type: 'newsletter',
        title: 'The Atelier Dispatch',
        subtitle: 'Private previews of small-batch fabric runs, trunk shows, and seasonal lookbooks.',
        content: JSON.stringify({}),
        position: 9,
        is_visible: 1,
      },
    ]);
  }
}

async function ensurePaymentFlowMigration(): Promise<void> {
  if (await isMigrationDone('payment_flow_v2')) return;
  const db = getDb();
  const { data: row } = await db
    .from('site_settings')
    .select('payment_methods, bank_details, gateway_mode')
    .eq('id', 1)
    .maybeSingle();
  if (!row) return;

  const pm = safeJsonParse<Record<string, boolean>>(row.payment_methods, {});
  pm.cod = false;
  pm.bank_transfer = true;
  if (pm.jazzcash === undefined) pm.jazzcash = true;
  if (pm.easypaisa === undefined) pm.easypaisa = true;
  if (pm.card === undefined) pm.card = false;

  const bank = safeJsonParse<Record<string, string>>(row.bank_details, {});
  if (!bank.bank_name) bank.bank_name = process.env.BANK_NAME || 'Bank Alfalah';
  if (!bank.account_title) bank.account_title = process.env.ACCOUNT_TITLE || 'Akhtar Hussain';
  if (!bank.account_no) bank.account_no = process.env.ACCOUNT_NO || '55705001982087';
  if (bank.iban === undefined) bank.iban = process.env.IBAN || '';
  if (!bank.instructions) {
    bank.instructions =
      'Transfer the exact order total via IBFT / Raast, then submit your Transaction ID and receipt screenshot within 24 hours.';
  }

  const gatewayMode =
    process.env.PAYMENT_SANDBOX_MODE === 'true'
      ? 'sandbox'
      : row.gateway_mode && ['coming_soon', 'sandbox', 'live'].includes(row.gateway_mode)
      ? row.gateway_mode
      : 'coming_soon';

  await db
    .from('site_settings')
    .update({
      payment_methods: JSON.stringify(pm),
      bank_details: JSON.stringify(bank),
      gateway_mode: gatewayMode,
      updated_at: new Date().toISOString(),
    })
    .eq('id', 1);

  await markMigrationDone('payment_flow_v2');
}

async function ensureCategoriesAndShowcaseSeed(): Promise<void> {
  const db = getDb();

  const { count: catCount } = await db.from('categories').select('*', { count: 'exact', head: true });
  if (!catCount || catCount === 0) {
    await db.from('categories').upsert(
      [
        { name: 'Women', slug: 'women', sort_order: 1, is_default: 1 },
        { name: 'Men', slug: 'men', sort_order: 2, is_default: 1 },
        { name: 'New In', slug: 'new-in', sort_order: 3, is_default: 1 },
      ],
      { onConflict: 'slug', ignoreDuplicates: true }
    );
  }

  const starterCutoutsByKey: Record<string, { side: string; front: string; back: string }> = {
    'kd-charcoal-sherwani-01': SHOWCASE_CUTOUT_ASSETS.charcoal,
    'kd-espresso-waistcoat-02': SHOWCASE_CUTOUT_ASSETS.espresso,
    'kd-olive-egyptian-05': SHOWCASE_CUTOUT_ASSETS.olive,
    'kd-champagne-silk-04': SHOWCASE_CUTOUT_ASSETS.champagne,
    'kd-ivory-linen-03': SHOWCASE_CUTOUT_ASSETS.ivory,
    'kd-slate-indigo-07': SHOWCASE_CUTOUT_ASSETS.slate,
    'kd-sandstone-kaftan-06': {
      side: SHOWCASE_CUTOUT_ASSETS.champagne.side,
      front: SHOWCASE_CUTOUT_ASSETS.champagne.front,
      back: SHOWCASE_CUTOUT_ASSETS.ivory.back,
    },
  };

  const hasSideCol = await hasShowcaseSideColumn();
  const { count: showcaseCount } = await db.from('showcase_items').select('*', { count: 'exact', head: true });
  if (!showcaseCount || showcaseCount === 0) {
    const defaults = [
      {
        key: 'kd-charcoal-sherwani-01',
        title: 'Nocturne Charcoal Tunic',
        cutout: starterCutoutsByKey['kd-charcoal-sherwani-01'],
        price: 16500,
        sale: 13800,
        fabric: 'Handwoven Wool-Blend Tweed',
        sizes: ['S', 'M', 'L', 'XL'],
        desc: 'Architectural high-collar evening tunic cut in brushed charcoal wool-silk with concealed horn buttons and deep side vents.',
        center: 0,
      },
      {
        key: 'kd-espresso-waistcoat-02',
        title: 'Roast Espresso Layered Ensemble',
        cutout: starterCutoutsByKey['kd-espresso-waistcoat-02'],
        price: 18900,
        sale: null,
        fabric: 'Pure Tropical Wool & Raw Cotton',
        sizes: ['S', 'M', 'L', 'XL'],
        desc: 'Tailored espresso waistcoat layered over an ecru mandarin-collar kurta, finished with hand-felled lapels and horn hardware.',
        center: 0,
      },
      {
        key: 'kd-olive-egyptian-05',
        title: 'Forest Olive Atelier Kurta',
        cutout: starterCutoutsByKey['kd-olive-egyptian-05'],
        price: 11200,
        sale: null,
        fabric: 'Long-Staple Giza Egyptian Cotton',
        sizes: ['S', 'M', 'L', 'XL'],
        desc: 'Deep olive fine-count cotton featuring a clean V-notch band collar, matte stitchwork, and fluid knee-length tailoring.',
        center: 0,
      },
      {
        key: 'kd-champagne-silk-04',
        title: 'Zardozi Champagne Raw Silk Kurta',
        cutout: starterCutoutsByKey['kd-champagne-silk-04'],
        price: 21500,
        sale: 18400,
        fabric: 'Pure Mulberry Raw Silk',
        sizes: ['XS', 'S', 'M', 'L'],
        desc: 'Luminous champagne raw silk embroidered along the collar and placket in fine tonal resham, tailored with a sculpted back keyhole.',
        center: 1,
      },
      {
        key: 'kd-ivory-linen-03',
        title: 'Alabaster Washed Linen Kurta',
        cutout: starterCutoutsByKey['kd-ivory-linen-03'],
        price: 9800,
        sale: 8200,
        fabric: '100% Washed European Flax Linen',
        sizes: ['XS', 'S', 'M', 'L', 'XL'],
        desc: 'Breathable long-line linen silhouette washed with studio enzymes for effortless drape through warm afternoons.',
        center: 0,
      },
      {
        key: 'kd-slate-indigo-07',
        title: 'Indigo Loom Raw Cotton Dress',
        cutout: starterCutoutsByKey['kd-slate-indigo-07'],
        price: 12400,
        sale: null,
        fabric: 'Hand-Spun Khaddar Cotton',
        sizes: ['XS', 'S', 'M', 'L', 'XL'],
        desc: 'Deep slate-indigo woven dress with pleated shoulder yoke, tonal topstitching, and relaxed drape designed for quiet evenings.',
        center: 0,
      },
      {
        key: 'kd-sandstone-kaftan-06',
        title: 'Dune Zari Organza Kaftan',
        cutout: starterCutoutsByKey['kd-sandstone-kaftan-06'],
        price: 17400,
        sale: 14900,
        fabric: 'Silk Organza with Tissue Lining',
        sizes: ['XS', 'S', 'M', 'L'],
        desc: 'Weightless sandstone organza kaftan trimmed with antique zari along the neckline, cuffs, and airy ankle-sweeping hem.',
        center: 0,
      },
    ];

    const sideUpdates: Record<string, string> = {};
    await db.from('showcase_items').upsert(
      defaults.map((d, idx) => {
        sideUpdates[d.key] = d.cutout.side;
        const row: Record<string, any> = {
          key: d.key,
          product_id: null,
          title: d.title,
          front_image: d.cutout.front,
          back_image: d.cutout.back,
          price: d.price,
          sale_price: d.sale,
          fabric: d.fabric,
          sizes: JSON.stringify(d.sizes),
          description: d.desc,
          is_active: 1,
          is_center: d.center,
          sort_order: idx,
        };
        if (hasSideCol) row.side_image = d.cutout.side;
        return row;
      }),
      { onConflict: 'key', ignoreDuplicates: true }
    );
    await saveShowcaseSideMap(sideUpdates);
    await markMigrationDone('upgrade_showcase_transparent_cutouts_v1');
  } else if (!(await isMigrationDone('upgrade_showcase_transparent_cutouts_v1'))) {
    const { data: existingRows } = await db
      .from('showcase_items')
      .select('id, key, front_image, back_image');
    const sideUpdates: Record<string, string> = {};
    for (const r of existingRows || []) {
      const k = String(r.key || '');
      const cutout = starterCutoutsByKey[k];
      if (!cutout) continue;
      // Only upgrade starter rows still pointing to opaque .jpg / svg assets (never overwrite admin-uploaded custom photos)
      const isStarterMedia =
        !r.front_image ||
        String(r.front_image).startsWith('/src/assets/images/garment_') ||
        String(r.front_image).startsWith('svg:') ||
        String(r.front_image).startsWith('data:image/svg');
      if (isStarterMedia) {
        const patch: Record<string, any> = {
          front_image: cutout.front,
          back_image: cutout.back,
          updated_at: new Date().toISOString(),
        };
        if (hasSideCol) patch.side_image = cutout.side;
        await db.from('showcase_items').update(patch).eq('id', r.id);
        sideUpdates[k] = cutout.side;
      }
    }
    if (Object.keys(sideUpdates).length > 0) {
      await saveShowcaseSideMap(sideUpdates);
    }
    await markMigrationDone('upgrade_showcase_transparent_cutouts_v1');
  }

  if (!(await isMigrationDone('remove_showcase_shoes_v1'))) {
    await db.from('showcase_items').delete().like('key', 'kd-shoe-%');
    await markMigrationDone('remove_showcase_shoes_v1');
  }
}

async function syncAllProductsExplicitColumnsOnce(): Promise<void> {
  if (await isMigrationDone('products_explicit_columns_sync_v1')) return;
  const { data: rows } = await getDb().from('products').select('id');
  for (const r of rows || []) {
    await syncProductExplicitColumns(r.id);
  }
  await markMigrationDone('products_explicit_columns_sync_v1');
}

async function ensureStarterProductsSeed(): Promise<void> {
  if (await isMigrationDone('starter_products_seed_v1')) return;
  const db = getDb();

  const { count: prodCount } = await db
    .from('products')
    .select('*', { count: 'exact', head: true });

  if (prodCount && prodCount > 0) {
    await markMigrationDone('starter_products_seed_v1');
    return;
  }

  const specs = getStarterProductSpecs();
  const { data: cols } = await db.from('collections').select('id, slug, image');
  const colBySlug = new Map<string, { id: number; image: string }>(
    (cols || []).map((c: any) => [String(c.slug), { id: Number(c.id), image: String(c.image || '') }])
  );

  const coverMap = getStarterCollectionCoverImages();
  for (const [slug, coverUrl] of Object.entries(coverMap)) {
    const col = colBySlug.get(slug);
    if (col && !col.image) {
      await db.from('collections').update({ image: coverUrl }).eq('id', col.id);
    }
  }

  const blogUpdates: Array<[string, string]> = [
    ['gulberg-workshop-egyptian-cotton', buildBlogCoverSvgUrl('cotton')],
    ['hand-burnished-peshawari-footwear', buildBlogCoverSvgUrl('leather')],
  ];
  for (const [slug, coverUrl] of blogUpdates) {
    await db
      .from('blog_posts')
      .update({ cover_image: coverUrl })
      .eq('slug', slug)
      .or('cover_image.is.null,cover_image.eq.');
  }

  const slugToProductId = new Map<string, number>();
  const saleEndsAt = new Date(Date.now() + 1000 * 60 * 60 * 72).toISOString();

  for (const sp of specs) {
    const { data: existing } = await db
      .from('products')
      .select('id')
      .eq('slug', sp.slug)
      .maybeSingle();

    let productId = existing ? Number(existing.id) : 0;
    if (!productId) {
      const { data: inserted, error: insErr } = await db
        .from('products')
        .insert({
          title: sp.title,
          name: sp.title,
          slug: sp.slug,
          description: sp.description,
          vendor: sp.vendor,
          product_type: sp.product_type,
          category: sp.product_type,
          tags: JSON.stringify(sp.tags),
          status: 'active',
          seo_title: `${sp.title} | Outfits By KD`,
          seo_description: sp.description,
          is_featured: sp.is_featured,
          is_new: sp.is_new,
          sale_ends_at: sp.compare_at_price ? saleEndsAt : null,
          fit_note: sp.fit_note,
          care_instructions: sp.care_instructions,
          image_fit: sp.image_fit,
          fabric: sp.fabric,
          colors: JSON.stringify(sp.colors),
          front_image: sp.front_image,
          back_image: sp.back_image,
          show_in_showcase: sp.show_in_showcase,
          sort_order: sp.sort_order,
        })
        .select('id')
        .single();
      if (insErr || !inserted) continue;
      productId = Number(inserted.id);

      const { data: imgs } = await db
        .from('product_images')
        .insert([
          { product_id: productId, url: sp.front_image, alt_text: `${sp.title} — Front`, position: 0, focal_x: 50, focal_y: 0 },
          { product_id: productId, url: sp.back_image, alt_text: `${sp.title} — Back`, position: 1, focal_x: 50, focal_y: 0 },
        ])
        .select('id');
      const primaryImgId = imgs?.[0]?.id ?? null;

      const { data: opt1Row } = await db
        .from('product_options')
        .insert({ product_id: productId, name: sp.option1_name, position: 0 })
        .select('id')
        .single();
      if (opt1Row) {
        await db.from('product_option_values').insert(
          sp.option1_values.map((val) => ({ option_id: opt1Row.id, value: val }))
        );
      }

      const { data: opt2Row } = await db
        .from('product_options')
        .insert({ product_id: productId, name: sp.option2_name, position: 1 })
        .select('id')
        .single();
      if (opt2Row) {
        await db.from('product_option_values').insert(
          sp.option2_values.map((val) => ({ option_id: opt2Row.id, value: val }))
        );
      }

      const variantsToInsert: any[] = [];
      for (let i = 0; i < sp.option1_values.length; i++) {
        const opt1 = sp.option1_values[i];
        for (let j = 0; j < sp.option2_values.length; j++) {
          const opt2 = sp.option2_values[j];
          variantsToInsert.push({
            product_id: productId,
            sku: `${sp.skuPrefix}-${opt1.replace(/\s+/g, '')}-${opt2.slice(0, 3).toUpperCase()}`,
            price: sp.price,
            compare_at_price: sp.compare_at_price,
            cost: Math.round(sp.price * 0.55),
            stock_quantity: i === sp.option1_values.length - 1 && j === 1 ? 3 : 14,
            weight: sp.weight,
            option1: opt1,
            option2: opt2,
            image_id: primaryImgId,
            allow_backorder: 0,
            track_inventory: 1,
          });
        }
      }
      if (variantsToInsert.length > 0) {
        await db.from('product_variants').insert(variantsToInsert);
      }

      for (const [idx, cSlug] of sp.collectionSlugs.entries()) {
        const col = colBySlug.get(cSlug);
        if (col) {
          await db.from('collection_products').upsert(
            { collection_id: col.id, product_id: productId, position: sp.sort_order + idx },
            { onConflict: 'collection_id,product_id', ignoreDuplicates: true }
          );
        }
      }

      await syncProductExplicitColumns(productId);
    }
    slugToProductId.set(sp.slug, productId);
  }

  const { count: revCount } = await db.from('reviews').select('*', { count: 'exact', head: true });
  if (!revCount || revCount === 0) {
    const revRows = getStarterReviewsSpec()
      .map((r) => {
        const pid = slugToProductId.get(r.productSlug);
        if (!pid) return null;
        return {
          product_id: pid,
          customer_id: null,
          author_name: r.author_name,
          rating: r.rating,
          title: r.title,
          body: r.body,
          photos: '[]',
          status: 'approved',
          verified_purchase: r.verified_purchase,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
    if (revRows.length > 0) {
      await db.from('reviews').insert(revRows);
    }
  }

  await markMigrationDone('starter_products_seed_v1');
}

export async function seedDatabaseIfEmpty(): Promise<void> {
  if (!isSupabaseServerConfigured()) return;
  const db = getDb();

  const { count: settingsCount, error: checkErr } = await db
    .from('site_settings')
    .select('*', { count: 'exact', head: true });
  if (checkErr) return;

  if (settingsCount && settingsCount > 0) {
    await migrateLegacyBrand();
    await ensureEnhancementSeeds();
    await ensurePaymentFlowMigration();
    await ensureCategoriesAndShowcaseSeed();
    await ensureStarterProductsSeed();
    await syncAllProductsExplicitColumnsOnce();
    return;
  }

  const saleEndsAt = new Date(Date.now() + 1000 * 60 * 60 * 72).toISOString();

  // 1. Site Settings
  await db.from('site_settings').upsert(
    {
      id: 1,
      store_name: 'Outfits By KD',
      logo_text: 'OUTFITS BY KD',
      logo_url: '',
      primary_color: '#14452F',
      secondary_color: '#18181B',
      bg_color: '#FAF9F6',
      bg_image: '',
      announcement_messages: JSON.stringify([
        'Complimentary express delivery across Pakistan on orders above Rs. 5,000',
        'Delivery all over Pakistan · 7-day studio exchange guarantee',
        'Use code WELCOME10 for 10% off your first tailored order',
      ]),
      announcement_config: JSON.stringify({
        enabled: true,
        bg_color: '#F7F7F8',
        text_color: '#1F2937',
      }),
      contact_email: 'mansoorbalti112@gmail.com',
      contact_phone: '+923709317114',
      whatsapp_number: '923709317114',
      address: 'Malikpur, Main Chakri Road Rawalpindi, Pakistan',
      social_links: JSON.stringify({
        instagram: 'https://instagram.com/outfitsbykd',
        facebook: 'https://facebook.com/outfitsbykd',
        whatsapp: 'https://wa.me/923709317114',
      }),
      currency: 'PKR',
      tax_percent: 0,
      free_shipping_threshold: 5000,
      low_stock_threshold: 5,
      return_days: 7,
      delivery_estimate: '3-5 working days',
      popup_enabled: 1,
      popup_title: '10% Off Your First Studio Order',
      popup_subtitle: 'Receive early access to seasonal Lahore atelier drops and bespoke tailoring notes.',
      popup_discount_code: 'WELCOME10',
      ga4_id: '',
      meta_pixel_id: '',
      payment_methods: JSON.stringify({
        cod: false,
        jazzcash: true,
        easypaisa: true,
        bank_transfer: true,
        card: false,
      }),
      bank_details: JSON.stringify({
        bank_name: process.env.BANK_NAME || 'Bank Alfalah',
        account_title: process.env.ACCOUNT_TITLE || 'Akhtar Hussain',
        account_no: process.env.ACCOUNT_NO || '55705001982087',
        iban: process.env.IBAN || '',
        instructions:
          'Transfer the exact order total via IBFT / Raast, then submit your Transaction ID and receipt screenshot within 24 hours.',
      }),
      gateway_mode: process.env.PAYMENT_SANDBOX_MODE === 'true' ? 'sandbox' : 'coming_soon',
    },
    { onConflict: 'id' }
  );

  // 2. Menus & Menu Items
  const { count: menusCount } = await db.from('menus').select('*', { count: 'exact', head: true });
  if (!menusCount || menusCount === 0) {
    const { data: headerMenu } = await db
      .from('menus')
      .insert({ handle: 'header', title: 'Main Navigation' })
      .select('id')
      .single();
    const { data: footerShop } = await db
      .from('menus')
      .insert({ handle: 'footer_shop', title: 'Shop' })
      .select('id')
      .single();
    const { data: footerHelp } = await db
      .from('menus')
      .insert({ handle: 'footer_help', title: 'Customer Care' })
      .select('id')
      .single();

    if (headerMenu) {
      await db.from('menu_items').insert([
        { menu_id: headerMenu.id, parent_id: null, label: 'Home', url: '/', position: 1, featured_image: null },
        {
          menu_id: headerMenu.id,
          parent_id: null,
          label: 'New In',
          url: '/collections/new-arrivals',
          position: 2,
          featured_image: null,
        },
      ]);
      const { data: collectionsNav } = await db
        .from('menu_items')
        .insert({
          menu_id: headerMenu.id,
          parent_id: null,
          label: 'Collections',
          url: '/collections/all',
          position: 3,
          featured_image: null,
        })
        .select('id')
        .single();
      if (collectionsNav) {
        await db.from('menu_items').insert([
          { menu_id: headerMenu.id, parent_id: collectionsNav.id, label: 'Tailored Kurtas', url: '/collections/tailored-kurtas', position: 1 },
          { menu_id: headerMenu.id, parent_id: collectionsNav.id, label: 'Linen & Outerwear', url: '/collections/linen-outerwear', position: 2 },
          { menu_id: headerMenu.id, parent_id: collectionsNav.id, label: 'Artisanal Shawls', url: '/collections/artisanal-shawls', position: 3 },
          { menu_id: headerMenu.id, parent_id: collectionsNav.id, label: 'Leather Footwear', url: '/collections/leather-footwear', position: 4 },
          { menu_id: headerMenu.id, parent_id: collectionsNav.id, label: 'Under Rs. 8,000', url: '/collections/under-8000', position: 5 },
        ]);
      }
      await db.from('menu_items').insert([
        { menu_id: headerMenu.id, parent_id: null, label: 'Journal', url: '/blog', position: 4 },
        { menu_id: headerMenu.id, parent_id: null, label: 'Track Order', url: '/track', position: 5 },
        { menu_id: headerMenu.id, parent_id: null, label: 'About', url: '/pages/about', position: 6 },
      ]);
    }

    if (footerShop) {
      await db.from('menu_items').insert([
        { menu_id: footerShop.id, parent_id: null, label: 'All Pieces', url: '/collections/all', position: 1 },
        { menu_id: footerShop.id, parent_id: null, label: 'Tailored Kurtas', url: '/collections/tailored-kurtas', position: 2 },
        { menu_id: footerShop.id, parent_id: null, label: 'Linen & Outerwear', url: '/collections/linen-outerwear', position: 3 },
        { menu_id: footerShop.id, parent_id: null, label: 'Leather Footwear', url: '/collections/leather-footwear', position: 4 },
      ]);
    }

    if (footerHelp) {
      await db.from('menu_items').insert([
        { menu_id: footerHelp.id, parent_id: null, label: 'Track Your Order', url: '/track', position: 1 },
        { menu_id: footerHelp.id, parent_id: null, label: 'Shipping Policy', url: '/pages/shipping-policy', position: 2 },
        { menu_id: footerHelp.id, parent_id: null, label: 'Returns & Exchanges', url: '/pages/return-policy', position: 3 },
        { menu_id: footerHelp.id, parent_id: null, label: 'FAQ & Sizing', url: '/pages/faq', position: 4 },
        { menu_id: footerHelp.id, parent_id: null, label: 'Contact Studio', url: '/pages/contact', position: 5 },
      ]);
    }
  }

  // 3. Collections
  const { count: colsCount } = await db.from('collections').select('*', { count: 'exact', head: true });
  if (!colsCount || colsCount === 0) {
    await db.from('collections').upsert(
      [
        {
          title: 'All Studio Pieces',
          slug: 'all',
          description: 'Complete seasonal wardrobe crafted across Lahore, Peshawar, and Swat.',
          image: '',
          type: 'automatic',
          rules: '[]',
          seo_title: 'All Studio Pieces | Outfits By KD',
          seo_description: 'Browse the complete Outfits By KD collection.',
          sort_order: 0,
        },
        {
          title: 'New Arrivals',
          slug: 'new-arrivals',
          description: 'Freshly tailored cotton kurtas, washed flax overshirts, and footwear from our latest atelier drop.',
          image: '',
          type: 'automatic',
          rules: JSON.stringify([{ field: 'is_new', operator: 'eq', value: 1 }]),
          seo_title: 'New Arrivals | Outfits By KD',
          seo_description: 'Explore new seasonal arrivals.',
          sort_order: 1,
        },
        {
          title: 'Tailored Kurtas',
          slug: 'tailored-kurtas',
          description: 'Long-staple Egyptian cotton and poplin silhouettes engineered for breathable elegance.',
          image: '',
          type: 'manual',
          rules: '[]',
          seo_title: 'Tailored Kurtas | Outfits By KD',
          seo_description: 'Breathable cotton kurtas and band-collar shirts.',
          sort_order: 2,
        },
        {
          title: 'Linen & Outerwear',
          slug: 'linen-outerwear',
          description: 'Washed Belgian linen overshirts and structured waistcoats built for effortless layering.',
          image: '',
          type: 'manual',
          rules: '[]',
          seo_title: 'Linen & Outerwear | Outfits By KD',
          seo_description: 'Linen overshirts and structured waistcoats.',
          sort_order: 3,
        },
        {
          title: 'Artisanal Shawls',
          slug: 'artisanal-shawls',
          description: 'Handwoven Swat pashmina and heritage textiles finished by master weavers.',
          image: '',
          type: 'manual',
          rules: '[]',
          seo_title: 'Artisanal Shawls | Outfits By KD',
          seo_description: 'Handwoven pashmina shawls.',
          sort_order: 4,
        },
        {
          title: 'Leather Footwear',
          slug: 'leather-footwear',
          description: 'Hand-burnished full-grain Peshawari chappals and everyday studio accessories.',
          image: '',
          type: 'manual',
          rules: '[]',
          seo_title: 'Leather Footwear | Outfits By KD',
          seo_description: 'Full-grain Peshawari leather footwear.',
          sort_order: 5,
        },
        {
          title: 'Under Rs. 8,000',
          slug: 'under-8000',
          description: 'Automatic edit of everyday atelier essentials priced under Rs. 8,000.',
          image: '',
          type: 'automatic',
          rules: JSON.stringify([{ field: 'price', operator: 'lt', value: 8000 }]),
          seo_title: 'Under Rs. 8,000 | Outfits By KD',
          seo_description: 'Curated pieces under Rs. 8,000.',
          sort_order: 6,
        },
      ],
      { onConflict: 'slug', ignoreDuplicates: true }
    );
  }

  // 4. Shipping Zones
  const { count: shipCount } = await db.from('shipping_zones').select('*', { count: 'exact', head: true });
  if (!shipCount || shipCount === 0) {
    const cities: Array<[string, string, string, number, number, number, string]> = [
      ['Lahore Metro Express', 'Lahore', 'Punjab', 150, 50, 5000, '1-2 business days'],
      ['Karachi Air Express', 'Karachi', 'Sindh', 250, 80, 5000, '2-3 business days'],
      ['Islamabad Capital Express', 'Islamabad', 'Islamabad Capital Territory', 200, 60, 5000, '1-2 business days'],
      ['Rawalpindi Express', 'Rawalpindi', 'Punjab', 200, 60, 5000, '1-2 business days'],
      ['Faisalabad Standard', 'Faisalabad', 'Punjab', 220, 60, 5000, '2-3 business days'],
      ['Multan Standard', 'Multan', 'Punjab', 250, 70, 5000, '2-4 business days'],
      ['Peshawar Courier', 'Peshawar', 'Khyber Pakhtunkhwa', 280, 80, 5000, '2-4 business days'],
      ['Sialkot Courier', 'Sialkot', 'Punjab', 220, 60, 5000, '2-3 business days'],
      ['Quetta Courier', 'Quetta', 'Balochistan', 350, 100, 5000, '3-5 business days'],
      ['Hyderabad Courier', 'Hyderabad', 'Sindh', 280, 80, 5000, '2-4 business days'],
      ['Other Pakistan Cities', 'Other', 'All Provinces', 300, 90, 5000, '3-5 business days'],
    ];
    await db.from('shipping_zones').insert(
      cities.map(([name, city, province, base_rate, rate_per_kg, free_shipping_above, estimated_days]) => ({
        name,
        city,
        province,
        base_rate,
        rate_per_kg,
        free_shipping_above,
        estimated_days,
        is_active: 1,
      }))
    );
  }

  // 5. Discounts & Gift Cards
  await db.from('discounts').upsert(
    [
      { code: 'WELCOME10', type: 'percentage', value: 10, min_order: 3000, usage_limit: 500, used_count: 0, per_customer_limit: 1, ends_at: saleEndsAt, applies_to: 'all', is_active: 1 },
      { code: 'LOOK10', type: 'percentage', value: 10, min_order: 8000, usage_limit: null, used_count: 0, per_customer_limit: 5, ends_at: null, applies_to: 'all', is_active: 1 },
      { code: 'LAHORE500', type: 'fixed', value: 500, min_order: 4000, usage_limit: 200, used_count: 0, per_customer_limit: 1, ends_at: saleEndsAt, applies_to: 'all', is_active: 1 },
      { code: 'FREESHIP', type: 'free_shipping', value: 0, min_order: 2000, usage_limit: 1000, used_count: 0, per_customer_limit: 1, ends_at: null, applies_to: 'all', is_active: 1 },
      { code: 'EIDBOGO', type: 'bogo', value: 100, min_order: 10000, usage_limit: 100, used_count: 0, per_customer_limit: 1, ends_at: saleEndsAt, applies_to: 'all', is_active: 1 },
    ],
    { onConflict: 'code', ignoreDuplicates: true }
  );

  await db.from('gift_cards').upsert(
    { code: 'KD-GIFT-5000', balance: 5000, initial_balance: 5000, expires_at: null, is_active: 1 },
    { onConflict: 'code', ignoreDuplicates: true }
  );

  // 6. Blog Posts & Static Pages
  const { count: postsCount } = await db.from('blog_posts').select('*', { count: 'exact', head: true });
  if (!postsCount || postsCount === 0) {
    await db.from('blog_posts').upsert(
      [
        {
          title: 'Inside Our Gulberg Workshop: Choosing Long-Staple Egyptian Cotton',
          slug: 'gulberg-workshop-egyptian-cotton',
          excerpt: 'Why yarn twist, breathable weave density, and pre-washing make all the difference in Pakistani summer tailoring.',
          content:
            'Every kurta at Outfits By KD begins with fabric selection long before a pattern is traced. In climates where daytime temperatures cross 40°C, synthetic blends trap heat while overly sheer weaves lose collar structure after a single wash.\n\nWe source two-ply 120s long-staple cotton that breathes naturally while holding a crisp mandarin neckline. Each bolt is enzyme-washed in small batches so shrinkage happens in our studio, never in your wardrobe.',
          cover_image: buildBlogCoverSvgUrl('cotton'),
          author: 'Outfits By KD Editorial',
          seo_title: 'Egyptian Cotton Guide | Outfits By KD Journal',
          seo_description: 'How we select breathable cotton for warm-weather Pakistani kurtas.',
        },
        {
          title: 'The Art of Hand-Burnished Peshawari Footwear',
          slug: 'hand-burnished-peshawari-footwear',
          excerpt: 'Pairing traditional vegetable-tanned leather craft with modern orthopedic cushioning for all-day comfort.',
          content:
            'Traditional Peshawari chappals are celebrated for their silhouette, yet stiff soles often require weeks to break in. Working alongside master cordwainers, we re-engineered the footbed with dual-density EVA cushioning beneath vegetable-tanned cowhide.\n\nFinished with solid cast brass buckles and wax-burnished edges, every pair develops a rich patina tailored to the wearer.',
          cover_image: buildBlogCoverSvgUrl('leather'),
          author: 'Tariq Mahmood',
          seo_title: 'Artisanal Peshawari Leather Craft | Outfits By KD',
          seo_description: 'How our cordwainers craft cushioned full-grain leather sandals.',
        },
      ],
      { onConflict: 'slug', ignoreDuplicates: true }
    );
  }

  const { count: pagesCount } = await db.from('pages').select('*', { count: 'exact', head: true });
  if (!pagesCount || pagesCount === 0) {
    await db.from('pages').upsert(
      [
        {
          title: 'About Outfits By KD',
          slug: 'about',
          content:
            'Founded in Lahore, Outfits By KD creates contemporary Pakistani menswear, textiles, and footwear rooted in honest materials. Rather than chasing weekly trends, we produce small-batch seasonal editions crafted with Egyptian cotton, Belgian flax linen, and vegetable-tanned leather.',
        },
        {
          title: 'Frequently Asked Questions',
          slug: 'faq',
          content:
            'Q: Where do you deliver?\nA: Delivery is available all over Pakistan via Leopards, TCS, Trax, and PostEx.\n\nQ: How long does delivery take?\nA: Lahore, Islamabad, and Rawalpindi orders arrive in 1-2 business days. Karachi and major cities take 2-3 business days.\n\nQ: What is your exchange and return policy?\nA: Exchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days. Unworn items with original tags may be submitted via our Track Order portal.\n\nQ: Are your cotton garments pre-shrunk?\nA: Yes, all Egyptian cotton and washed linen pieces are enzyme-washed prior to stitching.',
        },
        {
          title: 'Shipping Policy',
          slug: 'shipping-policy',
          content:
            'Orders placed before 3:00 PM PKT are prepared the same business day for delivery all over Pakistan. Delivery is complimentary nationwide on orders above Rs. 5,000. Below Rs. 5,000, flat city-based courier rates apply (Rs. 150 in Lahore, Rs. 200 in Islamabad/Rawalpindi, Rs. 250 in Karachi).\n\nExchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days.',
        },
        {
          title: 'Return & Exchange Policy',
          slug: 'return-policy',
          content:
            'We stand behind every stitch. Exchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days. If sizing or fit is not right, request a size exchange or return through our Track Order page. Refunds are issued via JazzCash, Easypaisa, or IBFT bank transfer within 48 hours of inspection.',
        },
        {
          title: 'Privacy Policy',
          slug: 'privacy-policy',
          content:
            'Outfits By KD respects your privacy. Your contact details, delivery address, and phone number are used strictly to fulfill orders, share courier tracking updates, and assist with studio support. We never sell customer data to third parties.',
        },
        {
          title: 'Terms of Service',
          slug: 'terms',
          content:
            'By placing an order on Outfits By KD, you confirm that shipping information and contact numbers are accurate for courier verification. Promotional codes apply per order and cannot be combined unless specified.\n\nReturn & Exchange Policy: Exchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days.',
        },
      ],
      { onConflict: 'slug', ignoreDuplicates: true }
    );
  }

  await ensureEnhancementSeeds();
  await ensurePaymentFlowMigration();
  await ensureCategoriesAndShowcaseSeed();
  await ensureStarterProductsSeed();
}
