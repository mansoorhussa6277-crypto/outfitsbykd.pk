import { errorJson, json, readJsonBody, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{ product_id?: number; variant_id?: number; email?: string }>(ctx.request);
  const email = String(body.email || '').trim().toLowerCase();
  if (!email || !body.product_id) return errorJson('Email and product are required.', 400, ctx.request);
  if (isSupabaseConfigured(ctx.env)) {
    await getSupabaseAdmin(ctx.env).from('back_in_stock_requests').insert({
      product_id: Number(body.product_id),
      variant_id: body.variant_id ? Number(body.variant_id) : null,
      email,
    });
  }
  return json({ ok: true, message: 'We will notify you when this piece is back in stock.' }, 201, {}, ctx.request);
});
