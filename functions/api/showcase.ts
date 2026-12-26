import {
  DEFAULT_SHOWCASE_CONFIG,
  extractProductColors,
  extractProductSizes,
  loadLinkedShowcaseProducts,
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
      colors: [],
      options: [],
      variants: [],
    })),
    shoes: [],
    rotateCards: [],
    defaultCenterIndex: centerIdx >= 0 ? centerIdx : Math.min(3, Math.max(0, SEED_SHOWCASE_DRESSES.length - 1)),
    config: { ...DEFAULT_SHOWCASE_CONFIG },
  };
}

function mapRow(r: any, sideMap: Record<string, string>, linkedProduct?: any) {
  const frontImage = toShowcaseWebp(r.front_image);
  const sideImage = toShowcaseWebp(resolveShowcaseSideImage(r, sideMap)) || frontImage;
  const backRaw = toShowcaseWebp(r.back_image);

  const rowSizes = safeJsonParse<string[]>(r.sizes, []);
  const liveSizes = linkedProduct ? extractProductSizes(linkedProduct) : [];
  const sizes = liveSizes.length > 0 ? liveSizes : rowSizes;

  const colors = linkedProduct ? extractProductColors(linkedProduct) : [];
  const options = Array.isArray(linkedProduct?.options) ? linkedProduct.options : [];
  const variants = Array.isArray(linkedProduct?.variants) ? linkedProduct.variants : [];

  const firstVariant = variants[0];
  const livePrice = firstVariant
    ? Number(firstVariant.compare_at_price || firstVariant.price || 0)
    : Number(linkedProduct?.price || 0);
  const liveSale = firstVariant
    ? firstVariant.compare_at_price && Number(firstVariant.compare_at_price) > Number(firstVariant.price)
      ? Number(firstVariant.price)
      : null
    : linkedProduct?.sale_price !== undefined && linkedProduct?.sale_price !== null
      ? Number(linkedProduct.sale_price)
      : null;

  const rowPrice = Number(r.price || 0);
  const rowSale =
    r.sale_price !== null && r.sale_price !== undefined && Number(r.sale_price) > 0 && Number(r.sale_price) < rowPrice
      ? Number(r.sale_price)
      : null;

  const price = livePrice > 0 ? livePrice : rowPrice;
  const salePrice =
    livePrice > 0
      ? liveSale !== null && liveSale > 0 && liveSale < price
        ? liveSale
        : null
      : rowSale;

  return {
    id: r.key || `show-${r.id}`,
    name: linkedProduct?.title ? String(linkedProduct.title) : r.title,
    productType: linkedProduct?.product_type ? String(linkedProduct.product_type) : '',
    frontImage,
    backImage: backRaw && backRaw !== frontImage ? backRaw : sideImage,
    sideImage,
    price,
    salePrice,
    fabric: linkedProduct?.fabric ? String(linkedProduct.fabric) : r.fabric || '',
    sizes,
    colors,
    options,
    variants,
    description: linkedProduct?.description ? String(linkedProduct.description) : r.description || '',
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

    const dressRows = validRows
      .filter((r: any) => {
        const key = String(r.key || '');
        return !key.startsWith('kd-shoe-') && !key.startsWith('kd-rotate-');
      })
      .slice(0, SHOWCASE_MAX_ITEMS);
    const shoeRows = validRows.filter((r: any) => String(r.key || '').startsWith('kd-shoe-')).slice(0, SHOWCASE_MAX_ITEMS);
    const rotateRows = validRows.filter((r: any) => String(r.key || '').startsWith('kd-rotate-')).slice(0, SHOWCASE_MAX_ITEMS);

    const linkedProductMap = await loadLinkedShowcaseProducts(ctx.env, [...dressRows, ...shoeRows, ...rotateRows]);

    const dresses = dressRows.map((r: any) => mapRow(r, sideMap, r.product_id ? linkedProductMap.get(Number(r.product_id)) : undefined));
    const shoes = shoeRows.map((r: any) => mapRow(r, sideMap, r.product_id ? linkedProductMap.get(Number(r.product_id)) : undefined));
    const rotateCards = rotateRows.map((r: any) => mapRow(r, sideMap, r.product_id ? linkedProductMap.get(Number(r.product_id)) : undefined));
    const centerIdx = dresses.findIndex((d) => d.isCenter);

    return json(
      {
        degraded: false,
        dresses,
        shoes,
        rotateCards,
        defaultCenterIndex: centerIdx >= 0 ? centerIdx : Math.min(Math.floor(dresses.length / 2), Math.max(0, dresses.length - 1)),
        config,
      },
      200,
      NO_STORE_HEADERS,
      ctx.request
    );
  } catch {
    return json({ degraded: true, dresses: [], shoes: [], rotateCards: [], defaultCenterIndex: 0, config: { ...DEFAULT_SHOWCASE_CONFIG } }, 200, NO_STORE_HEADERS, ctx.request);
  }
});
