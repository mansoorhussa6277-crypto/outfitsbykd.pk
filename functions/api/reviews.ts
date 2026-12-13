import { errorJson, json, readJsonBody, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<any>(ctx.request);
  const productId = Number(body.product_id || 0);
  const rating = Math.min(5, Math.max(1, Number(body.rating || 5)));
  if (!productId || !body.author_name || !body.body) {
    return errorJson('Product, name, and review text are required.', 400, ctx.request);
  }
  if (isSupabaseConfigured(ctx.env)) {
    await getSupabaseAdmin(ctx.env).from('reviews').insert({
      product_id: productId,
      author_name: String(body.author_name).trim(),
      author_email: String(body.author_email || '').trim().toLowerCase(),
      rating,
      title: String(body.title || '').trim(),
      body: String(body.body).trim(),
      status: 'pending',
    });
  }
  return json({ ok: true, message: 'Review submitted for approval.' }, 201, {}, ctx.request);
});
