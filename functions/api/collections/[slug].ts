import { hydrateProducts } from '../../_lib/catalog';
import { errorJson, json, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, mustMaybe } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';
import { getSeedCollectionProducts } from '../../_lib/seed';

interface CollectionFacets {
  sizes: Record<string, number>;
  colors: Record<string, number>;
  vendors: Record<string, number>;
  tags: Record<string, number>;
  priceRange: { min: number; max: number };
}

function getEffectivePrice(product: any): number {
  const firstVar = Array.isArray(product?.variants) && product.variants.length > 0 ? product.variants[0] : null;
  const val = Number(firstVar?.price ?? product?.price ?? 0);
  return Number.isFinite(val) ? val : 0;
}

function buildFacets(products: any[]): CollectionFacets {
  const sizes: Record<string, number> = {};
  const colors: Record<string, number> = {};
  const vendors: Record<string, number> = {};
  const tags: Record<string, number> = {};
  let minP = Infinity;
  let maxP = 0;

  for (const p of products) {
    const vars = Array.isArray(p?.variants) ? p.variants : [];
    const seenSizes = new Set<string>();
    const seenColors = new Set<string>();

    for (const v of vars) {
      const vp = Number(v?.price ?? 0);
      if (Number.isFinite(vp) && vp > 0) {
        if (vp < minP) minP = vp;
        if (vp > maxP) maxP = vp;
      }
      const s = String(v?.option1 || '').trim();
      if (s && !seenSizes.has(s)) {
        seenSizes.add(s);
        sizes[s] = (sizes[s] || 0) + 1;
      }
      const c = String(v?.option2 || '').trim();
      if (c && !seenColors.has(c)) {
        seenColors.add(c);
        colors[c] = (colors[c] || 0) + 1;
      }
    }

    const baseP = getEffectivePrice(p);
    if (baseP > 0) {
      if (baseP < minP) minP = baseP;
      if (baseP > maxP) maxP = baseP;
    }

    const vendor = String(p?.vendor || '').trim();
    if (vendor) {
      vendors[vendor] = (vendors[vendor] || 0) + 1;
    }

    const rawTags = Array.isArray(p?.tags)
      ? p.tags
      : typeof p?.tags === 'string'
        ? p.tags.split(',').map((t: string) => t.trim()).filter(Boolean)
        : [];
    for (const tg of rawTags) {
      const label = String(tg || '').trim();
      if (label) {
        tags[label] = (tags[label] || 0) + 1;
      }
    }
  }

  return {
    sizes,
    colors,
    vendors,
    tags,
    priceRange: {
      min: Number.isFinite(minP) ? Math.floor(minP) : 0,
      max: maxP > 0 ? Math.ceil(maxP) : 20000,
    },
  };
}

function sortAndFilter(products: any[], params: URLSearchParams, page: number, limit: number) {
  const facets = buildFacets(products);
  const q = (params.get('q') || '').trim().toLowerCase();
  const sort = params.get('sort') || 'featured';
  const size = (params.get('size') || '').trim().toLowerCase();
  const color = (params.get('color') || '').trim().toLowerCase();
  const brand = (params.get('brand') || '').trim().toLowerCase();
  const tag = (params.get('tag') || '').trim().toLowerCase();
  const inStock = params.get('in_stock') === 'true';
  const priceMaxRaw = params.get('price_max');
  const priceMinRaw = params.get('price_min');
  const priceMax = priceMaxRaw !== null && priceMaxRaw !== '' ? Number(priceMaxRaw) : NaN;
  const priceMin = priceMinRaw !== null && priceMinRaw !== '' ? Number(priceMinRaw) : NaN;
  const ratingRaw = params.get('rating');
  const minRating = ratingRaw !== null && ratingRaw !== '' ? Number(ratingRaw) : NaN;

  let list = [...products];
  if (q) {
    list = list.filter(
      (p) =>
        String(p.title || '').toLowerCase().includes(q) ||
        String(p.description || '').toLowerCase().includes(q) ||
        String(p.product_type || '').toLowerCase().includes(q)
    );
  }
  if (size) {
    list = list.filter((p) =>
      (Array.isArray(p?.variants) ? p.variants : []).some((v: any) => String(v?.option1 || '').trim().toLowerCase() === size)
    );
  }
  if (color) {
    list = list.filter((p) =>
      (Array.isArray(p?.variants) ? p.variants : []).some((v: any) => String(v?.option2 || '').trim().toLowerCase() === color)
    );
  }
  if (brand) {
    list = list.filter((p) => String(p?.vendor || '').trim().toLowerCase() === brand);
  }
  if (tag) {
    list = list.filter((p) => {
      const rawTags = Array.isArray(p?.tags)
        ? p.tags
        : typeof p?.tags === 'string'
          ? p.tags.split(',').map((t: string) => t.trim())
          : [];
      return rawTags.some((t: string) => String(t || '').trim().toLowerCase() === tag);
    });
  }
  if (inStock) {
    list = list.filter((p) =>
      (Array.isArray(p?.variants) ? p.variants : []).some((v: any) => Number(v?.stock_quantity ?? 0) > 0)
    );
  }
  if (Number.isFinite(priceMax) && priceMax >= 0) {
    list = list.filter((p) => getEffectivePrice(p) <= priceMax);
  }
  if (Number.isFinite(priceMin) && priceMin >= 0) {
    list = list.filter((p) => getEffectivePrice(p) >= priceMin);
  }
  if (Number.isFinite(minRating) && minRating > 0) {
    list = list.filter((p) => Number(p?.avg_rating ?? 0) >= minRating);
  }

  if (sort === 'price_asc') {
    list.sort((a, b) => getEffectivePrice(a) - getEffectivePrice(b) || Number(b.id || 0) - Number(a.id || 0));
  } else if (sort === 'price_desc') {
    list.sort((a, b) => getEffectivePrice(b) - getEffectivePrice(a) || Number(b.id || 0) - Number(a.id || 0));
  } else if (sort === 'best_selling') {
    list.sort((a, b) => Number(b.sales_count || 0) - Number(a.sales_count || 0) || Number(b.id || 0) - Number(a.id || 0));
  } else if (sort === 'newest') {
    list.sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
  } else if (sort === 'az') {
    list.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')) || Number(b.id || 0) - Number(a.id || 0));
  }

  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const slice = list.slice((safePage - 1) * limit, safePage * limit);
  return { products: slice, total, totalCount: total, page: safePage, totalPages, facets };
}

export const onRequestGet = withErrorHandling(async (ctx: PagesContext<{ slug: string }>) => {
  const slug = String(ctx.params.slug || 'all').trim();
  const url = new URL(ctx.request.url);
  const page = Math.max(1, Number(url.searchParams.get('page') || 1));
  const limit = Math.min(60, Math.max(1, Number(url.searchParams.get('limit') || 24)));

  if (!isSupabaseConfigured(ctx.env)) {
    const seed = getSeedCollectionProducts(slug);
    if (!seed.collection) return errorJson('Collection not found.', 404, ctx.request);
    return json({ collection: seed.collection, ...sortAndFilter(seed.products, url.searchParams, page, limit) }, 200, {}, ctx.request);
  }

  try {
    const db = getSupabaseAdmin(ctx.env);
    let collection: any = null;
    let productRows: any[] = [];

    if (slug === 'all') {
      collection = { id: 0, slug: 'all', title: 'All Pieces', description: 'Explore the complete Outfits By KD archive.' };
      const res = await db
        .from('products')
        .select('*')
        .eq('status', 'active')
        .is('deleted_at', null)
        .order('sort_order', { ascending: true })
        .order('id', { ascending: false });
      productRows = !res.error && Array.isArray(res.data) ? res.data : [];
    } else if (slug === 'new-arrivals') {
      collection = { id: 0, slug: 'new-arrivals', title: 'New Arrivals', description: 'Fresh seasonal silhouettes.' };
      const res = await db
        .from('products')
        .select('*')
        .eq('status', 'active')
        .is('deleted_at', null)
        .eq('is_new', 1)
        .order('id', { ascending: false });
      productRows = !res.error && Array.isArray(res.data) ? res.data : [];
    } else {
      collection = await mustMaybe<any>(db.from('collections').select('*').eq('slug', slug).maybeSingle());
      if (!collection) {
        const seed = getSeedCollectionProducts(slug);
        if (!seed.collection) return errorJson('Collection not found.', 404, ctx.request);
        return json({ collection: seed.collection, ...sortAndFilter(seed.products, url.searchParams, page, limit) }, 200, {}, ctx.request);
      }
      const linksRes = await db
        .from('collection_products')
        .select('product_id, position')
        .eq('collection_id', collection.id)
        .order('position', { ascending: true })
        .order('product_id', { ascending: true });
      const links = !linksRes.error && Array.isArray(linksRes.data) ? linksRes.data : [];
      const positionByProductId = new Map<number, number>();
      const ids: number[] = [];
      for (const l of links as any[]) {
        const pid = Number(l.product_id);
        if (!Number.isFinite(pid) || pid <= 0 || positionByProductId.has(pid)) continue;
        positionByProductId.set(pid, Number(l.position ?? 0));
        ids.push(pid);
      }
      if (ids.length > 0) {
        const prodRes = await db
          .from('products')
          .select('*')
          .in('id', ids)
          .eq('status', 'active')
          .is('deleted_at', null)
          .order('sort_order', { ascending: true })
          .order('id', { ascending: false });
        const rawRows = !prodRes.error && Array.isArray(prodRes.data) ? prodRes.data : [];
        const hasCustomLinkOrder = new Set(positionByProductId.values()).size > 1;
        productRows = hasCustomLinkOrder
          ? [...rawRows].sort(
              (a, b) =>
                (positionByProductId.get(Number(a.id)) ?? Number.MAX_SAFE_INTEGER) -
                  (positionByProductId.get(Number(b.id)) ?? Number.MAX_SAFE_INTEGER) ||
                Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0) ||
                Number(b.id || 0) - Number(a.id || 0)
            )
          : rawRows;
      }
    }

    const hydrated = await hydrateProducts(ctx.env, productRows);
    return json(
      { collection, ...sortAndFilter(hydrated, url.searchParams, page, limit) },
      200,
      { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' },
      ctx.request
    );
  } catch {
    return errorJson('Could not load collection products.', 500, ctx.request);
  }
});
