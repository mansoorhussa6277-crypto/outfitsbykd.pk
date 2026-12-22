import { errorJson, json, readJsonBody, safeJsonParse, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, mustMaybe } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

async function lookupOrder(
  ctx: PagesContext,
  input: { orderNumber?: string; email?: string; phone?: string; contact?: string }
): Promise<Response> {
  const orderNumber = String(input.orderNumber || '').trim();
  if (!orderNumber) return errorJson('Order number is required.', 400, ctx.request);
  if (!isSupabaseConfigured(ctx.env)) return errorJson('Order not found.', 404, ctx.request);

  const db = getSupabaseAdmin(ctx.env);
  const order = await mustMaybe<any>(
    db.from('orders').select('*').ilike('order_number', orderNumber).maybeSingle()
  );
  if (!order) return errorJson('Order not found.', 404, ctx.request);

  const contactRaw = String(input.contact || '').trim();
  const email = String(input.email || (contactRaw.includes('@') ? contactRaw : '')).trim().toLowerCase();
  const phoneRaw = String(input.phone || (!contactRaw.includes('@') ? contactRaw : ''));
  const phoneDigits = phoneRaw.replace(/\D/g, '');
  const orderEmail = String(order.email || '').trim().toLowerCase();
  const orderPhoneDigits = String(order.phone || '').replace(/\D/g, '');

  const isGuestPlaceholder = email === 'guest@outfitsbykd.com' || email.endsWith('@outfitsbykd.local');
  if (contactRaw) {
    const emailMatch = email && orderEmail === email;
    const phoneMatch = phoneDigits.length >= 7 && orderPhoneDigits.endsWith(phoneDigits.slice(-7));
    if (!emailMatch && !phoneMatch) {
      return errorJson('Order details do not match.', 403, ctx.request);
    }
  } else {
    if (email && !isGuestPlaceholder && orderEmail !== email && phoneDigits.length < 7) {
      return errorJson('Order details do not match.', 403, ctx.request);
    }
    if (phoneDigits.length >= 7 && !orderPhoneDigits.endsWith(phoneDigits.slice(-7))) {
      return errorJson('Order details do not match.', 403, ctx.request);
    }
  }

  const [itemsRes, eventsRes] = await Promise.all([
    db.from('order_items').select('*').eq('order_id', order.id).order('id', { ascending: true }),
    db.from('order_events').select('*').eq('order_id', order.id).order('id', { ascending: false }),
  ]);

  const items = !itemsRes.error && Array.isArray(itemsRes.data) ? itemsRes.data : [];
  const events = !eventsRes.error && Array.isArray(eventsRes.data) ? eventsRes.data : [];

  return json(
    {
      order: {
        ...order,
        shipping_address: safeJsonParse<Record<string, any>>(order.shipping_address, {}),
        items,
        events,
      },
    },
    200,
    { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' },
    ctx.request
  );
}

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{
    orderNumber?: string;
    order_number?: string;
    email?: string;
    phone?: string;
    contact?: string;
  }>(ctx.request);
  return lookupOrder(ctx, {
    orderNumber: body.orderNumber || body.order_number,
    email: body.email,
    phone: body.phone,
    contact: body.contact,
  });
});

export const onRequestGet = withErrorHandling(async (ctx: PagesContext) => {
  const url = new URL(ctx.request.url);
  return lookupOrder(ctx, {
    orderNumber: url.searchParams.get('order_number') || url.searchParams.get('orderNumber') || '',
    email: url.searchParams.get('email') || '',
    phone: url.searchParams.get('phone') || '',
    contact: url.searchParams.get('contact') || '',
  });
});
