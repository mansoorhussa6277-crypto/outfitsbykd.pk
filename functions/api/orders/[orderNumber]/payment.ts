import { errorJson, json, withErrorHandling } from '../../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, must, mustMaybe } from '../../../_lib/supabase';
import type { PagesContext } from '../../../_lib/types';

export const onRequestGet = withErrorHandling(async (ctx: PagesContext<{ orderNumber: string }>) => {
  const orderNumber = String(ctx.params.orderNumber || '').trim();
  if (!orderNumber) return errorJson('Order number is required.', 400, ctx.request);
  if (!isSupabaseConfigured(ctx.env)) return errorJson('Order not found.', 404, ctx.request);

  const db = getSupabaseAdmin(ctx.env);
  const order = await mustMaybe<any>(db.from('orders').select('*').ilike('order_number', orderNumber).maybeSingle());
  if (!order) return errorJson('Order not found.', 404, ctx.request);

  const items = await must<any[]>(db.from('order_items').select('*').eq('order_id', order.id));
  return json({ order: { ...order, items } }, 200, {}, ctx.request);
});
