import { hydrateProducts } from '../_lib/catalog';
import { json, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, must } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';

export const onRequestGet = withErrorHandling(async (ctx: PagesContext) => {
  const url = new URL(ctx.request.url);
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  if (!q || !isSupabaseConfigured(ctx.env)) {
    return json({ products: [], collections: [] }, 200, {}, ctx.request);
  }

  const db = getSupabaseAdmin(ctx.env);
  const [products, collections] = await Promise.all([
    must<any[]>(db.from('products').select('*').eq('status', 'active').is('deleted_at', null).order('id', { ascending: false }).limit(80)),
    must<any[]>(db.from('collections').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true })),
  ]);

  const matchedProducts = products
    .filter(
      (p) =>
        String(p.title || '').toLowerCase().includes(q) ||
        String(p.description || '').toLowerCase().includes(q) ||
        String(p.product_type || '').toLowerCase().includes(q) ||
        String(p.tags || '').toLowerCase().includes(q)
    )
    .slice(0, 12);

  const matchedCollections = collections
    .filter((c) => String(c.title || '').toLowerCase().includes(q))
    .slice(0, 5);

  const hydrated = await hydrateProducts(ctx.env, matchedProducts);
  return json({ products: hydrated, collections: matchedCollections }, 200, {}, ctx.request);
});
