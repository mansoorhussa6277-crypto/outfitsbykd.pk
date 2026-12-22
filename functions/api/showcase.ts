import { DEFAULT_SHOWCASE_CONFIG, loadShowcaseConfig, loadShowcaseSideMap, resolveShowcaseSideImage } from '../_lib/catalog';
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
  return {
    id: r.key || `show-${r.id}`,
    name: r.title,
    frontImage: toShowcaseWebp(r.front_image),
    backImage: toShowcaseWebp(r.back_image || r.front_image),
    sideImage: toShowcaseWebp(resolveShowcaseSideImage(r, sideMap)),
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
    const [showcaseRes, sideMap, config] = await Promise.all([
      db
        .from('showcase_items')
        .select('id, key, title, front_image, back_image, price, sale_price, fabric, sizes, description, is_center, product_id, sort_order, is_active, products(status, deleted_at)')
        .eq('is_active', 1)
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true }),
      loadShowcaseSideMap(ctx.env),
      loadShowcaseConfig(ctx.env),
    ]);

    let rawRows: any[] = [];
    if (!showcaseRes.error && Array.isArray(showcaseRes.data)) {
      rawRows = showcaseRes.data;
    } else {
      // Fallback without embedded join in case of schema/relationship cache issues
      const fallbackRes = await db
        .from('showcase_items')
        .select('id, key, title, front_image, back_image, price, sale_price, fabric, sizes, description, is_center, product_id, sort_order, is_active')
        .eq('is_active', 1)
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true });
      if (fallbackRes.error) {
        return json({ dresses: [], shoes: [], defaultCenterIndex: 0, config }, 200, NO_STORE_HEADERS, ctx.request);
      }
      const items = Array.isArray(fallbackRes.data) ? fallbackRes.data : [];
      const linkedIds = [...new Set(items.map((r: any) => Number(r.product_id || 0)).filter((id: number) => id > 0))];
      const prodMap = new Map<number, { status?: string; deleted_at?: string | null }>();
      if (linkedIds.length > 0) {
        const prodRes = await db.from('products').select('id, status, deleted_at').in('id', linkedIds);
        if (!prodRes.error && Array.isArray(prodRes.data)) {
          for (const p of prodRes.data) prodMap.set(Number(p.id), p);
        }
      }
      rawRows = items.map((r: any) => ({
        ...r,
        products: r.product_id ? prodMap.get(Number(r.product_id)) || null : null,
      }));
    }

    const validRows = rawRows.filter((r: any) => {
      if (!r.product_id) return true;
      return r.products && r.products.status === 'active' && !r.products.deleted_at;
    });

    const dressRows = validRows.filter((r: any) => !String(r.key || '').startsWith('kd-shoe-')).slice(0, 15);
    const shoeRows = validRows.filter((r: any) => String(r.key || '').startsWith('kd-shoe-')).slice(0, 15);

    const dresses = dressRows.map((r: any) => mapRow(r, sideMap));
    const shoes = shoeRows.map((r: any) => mapRow(r, sideMap));
    const centerIdx = dresses.findIndex((d) => d.isCenter);

    return json(
      {
        dresses,
        shoes,
        defaultCenterIndex: centerIdx >= 0 ? centerIdx : Math.min(3, Math.max(0, dresses.length - 1)),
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
