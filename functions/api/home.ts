import { hydrateProducts } from '../_lib/catalog';
import { json, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';
import {
  SEED_BLOG_POSTS,
  SEED_REVIEWS,
  getSeedBestSellers,
  getSeedFeaturedProducts,
  getSeedNewArrivals,
} from '../seed/products';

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
    return json(buildSeedHome(), 200, {}, ctx.request);
  }

  try {
    const db = getSupabaseAdmin(ctx.env);
    const [featuredRes, newRes, bestRes, reviewsRes, blogRes] = await Promise.all([
      db.from('products').select('*').eq('status', 'active').is('deleted_at', null).eq('is_featured', 1).order('id', { ascending: false }).limit(8),
      db.from('products').select('*').eq('status', 'active').is('deleted_at', null).eq('is_new', 1).order('id', { ascending: false }).limit(8),
      db.from('products').select('*').eq('status', 'active').is('deleted_at', null).order('sort_order', { ascending: true }).order('id', { ascending: false }).limit(8),
      db.from('reviews').select('*, products(slug, title)').eq('status', 'approved').order('id', { ascending: false }).limit(8),
      db.from('blog_posts').select('*').order('id', { ascending: false }).limit(4),
    ]);

    const featuredRows = !featuredRes.error && Array.isArray(featuredRes.data) ? featuredRes.data : [];
    const newRows = !newRes.error && Array.isArray(newRes.data) ? newRes.data : [];
    const bestRows = !bestRes.error && Array.isArray(bestRes.data) ? bestRes.data : [];
    const reviews = !reviewsRes.error && Array.isArray(reviewsRes.data) ? reviewsRes.data : [];
    const blogPosts = !blogRes.error && Array.isArray(blogRes.data) ? blogRes.data : [];

    const [featuredProducts, newArrivals, bestSellers] = await Promise.all([
      featuredRows.length ? hydrateProducts(ctx.env, featuredRows) : Promise.resolve([]),
      newRows.length ? hydrateProducts(ctx.env, newRows) : Promise.resolve([]),
      bestRows.length ? hydrateProducts(ctx.env, bestRows) : Promise.resolve([]),
    ]);

    const hasAnyDbProducts = featuredProducts.length > 0 || newArrivals.length > 0 || bestSellers.length > 0;
    const finalFeatured = hasAnyDbProducts ? (featuredProducts.length > 0 ? featuredProducts : bestSellers.slice(0, 4)) : getSeedFeaturedProducts();
    const finalNew = hasAnyDbProducts ? (newArrivals.length > 0 ? newArrivals : bestSellers.slice(0, 4)) : getSeedNewArrivals();
    const finalBest = hasAnyDbProducts ? bestSellers : getSeedBestSellers();

    return json(
      {
        featuredProducts: finalFeatured,
        newArrivals: finalNew,
        bestSellers: finalBest,
        reviews:
          reviews.length > 0
            ? reviews.map((r: any) => ({
                ...r,
                product_slug: r.products?.slug || '',
                product_title: r.products?.title || r.product_title || '',
                products: undefined,
              }))
            : SEED_REVIEWS,
        blogPosts: blogPosts.length > 0 ? blogPosts : SEED_BLOG_POSTS,
      },
      200,
      {},
      ctx.request
    );
  } catch {
    return json(buildSeedHome(), 200, {}, ctx.request);
  }
});
