import { hydrateProducts } from '../_lib/catalog';
import { json, safeJsonParse, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';
import {
  SEED_BLOG_POSTS,
  SEED_REVIEWS,
  getSeedBestSellers,
  getSeedFeaturedProducts,
  getSeedNewArrivals,
} from '../_lib/seed';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
};

function buildSeedHome() {
  return {
    featuredProducts: getSeedFeaturedProducts(),
    newArrivals: getSeedNewArrivals(),
    bestSellers: getSeedBestSellers(),
    reviews: SEED_REVIEWS,
    blogPosts: SEED_BLOG_POSTS,
  };
}

export const onRequestGet = withErrorHandling(async (ctx: PagesContext) => {
  if (!isSupabaseConfigured(ctx.env)) {
    return json(buildSeedHome(), 200, NO_STORE_HEADERS, ctx.request);
  }

  try {
    const db = getSupabaseAdmin(ctx.env);
    const [featuredRes, newRes, bestRes, reviewsRes, blogRes] = await Promise.all([
      db.from('products').select('*').eq('status', 'active').is('deleted_at', null).eq('is_featured', 1).order('sort_order', { ascending: true }).order('id', { ascending: false }).limit(8),
      db.from('products').select('*').eq('status', 'active').is('deleted_at', null).eq('is_new', 1).order('id', { ascending: false }).limit(8),
      db.from('products').select('*').eq('status', 'active').is('deleted_at', null).order('sort_order', { ascending: true }).order('id', { ascending: false }).limit(12),
      db.from('reviews').select('*').eq('status', 'approved').order('id', { ascending: false }).limit(12),
      db.from('blog_posts').select('*').order('id', { ascending: false }).limit(4),
    ]);

    const featuredRows = !featuredRes.error && Array.isArray(featuredRes.data) ? featuredRes.data : [];
    const newRows = !newRes.error && Array.isArray(newRes.data) ? newRes.data : [];
    const bestRows = !bestRes.error && Array.isArray(bestRes.data) ? bestRes.data : [];
    const reviews = !reviewsRes.error && Array.isArray(reviewsRes.data) ? reviewsRes.data : [];
    const blogPosts = !blogRes.error && Array.isArray(blogRes.data) ? blogRes.data : [];

    // Attach product slug & title without relying on a fragile foreign-key join
    const prodMeta = new Map<number, { slug: string; title: string }>();
    for (const p of [...featuredRows, ...newRows, ...bestRows]) {
      if (p?.id) prodMeta.set(Number(p.id), { slug: String(p.slug || ''), title: String(p.title || '') });
    }
    const missingIds = [...new Set(reviews.map((r: any) => Number(r.product_id)).filter((id) => id > 0 && !prodMeta.has(id)))];
    if (missingIds.length > 0) {
      const { data: extraProds } = await db.from('products').select('id, slug, title').in('id', missingIds);
      if (Array.isArray(extraProds)) {
        for (const p of extraProds) {
          prodMeta.set(Number(p.id), { slug: String(p.slug || ''), title: String(p.title || '') });
        }
      }
    }

    const uniqueMap = new Map<number, any>();
    for (const row of [...featuredRows, ...newRows, ...bestRows]) {
      const id = Number(row?.id);
      if (id > 0 && !uniqueMap.has(id)) uniqueMap.set(id, row);
    }
    const uniqueRows = Array.from(uniqueMap.values());
    const hydratedUnique = uniqueRows.length ? await hydrateProducts(ctx.env, uniqueRows) : [];
    const hydratedById = new Map<number, any>();
    for (const hp of hydratedUnique) hydratedById.set(Number(hp.id), hp);

    const featuredProducts = featuredRows.map((r: any) => hydratedById.get(Number(r.id))).filter(Boolean);
    const newArrivals = newRows.map((r: any) => hydratedById.get(Number(r.id))).filter(Boolean);
    const bestSellers = bestRows.map((r: any) => hydratedById.get(Number(r.id))).filter(Boolean);

    const finalFeatured = featuredProducts.length > 0 ? featuredProducts : bestSellers.slice(0, 4);
    const finalNew = newArrivals.length > 0 ? newArrivals : bestSellers.slice(0, 4);

    const degraded = Boolean(featuredRes.error && newRes.error && bestRes.error);

    return json(
      {
        degraded,
        featuredProducts: finalFeatured,
        newArrivals: finalNew,
        bestSellers,
        reviews: reviews.map((r: any) => {
          const pm = prodMeta.get(Number(r.product_id));
          return {
            ...r,
            photos: safeJsonParse<string[]>(r.photos, []),
            product_slug: pm?.slug || '',
            product_title: pm?.title || '',
          };
        }),
        blogPosts,
      },
      200,
      NO_STORE_HEADERS,
      ctx.request
    );
  } catch {
    return json({ degraded: true, featuredProducts: [], newArrivals: [], bestSellers: [], reviews: [], blogPosts: [] }, 200, NO_STORE_HEADERS, ctx.request);
  }
});
