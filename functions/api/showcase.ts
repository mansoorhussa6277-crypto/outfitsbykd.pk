import { loadShowcaseSideMap, resolveShowcaseSideImage } from '../_lib/catalog';
import { json, safeJsonParse, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';
import { SEED_SHOWCASE_DRESSES } from '../_lib/seed';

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
    defaultCenterIndex: centerIdx >= 0 ? centerIdx : Math.min(3, Math.max(0, SEED_SHOWCASE_DRESSES.length - 1)),
  };
}

export const onRequestGet = withErrorHandling(async (ctx: PagesContext) => {
  if (!isSupabaseConfigured(ctx.env)) {
    return json(buildSeedShowcase(), 200, {}, ctx.request);
  }

  try {
    const db = getSupabaseAdmin(ctx.env);
    const [showcaseRes, sideMap] = await Promise.all([
      db
        .from('showcase_items')
        .select('id, key, title, front_image, back_image, side_image, price, sale_price, fabric, sizes, description, is_center, product_id, sort_order, is_active, products(status, deleted_at)')
        .eq('is_active', 1)
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true }),
      loadShowcaseSideMap(ctx.env),
    ]);

    const rawRows = !showcaseRes.error && Array.isArray(showcaseRes.data) ? showcaseRes.data : [];
    const activeRows = rawRows
      .filter((r: any) => {
        if (String(r.key || '').startsWith('kd-shoe-')) return false;
        if (!r.product_id) return true;
        return r.products && r.products.status === 'active' && !r.products.deleted_at;
      })
      .slice(0, 7);

    if (activeRows.length === 0) {
      return json(buildSeedShowcase(), 200, { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' }, ctx.request);
    }

    const dresses = activeRows.map((r: any) => ({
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
    }));

    const centerIdx = dresses.findIndex((d) => d.isCenter);
    return json(
      {
        dresses,
        defaultCenterIndex: centerIdx >= 0 ? centerIdx : Math.min(3, Math.max(0, dresses.length - 1)),
      },
      200,
      { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' },
      ctx.request
    );
  } catch {
    return json(buildSeedShowcase(), 200, { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' }, ctx.request);
  }
});
