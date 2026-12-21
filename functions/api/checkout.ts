import { attachCustomer } from '../_lib/auth';
import { errorJson, json, readJsonBody, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, must } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';

function computeZoneShipping(zones: any[], city: string, province: string, subtotal: number, totalWeight: number, fallbackThreshold = 5000): number | null {
  if (!Array.isArray(zones) || zones.length === 0) return null;
  const cityLc = city.trim().toLowerCase();
  const provLc = province.trim().toLowerCase();
  const active = zones.filter((z) => z && Number(z.is_active ?? 1) === 1);
  if (active.length === 0) return null;

  const exactCity = active.find((z) => String(z.city || '').trim().toLowerCase() === cityLc);
  const partialCity =
    exactCity ||
    active.find((z) => {
      const zc = String(z.city || '').trim().toLowerCase();
      return zc && zc !== 'all' && zc !== 'other' && cityLc.includes(zc);
    });
  const provMatch =
    partialCity ||
    active.find((z) => String(z.province || '').trim().toLowerCase() === provLc && provLc !== '');
  const fallbackZone =
    provMatch ||
    active.find((z) => ['all', 'other', 'nationwide'].includes(String(z.city || '').trim().toLowerCase())) ||
    active[0];

  const threshold = Number(fallbackZone.free_shipping_above ?? fallbackThreshold);
  if (threshold > 0 && subtotal >= threshold) return 0;

  const base = Math.max(0, Number(fallbackZone.base_rate || 0));
  const perKg = Math.max(0, Number(fallbackZone.rate_per_kg || 0));
  const extraWeight = Math.max(0, Math.ceil(totalWeight - 1));
  return Math.round(base + extraWeight * perKg);
}

function generatePaymentToken(): string {
  const arr = new Uint8Array(12);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<any>(ctx.request);
  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0) return errorJson('Your cart is empty.', 400, ctx.request);

  const addrObj = body.shipping_address && typeof body.shipping_address === 'object' ? body.shipping_address : null;
  const email = String(body.email || body.customer_email || '').trim().toLowerCase();
  const phone = String(body.phone || body.shipping_phone || addrObj?.phone || '').trim();
  const name = String(body.name || body.shipping_name || addrObj?.name || 'Guest Customer').trim();
  const address = String(
    body.address ||
      (typeof body.shipping_address === 'string' ? body.shipping_address : addrObj?.address_line) ||
      ''
  ).trim();
  const city = String(body.city || body.shipping_city || addrObj?.city || '').trim();
  const province = String(body.province || body.shipping_province || addrObj?.province || 'Punjab').trim();
  const postalCode = String(body.postal_code || body.postalCode || addrObj?.postal_code || '').trim();
  const paymentMethod = String(body.payment_method || 'cod').trim().toLowerCase();
  const paymentReference = String(body.payment_reference || '').trim();
  const paymentSubmitted = Boolean(body.payment_submitted) || paymentReference.length > 0;
  const resolvedPaymentStatus =
    paymentMethod === 'cod'
      ? 'cod'
      : paymentSubmitted
      ? 'awaiting_verification'
      : 'pending';

  if (!phone || !address || !city) {
    return errorJson('Phone, shipping address, and city are required.', 400, ctx.request);
  }

  const subtotal = Math.round(
    items.reduce(
      (sum: number, it: any) => sum + Math.max(0, Number(it.price || 0)) * Math.max(1, Number(it.quantity || 1)),
      0
    )
  );
  const totalWeight = items.reduce(
    (sum: number, it: any) => sum + Math.max(0.2, Number(it.weight || 0.5)) * Math.max(1, Number(it.quantity || 1)),
    0
  );
  const requestedDiscount = Math.max(0, Math.round(Number(body.discount_total ?? body.discount_amount ?? 0)));
  const requestedShipping = Math.max(0, Math.round(Number(body.shipping_total ?? body.shipping_cost ?? 0)));
  const shippingAddressPayload = {
    name,
    phone,
    address_line: address,
    city,
    province,
    postal_code: postalCode,
  };
  const orderNumber = `KD-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
  const paymentToken = generatePaymentToken();

  if (!isSupabaseConfigured(ctx.env)) {
    const total = Math.max(0, subtotal + requestedShipping - requestedDiscount);
    return json(
      {
        ok: true,
        order: {
          order_number: orderNumber,
          email: email || 'guest@outfitsbykd.com',
          phone,
          subtotal,
          discount_total: requestedDiscount,
          shipping_total: requestedShipping,
          tax_total: 0,
          credit_used: 0,
          total,
          payment_method: paymentMethod,
          payment_status: resolvedPaymentStatus,
          order_status: 'placed',
          fulfillment_status: 'unfulfilled',
          payment_reference: paymentReference || null,
          payment_token: paymentToken,
          shipping_address: shippingAddressPayload,
          items,
        },
        orderNumber,
        order_number: orderNumber,
        subtotal,
        shipping_total: requestedShipping,
        discount_total: requestedDiscount,
        total,
        payment_method: paymentMethod,
        payment_status: resolvedPaymentStatus,
        payment_token: paymentToken,
        shipping_address: shippingAddressPayload,
      },
      200,
      {},
      ctx.request
    );
  }

  const customer = await attachCustomer(ctx.request, ctx.env);
  const db = getSupabaseAdmin(ctx.env);

  // Dynamically calculate shipping from active shipping_zones when available
  let shippingTotal = requestedShipping;
  try {
    const [zonesRes, settingsRes] = await Promise.all([
      db.from('shipping_zones').select('*').eq('is_active', 1),
      db.from('site_settings').select('free_shipping_threshold').eq('id', 1).maybeSingle(),
    ]);
    const freeThreshold = Number((settingsRes.data as any)?.free_shipping_threshold ?? 5000);
    if (!zonesRes.error && Array.isArray(zonesRes.data) && zonesRes.data.length > 0) {
      const calculated = computeZoneShipping(zonesRes.data, city, province, subtotal, totalWeight, freeThreshold);
      if (calculated !== null) shippingTotal = calculated;
    }
  } catch {
    // Keep requestedShipping fallback
  }

  // Validate discount code if provided
  let discountTotal = requestedDiscount;
  const discountCode = body.discount_code ? String(body.discount_code).trim().toUpperCase() : null;
  if (discountCode) {
    try {
      const { data: disc } = await db
        .from('discounts')
        .select('*')
        .ilike('code', discountCode)
        .eq('is_active', 1)
        .maybeSingle();
      if (disc) {
        if (subtotal >= Number(disc.min_order || 0)) {
          if (disc.type === 'free_shipping') {
            shippingTotal = 0;
            discountTotal = 0;
          } else if (disc.type === 'percentage') {
            discountTotal = Math.round((subtotal * Number(disc.value || 0)) / 100);
          } else if (disc.type === 'fixed') {
            discountTotal = Math.min(subtotal, Math.round(Number(disc.value || 0)));
          }
          await db
            .from('discounts')
            .update({ used_count: Number(disc.used_count || 0) + 1 })
            .eq('id', disc.id);
        }
      }
    } catch {
      // Keep requestedDiscount if discount lookup fails
    }
  }

  const taxTotal = Math.max(0, Math.round(Number(body.tax_total || 0)));
  const total = Math.max(0, subtotal + shippingTotal + taxTotal - discountTotal);

  const insertPayload: Record<string, unknown> = {
    order_number: orderNumber,
    customer_id: customer?.id ?? null,
    email: email || customer?.email || 'guest@outfitsbykd.com',
    phone,
    shipping_address: JSON.stringify(shippingAddressPayload),
    subtotal,
    discount_total: discountTotal,
    shipping_total: shippingTotal,
    tax_total: taxTotal,
    credit_used: 0,
    total,
    payment_method: paymentMethod,
    payment_status: resolvedPaymentStatus,
    fulfillment_status: 'unfulfilled',
    order_status: 'placed',
    notes: String(body.notes || body.note || ''),
    discount_code: discountCode,
    payment_reference: paymentReference || null,
    payment_token: paymentToken,
    payment_submitted_at: paymentSubmitted ? new Date().toISOString() : null,
  };

  if (body.idempotency_key) {
    insertPayload.idempotency_key = String(body.idempotency_key);
  }

  const inserted = await must<any[]>(db.from('orders').insert(insertPayload).select('*'));
  const order = inserted[0];

  if (order?.id) {
    const orderItems = items.map((it: any) => ({
      order_id: order.id,
      product_id: Number(it.product_id) > 0 ? Math.round(Number(it.product_id)) : 0,
      variant_id: Number(it.variant_id) > 0 ? Math.round(Number(it.variant_id)) : 0,
      title: String(it.title || 'Item'),
      variant_title: String(it.variant_title || it.option1 || ''),
      sku: String(it.sku || ''),
      price: Math.max(0, Math.round(Number(it.price || 0))),
      quantity: Math.max(1, Math.round(Number(it.quantity || 1))),
      image: String(it.image || it.image_url || ''),
    }));
    await db.from('order_items').insert(orderItems);
    await db.from('order_events').insert({
      order_id: order.id,
      status: 'placed',
      note: paymentReference
        ? `Order ${orderNumber} placed via ${paymentMethod.toUpperCase()} with payment reference ${paymentReference} (awaiting verification).`
        : `Order ${orderNumber} placed via ${paymentMethod.toUpperCase()}.`,
    });
  }

  // Persist customer address permanently when logged in & requested
  if (customer?.id && body.save_address) {
    try {
      const { data: existingAddrs } = await db
        .from('addresses')
        .select('id, address_line, city')
        .eq('customer_id', customer.id);
      const match = (existingAddrs || []).find(
        (a: any) =>
          String(a.address_line || '').trim().toLowerCase() === address.toLowerCase() &&
          String(a.city || '').trim().toLowerCase() === city.toLowerCase()
      );
      if (match?.id) {
        await db
          .from('addresses')
          .update({ name, phone, province, postal_code: postalCode, is_default: 1 })
          .eq('id', match.id);
      } else {
        await db.from('addresses').update({ is_default: 0 }).eq('customer_id', customer.id);
        await db.from('addresses').insert({
          customer_id: customer.id,
          name,
          phone,
          address_line: address,
          city,
          province,
          postal_code: postalCode,
          is_default: 1,
        });
      }
    } catch {
      // Non-fatal
    }
  }

  const normalizedOrder = {
    ...order,
    shipping_address: shippingAddressPayload,
  };

  return json(
    {
      ok: true,
      order: normalizedOrder,
      orderNumber,
      order_number: orderNumber,
      subtotal,
      shipping_total: shippingTotal,
      discount_total: discountTotal,
      total,
      payment_method: paymentMethod,
      payment_status: resolvedPaymentStatus,
      payment_token: paymentToken,
      shipping_address: shippingAddressPayload,
    },
    201,
    {},
    ctx.request
  );
});
