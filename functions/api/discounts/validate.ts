import { errorJson, json, readJsonBody, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, mustMaybe } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{
    code?: string;
    subtotal?: number;
    email?: string;
    phone?: string;
    items?: Array<{ price?: number; quantity?: number }>;
  }>(ctx.request);
  const code = String(body.code || '').trim().toUpperCase();
  let subtotal = Math.max(0, Number(body.subtotal || 0));
  if (subtotal <= 0 && Array.isArray(body.items) && body.items.length > 0) {
    subtotal = body.items.reduce(
      (sum, it) => sum + Math.max(0, Number(it?.price || 0)) * Math.max(1, Number(it?.quantity || 1)),
      0
    );
  }
  if (!code) return errorJson('Discount code is required.', 400, ctx.request);
  if (!isSupabaseConfigured(ctx.env)) return errorJson('Invalid discount code.', 404, ctx.request);

  const db = getSupabaseAdmin(ctx.env);
  const row = await mustMaybe<any>(
    db.from('discounts').select('*').ilike('code', code).eq('is_active', 1).maybeSingle()
  );
  if (!row) return errorJson('Discount code not found, inactive, or already used.', 404, ctx.request);

  // Enforce total usage limit (one-time if usage_limit === 1)
  const usageLimit = row.usage_limit !== null && row.usage_limit !== undefined ? Number(row.usage_limit) : null;
  const usedCount = Number(row.used_count || 0);
  if (usageLimit !== null && usageLimit > 0 && usedCount >= usageLimit) {
    return errorJson('This discount code has already been used.', 400, ctx.request);
  }

  // Enforce expiration if present
  if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
    return errorJson('This discount code has expired.', 400, ctx.request);
  }

  // Enforce per-customer limit against previous non-cancelled orders
  const perCustomerLimit = Math.max(1, Number(row.per_customer_limit || 1));
  const email = String(body.email || '').trim().toLowerCase();
  const phoneDigits = String(body.phone || '').replace(/\D/g, '');
  if (email || phoneDigits.length >= 7) {
    const { data: prevOrders } = await db
      .from('orders')
      .select('email, phone, order_status')
      .ilike('discount_code', code);
    if (Array.isArray(prevOrders) && prevOrders.length > 0) {
      const tail = phoneDigits.slice(-7);
      const customerUses = prevOrders.filter((o: any) => {
        if (String(o.order_status || '').toLowerCase() === 'cancelled') return false;
        const emMatch = email && String(o.email || '').trim().toLowerCase() === email;
        const phMatch = tail.length === 7 && String(o.phone || '').replace(/\D/g, '').endsWith(tail);
        return emMatch || phMatch;
      }).length;
      if (customerUses >= perCustomerLimit) {
        return errorJson('You have already used this one-time discount code.', 400, ctx.request);
      }
    }
  }

  const minOrder = Number(row.min_order ?? row.min_order_amount ?? 0);
  if (minOrder > 0 && subtotal > 0 && subtotal < minOrder) {
    return errorJson(`Minimum order amount for ${row.code} is Rs. ${minOrder}.`, 400, ctx.request);
  }

  const isFreeShipping = row.type === 'free_shipping';
  const discountAmount = isFreeShipping
    ? 0
    : row.type === 'percentage'
    ? Math.round((subtotal * Number(row.value || 0)) / 100)
    : Math.min(subtotal > 0 ? subtotal : Number(row.value || 0), Number(row.value || 0));

  return json(
    {
      valid: true,
      code: row.code,
      type: row.type,
      value: Number(row.value || 0),
      freeShipping: isFreeShipping,
      discountAmount,
      message: isFreeShipping
        ? `Free shipping code ${row.code} applied!`
        : `Discount code ${row.code} applied!`,
    },
    200,
    {},
    ctx.request
  );
});
