import {
  DEFAULT_SHOWCASE_CONFIG,
  loadShowcaseConfig,
  loadShowcaseSideMap,
  resolveShowcaseSideImage,
  selectShowcaseItems,
  SHOWCASE_MAX_ITEMS,
} from '../_lib/catalog';
import { json, safeJsonParse, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';
import { SEED_SHOWCASE_DRESSES } from '../_lib/seed';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
};

function toShowcaseWebp(url: string | null | undefined): string {
  const s = String(url || '').trim();
  if (!s) return '';
  return s.replace(/(\/src\/assets\/images\/(?:cutout_[a-z_]+|shoe_[a-z_]+_cutout))\.png(\?.*)?$/i, '$1.webp$2');
}

function buildSeedShowcase() {
  const centerIdx = SEED_SHOWCASE_DRESSES.findIndex((d) => d.isDefaultCenter);
  return {
    dresses: SEED_SHOWCASE_DRESSES.map((d) => ({
      ...d,
      frontImage: toShowcaseWebp(d.frontImage),
      backImage: toShowcaseWebp(d.backImage),
      sideImage: toShowcaseWebp(d.sideImage),
      isCenter: Boolean(d.isDefaultCenter),
    })),
    shoes: [],
    defaultCenterIndex: centerIdx >= 0 ? centerIdx : Math.min(3, Math.max(0, SEED_SHOWCASE_DRESSES.length - 1)),
    config: { ...DEFAULT_SHOWCASE_CONFIG },
  };
}

function mapRow(r: any, sideMap: Record<string, string>) {
  const frontImage = toShowcaseWebp(r.front_image);
  const sideImage = toShowcaseWebp(resolveShowcaseSideImage(r, sideMap)) || frontImage;
  const backRaw = toShowcaseWebp(r.back_image);
  return {
    id: r.key || `show-${r.id}`,
    name: r.title,
    frontImage,
    backImage: backRaw && backRaw !== frontImage ? backRaw : sideImage,
    sideImage,
    price: Number(r.price || 0),
    salePrice:
      r.sale_price !== null && r.sale_price !== undefined && Number(r.sale_price) < Number(r.price)
        ? Number(r.sale_price)
        : null,
    fabric: r.fabric || 'Atelier Fabric',
    sizes: safeJsonParse<string[]>(r.sizes, ['S', 'M', 'L']),
    description: r.description || '',
    isCenter: Boolean(r.is_center),
    productId: r.product_id || null,
  };
}

export const onRequestGet = withErrorHandling(async (ctx: PagesContext) => {
  if (!isSupabaseConfigured(ctx.env)) {
    return json(buildSeedShowcase(), 200, NO_STORE_HEADERS, ctx.request);
  }

  try {
    const db = getSupabaseAdmin(ctx.env);
    const [rawRows, sideMap, config] = await Promise.all([
      selectShowcaseItems(db, { onlyActive: true, withProductJoin: true }),
      loadShowcaseSideMap(ctx.env),
      loadShowcaseConfig(ctx.env),
    ]);

    const validRows = rawRows.filter((r: any) => {
      if (!r.product_id) return true;
      return r.products && r.products.status === 'active' && !r.products.deleted_at;
    });

    const dressRows = validRows.filter((r: any) => !String(r.key || '').startsWith('kd-shoe-')).slice(0, SHOWCASE_MAX_ITEMS);
    const shoeRows = validRows.filter((r: any) => String(r.key || '').startsWith('kd-shoe-')).slice(0, SHOWCASE_MAX_ITEMS);

    const dresses = dressRows.map((r: any) => mapRow(r, sideMap));
    const shoes = shoeRows.map((r: any) => mapRow(r, sideMap));
    const centerIdx = dresses.findIndex((d) => d.isCenter);

    return json(
      {
        dresses,
        shoes,
        defaultCenterIndex: centerIdx >= 0 ? centerIdx : Math.min(Math.floor(dresses.length / 2), Math.max(0, dresses.length - 1)),
        config,
      },
      200,
      NO_STORE_HEADERS,
      ctx.request
    );
  } catch {
    return json({ dresses: [], shoes: [], defaultCenterIndex: 0, config: { ...DEFAULT_SHOWCASE_CONFIG } }, 200, NO_STORE_HEADERS, ctx.request);
  }
});
