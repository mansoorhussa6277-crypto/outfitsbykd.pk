import { errorJson, json, readJsonBody, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, mustMaybe } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<any>(ctx.request);
  const orderNumber = String(body.order_number || '').trim();
  const reason = String(body.reason || '').trim();
  if (!orderNumber || !reason) {
    return errorJson('Order number and reason are required.', 400, ctx.request);
  }

  if (!isSupabaseConfigured(ctx.env)) {
    return json({ ok: true, message: 'Return / exchange request submitted.' }, 201, {}, ctx.request);
  }

  const db = getSupabaseAdmin(ctx.env);
  const order = await mustMaybe<any>(
    db.from('orders').select('id, order_number, email, total').ilike('order_number', orderNumber).maybeSingle()
  );
  if (!order?.id) {
    return errorJson('Order not found. Please check your order number.', 404, ctx.request);
  }

  const rawPhoto = String(body.photo || '').trim();
  const safePhoto =
    rawPhoto.startsWith('https://') ||
    rawPhoto.startsWith('http://') ||
    rawPhoto.startsWith('data:image/jpeg;base64,') ||
    rawPhoto.startsWith('data:image/png;base64,') ||
    rawPhoto.startsWith('data:image/webp;base64,')
      ? rawPhoto
      : null;

  const { error } = await db.from('returns').insert({
    order_id: order.id,
    order_number: order.order_number || orderNumber,
    customer_email: String(body.email || order.email || '').trim().toLowerCase(),
    items: JSON.stringify(Array.isArray(body.items) ? body.items : []),
    reason,
    photo: safePhoto,
    status: 'requested',
    refund_amount: 0,
    updated_at: new Date().toISOString(),
  });

  if (error) {
    return errorJson(error.message || 'Unable to submit return request.', 500, ctx.request);
  }

  return json({ ok: true, message: 'Return / exchange request submitted.' }, 201, {}, ctx.request);
});
