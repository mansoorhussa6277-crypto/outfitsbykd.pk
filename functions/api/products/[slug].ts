import { hydrateProducts } from '../../_lib/catalog';
import { errorJson, json, safeJsonParse, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, mustMaybe } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';
import { SEED_PRODUCTS, SEED_REVIEWS } from '../../_lib/seed';

function findSeedProduct(slug: string) {
  const product = SEED_PRODUCTS.find((p) => p.slug === slug);
  if (!product) return null;
  const reviews = SEED_REVIEWS.filter((r) => r.product_id === product.id);
  const related = SEED_PRODUCTS.filter((p) => p.id !== product.id).slice(0, 4);
  return { product, reviews, breakdown: [], related };
}

export const onRequestGet = withErrorHandling(async (ctx: PagesContext<{ slug: string }>) => {
  let slug = String(ctx.params.slug || '').trim();
  try {
    slug = decodeURIComponent(slug).trim();
  } catch {
    // Keep raw slug if malformed percent-encoding
  }
  if (!slug) return errorJson('Product slug is required.', 400, ctx.request);

  if (!isSupabaseConfigured(ctx.env)) {
    const seed = findSeedProduct(slug);
    if (!seed) return errorJson('Product not found.', 404, ctx.request);
    return json(seed, 200, {}, ctx.request);
  }

  try {
    const db = getSupabaseAdmin(ctx.env);
    const row = await mustMaybe<any>(
      db.from('products').select('*').eq('slug', slug).eq('status', 'active').is('deleted_at', null).maybeSingle()
    );
    if (!row) {
      const seed = findSeedProduct(slug);
      if (!seed) return errorJson('Product not found.', 404, ctx.request);
      return json(seed, 200, {}, ctx.request);
    }

    const [product] = await hydrateProducts(ctx.env, [row]);
    const [reviewsRes, relatedRes] = await Promise.all([
      db.from('reviews').select('*').eq('product_id', row.id).eq('status', 'approved').order('id', { ascending: false }),
      db.from('products').select('*').eq('status', 'active').is('deleted_at', null).neq('id', row.id).order('id', { ascending: false }).limit(4),
    ]);
    const rawReviews = !reviewsRes.error && Array.isArray(reviewsRes.data) ? reviewsRes.data : [];
    const reviews = rawReviews.map((r: any) => ({
      ...r,
      photos: safeJsonParse<string[]>(r.photos, []),
    }));
    const count = reviews.length;
    const avg =
      count > 0
        ? Math.round((reviews.reduce((s: number, r: any) => s + Number(r.rating || 0), 0) / count) * 10) / 10
        : 0;
    const breakdown = [5, 4, 3, 2, 1].map((rating) => ({
      star: rating,
      rating,
      count: reviews.filter((r: any) => Number(r.rating) === rating).length,
    }));

    const relatedRows = !relatedRes.error && Array.isArray(relatedRes.data) ? relatedRes.data : [];
    const related = relatedRows.length > 0 ? await hydrateProducts(ctx.env, relatedRows) : [];

    return json(
      {
        product: { ...product, avg_rating: avg, review_count: count },
        reviews,
        breakdown,
        related,
      },
      200,
      {},
      ctx.request
    );
  } catch {
    const seed = findSeedProduct(slug);
    if (!seed) return errorJson('Product not found.', 404, ctx.request);
    return json(seed, 200, {}, ctx.request);
  }
});
