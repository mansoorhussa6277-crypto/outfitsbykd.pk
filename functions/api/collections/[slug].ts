import { hydrateProducts } from '../../_lib/catalog';
import { errorJson, json, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, mustMaybe } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';
import { getSeedCollectionProducts } from '../../seed/products';

function sortAndFilter(products: any[], q: string, sort: string, page: number, limit: number) {
  let list = [...products];
  if (q) {
    list = list.filter(
      (p) =>
        String(p.title || '').toLowerCase().includes(q) ||
        String(p.description || '').toLowerCase().includes(q) ||
        String(p.product_type || '').toLowerCase().includes(q)
    );
  }
  if (sort === 'price_asc') {
    list.sort((a, b) => Number(a.variants?.[0]?.price || 0) - Number(b.variants?.[0]?.price || 0));
  } else if (sort === 'price_desc') {
    list.sort((a, b) => Number(b.variants?.[0]?.price || 0) - Number(a.variants?.[0]?.price || 0));
  } else if (sort === 'best_selling') {
    list.sort((a, b) => Number(b.sales_count || 0) - Number(a.sales_count || 0));
  } else if (sort === 'newest') {
    list.sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
  }
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const slice = list.slice((page - 1) * limit, page * limit);
  return { products: slice, total, page, totalPages };
}

export const onRequestGet = withErrorHandling(async (ctx: PagesContext<{ slug: string }>) => {
  const slug = String(ctx.params.slug || 'all').trim();
  const url = new URL(ctx.request.url);
  const sort = url.searchParams.get('sort') || 'featured';
  const page = Math.max(1, Number(url.searchParams.get('page') || 1));
  const limit = Math.min(60, Math.max(1, Number(url.searchParams.get('limit') || 24)));
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();

  if (!isSupabaseConfigured(ctx.env)) {
    const seed = getSeedCollectionProducts(slug);
    if (!seed.collection) return errorJson('Collection not found.', 404, ctx.request);
    return json({ collection: seed.collection, ...sortAndFilter(seed.products, q, sort, page, limit) }, 200, {}, ctx.request);
  }

  try {
    const db = getSupabaseAdmin(ctx.env);
    let collection: any = null;
    let productRows: any[] = [];

    if (slug === 'all') {
      collection = { id: 0, slug: 'all', title: 'All Pieces', description: 'Explore the complete Outfits By KD archive.' };
      const res = await db.from('products').select('*').eq('status', 'active').is('deleted_at', null).order('id', { ascending: false });
      productRows = !res.error && Array.isArray(res.data) ? res.data : [];
    } else if (slug === 'new-arrivals') {
      collection = { id: 0, slug: 'new-arrivals', title: 'New Arrivals', description: 'Fresh seasonal silhouettes.' };
      const res = await db.from('products').select('*').eq('status', 'active').is('deleted_at', null).eq('is_new', 1).order('id', { ascending: false });
      productRows = !res.error && Array.isArray(res.data) ? res.data : [];
    } else {
      collection = await mustMaybe<any>(db.from('collections').select('*').eq('slug', slug).maybeSingle());
      if (!collection) {
        const seed = getSeedCollectionProducts(slug);
        if (!seed.collection) return errorJson('Collection not found.', 404, ctx.request);
        return json({ collection: seed.collection, ...sortAndFilter(seed.products, q, sort, page, limit) }, 200, {}, ctx.request);
      }
      const linksRes = await db.from('collection_products').select('product_id').eq('collection_id', collection.id);
      const ids = !linksRes.error && Array.isArray(linksRes.data) ? linksRes.data.map((l: any) => l.product_id) : [];
      if (ids.length > 0) {
        const prodRes = await db.from('products').select('*').in('id', ids).eq('status', 'active').is('deleted_at', null);
        productRows = !prodRes.error && Array.isArray(prodRes.data) ? prodRes.data : [];
      }
    }

    if (productRows.length === 0) {
      const seed = getSeedCollectionProducts(slug);
      if (seed.products.length > 0) {
        return json({ collection: collection || seed.collection, ...sortAndFilter(seed.products, q, sort, page, limit) }, 200, {}, ctx.request);
      }
    }

    const hydrated = await hydrateProducts(ctx.env, productRows);
    return json({ collection, ...sortAndFilter(hydrated, q, sort, page, limit) }, 200, {}, ctx.request);
  } catch {
    const seed = getSeedCollectionProducts(slug);
    if (!seed.collection) return errorJson('Collection not found.', 404, ctx.request);
    return json({ collection: seed.collection, ...sortAndFilter(seed.products, q, sort, page, limit) }, 200, {}, ctx.request);
  }
});
