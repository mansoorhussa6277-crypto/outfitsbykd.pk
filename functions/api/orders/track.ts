import { errorJson, json, readJsonBody, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, must, mustMaybe } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{ orderNumber?: string; order_number?: string; email?: string; phone?: string }>(ctx.request);
  const orderNumber = String(body.orderNumber || body.order_number || '').trim();
  if (!orderNumber) return errorJson('Order number is required.', 400, ctx.request);
  if (!isSupabaseConfigured(ctx.env)) return errorJson('Order not found.', 404, ctx.request);

  const db = getSupabaseAdmin(ctx.env);
  const order = await mustMaybe<any>(db.from('orders').select('*').ilike('order_number', orderNumber).maybeSingle());
  if (!order) return errorJson('Order not found.', 404, ctx.request);

  const email = String(body.email || '').trim().toLowerCase();
  const phone = String(body.phone || '').replace(/\D/g, '');
  if (email && String(order.email || '').toLowerCase() !== email) {
    return errorJson('Order details do not match.', 403, ctx.request);
  }
  if (phone && !String(order.phone || '').replace(/\D/g, '').endsWith(phone.slice(-7))) {
    return errorJson('Order details do not match.', 403, ctx.request);
  }

  const [items, events] = await Promise.all([
    must<any[]>(db.from('order_items').select('*').eq('order_id', order.id)),
    must<any[]>(db.from('order_events').select('*').eq('order_id', order.id).order('id', { ascending: false })),
  ]);

  return json({ order: { ...order, items, events } }, 200, {}, ctx.request);
});
