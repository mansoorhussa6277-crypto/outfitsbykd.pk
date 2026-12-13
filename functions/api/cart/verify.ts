import { json, readJsonBody, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, must } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{ items?: Array<{ variant_id?: number; quantity?: number; price?: number }> }>(ctx.request);
  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length || !isSupabaseConfigured(ctx.env)) {
    return json({ valid: true, items, adjustments: [] }, 200, {}, ctx.request);
  }

  const variantIds = items.map((it) => Number(it.variant_id || 0)).filter((id) => id > 0);
  if (!variantIds.length) {
    return json({ valid: true, items, adjustments: [] }, 200, {}, ctx.request);
  }

  const variants = await must<any[]>(
    getSupabaseAdmin(ctx.env).from('product_variants').select('*').in('id', variantIds)
  );
  const varMap = new Map<number, any>(variants.map((v) => [Number(v.id), v]));

  const adjustments: string[] = [];
  const verified = items.map((it) => {
    const vid = Number(it.variant_id || 0);
    if (vid <= 0) return it;
    const v = varMap.get(vid);
    if (!v) return it;
    const qty = Math.max(1, Number(it.quantity || 1));
    if (v.track_inventory && !v.allow_backorder && qty > Number(v.stock_quantity || 0)) {
      adjustments.push(`Adjusted stock for ${v.sku || vid}`);
    }
    return { ...it, price: Number(v.price) };
  });

  return json({ valid: true, items: verified, adjustments }, 200, {}, ctx.request);
});
