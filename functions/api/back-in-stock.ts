import { errorJson, json, readJsonBody, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{ product_id?: number; variant_id?: number; email?: string; contact?: string }>(ctx.request);
  const contact = String(body.contact || body.email || '').trim().slice(0, 160);
  const productId = Number(body.product_id || 0);
  const variantId = Number(body.variant_id || 0);
  if (!contact || !productId) {
    return errorJson('Contact details and product are required.', 400, ctx.request);
  }
  if (isSupabaseConfigured(ctx.env)) {
    const { error } = await getSupabaseAdmin(ctx.env).from('back_in_stock_requests').insert({
      product_id: productId,
      variant_id: variantId,
      contact,
      notified: 0,
      updated_at: new Date().toISOString(),
    });
    if (error) {
      return errorJson(error.message || 'Unable to save alert request.', 500, ctx.request);
    }
  }
  return json({ ok: true, message: 'We will notify you when this piece is back in stock.' }, 201, {}, ctx.request);
});
