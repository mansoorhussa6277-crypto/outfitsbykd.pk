import { attachCustomer } from '../_lib/auth';
import { errorJson, json, readJsonBody, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';

function sanitizePhotos(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const raw of input) {
    const val = String(raw || '').trim();
    if (!val) continue;
    if (
      val.startsWith('https://') ||
      val.startsWith('http://') ||
      val.startsWith('data:image/jpeg;base64,') ||
      val.startsWith('data:image/png;base64,') ||
      val.startsWith('data:image/webp;base64,')
    ) {
      out.push(val);
    }
    if (out.length >= 3) break;
  }
  return out;
}

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<any>(ctx.request);
  const productId = Number(body.product_id || 0);
  const rating = Math.min(5, Math.max(1, Math.round(Number(body.rating || 5))));
  const authorName = String(body.author_name || '').trim() || 'Customer';
  const title = String(body.title || '').trim();
  const reviewBody = String(body.body || '').trim();
  const photos = sanitizePhotos(body.photos);

  if (!productId || !reviewBody) {
    return errorJson('Product and review text are required.', 400, ctx.request);
  }
  if (!isSupabaseConfigured(ctx.env)) {
    return errorJson('Database is not configured.', 503, ctx.request);
  }

  const db = getSupabaseAdmin(ctx.env);
  const customer = await attachCustomer(ctx.request, ctx.env).catch(() => null);

  let verifiedPurchase = 0;
  if (customer?.id) {
    try {
      const { data: ord } = await db
        .from('orders')
        .select('id')
        .eq('customer_id', customer.id)
        .limit(1)
        .maybeSingle();
      if (ord?.id) verifiedPurchase = 1;
    } catch {
      verifiedPurchase = 0;
    }
  }

  const nowIso = new Date().toISOString();
  const { data: inserted, error } = await db
    .from('reviews')
    .insert({
      product_id: productId,
      customer_id: customer?.id ?? null,
      author_name: authorName,
      rating,
      title,
      body: reviewBody,
      photos: JSON.stringify(photos),
      status: 'approved',
      verified_purchase: verifiedPurchase,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select('*')
    .single();

  if (error || !inserted) {
    return errorJson(error?.message || 'Unable to save review right now.', 500, ctx.request);
  }

  // Recompute product avg_rating & review_count so cards/stars update immediately
  try {
    const { data: allApproved } = await db
      .from('reviews')
      .select('rating')
      .eq('product_id', productId)
      .eq('status', 'approved');
    if (Array.isArray(allApproved)) {
      const count = allApproved.length;
      const avg =
        count > 0
          ? Math.round((allApproved.reduce((s, r) => s + Number(r.rating || 0), 0) / count) * 10) / 10
          : 0;
      await db.from('products').update({ avg_rating: avg, review_count: count }).eq('id', productId);
    }
  } catch {
    // non-fatal stats update
  }

  return json(
    {
      ok: true,
      message: 'Thank you! Your review has been published.',
      review: {
        ...inserted,
        photos,
      },
    },
    201,
    {},
    ctx.request
  );
});
