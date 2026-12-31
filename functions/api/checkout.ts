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

  // Validate & enforce one-time discount code strictly server-side
  let discountTotal = 0;
  const discountCode = body.discount_code ? String(body.discount_code).trim().toUpperCase() : null;
  let appliedDiscountRow: any = null;
  const phoneDigits = phone.replace(/\D/g, '');
  const effectiveEmail = email || customer?.email || '';

  if (discountCode) {
    const { data: disc } = await db
      .from('discounts')
      .select('*')
      .ilike('code', discountCode)
      .eq('is_active', 1)
      .maybeSingle();
    if (!disc) {
      return errorJson('This discount code is invalid, inactive, or has already been used.', 400, ctx.request);
    }
    const usageLimit = disc.usage_limit !== null && disc.usage_limit !== undefined ? Number(disc.usage_limit) : null;
    const usedCount = Number(disc.used_count || 0);
    if (usageLimit !== null && usageLimit > 0 && usedCount >= usageLimit) {
      return errorJson('This discount code has already been used and cannot be reused.', 400, ctx.request);
    }
    if (disc.expires_at && new Date(disc.expires_at).getTime() < Date.now()) {
      return errorJson('This discount code has expired.', 400, ctx.request);
    }
    const perCustomerLimit = Math.max(1, Number(disc.per_customer_limit || 1));
    const { data: prevDiscOrders } = await db
      .from('orders')
      .select('email, phone, order_status')
      .ilike('discount_code', discountCode);
    if (Array.isArray(prevDiscOrders) && prevDiscOrders.length > 0) {
      const tail = phoneDigits.slice(-7);
      const uses = prevDiscOrders.filter((o: any) => {
        if (String(o.order_status || '').toLowerCase() === 'cancelled') return false;
        const emMatch = effectiveEmail && String(o.email || '').trim().toLowerCase() === effectiveEmail.toLowerCase();
        const phMatch = tail.length === 7 && String(o.phone || '').replace(/\D/g, '').endsWith(tail);
        return emMatch || phMatch;
      }).length;
      if (uses >= perCustomerLimit) {
        return errorJson('You have already used this one-time discount code.', 400, ctx.request);
      }
    }
    const minOrder = Number(disc.min_order ?? disc.min_order_amount ?? 0);
    if (minOrder > 0 && subtotal < minOrder) {
      return errorJson(`Minimum order amount for ${disc.code} is Rs. ${minOrder}.`, 400, ctx.request);
    }
    if (disc.type === 'free_shipping') {
      shippingTotal = 0;
      discountTotal = 0;
    } else if (disc.type === 'percentage') {
      discountTotal = Math.round((subtotal * Number(disc.value || 0)) / 100);
    } else if (disc.type === 'fixed') {
      discountTotal = Math.min(subtotal, Math.round(Number(disc.value || 0)));
    }
    appliedDiscountRow = disc;
  }

  const taxTotal = Math.max(0, Math.round(Number(body.tax_total || 0)));
  const total = Math.max(0, subtotal + shippingTotal + taxTotal - discountTotal);

  // Upsert customer record so EVERY order (guest or logged-in) appears in Admin -> Customers
  let resolvedCustomerId: number | null = customer?.id ? Number(customer.id) : null;
  const customerLookupEmail =
    effectiveEmail && !effectiveEmail.endsWith('@outfitsbykd.local') && effectiveEmail !== 'guest@outfitsbykd.com'
      ? effectiveEmail
      : '';
  const fallbackCustEmail =
    customerLookupEmail || `guest-${phoneDigits || Date.now()}@outfitsbykd.local`;
  try {
    let existingCust: any = null;
    if (resolvedCustomerId) {
      const { data } = await db.from('customers').select('*').eq('id', resolvedCustomerId).maybeSingle();
      existingCust = data;
    }
    if (!existingCust && customerLookupEmail) {
      const { data } = await db.from('customers').select('*').ilike('email', customerLookupEmail).maybeSingle();
      existingCust = data;
    }
    if (!existingCust && phoneDigits.length >= 7) {
      const { data: allByPhone } = await db
        .from('customers')
        .select('*')
        .ilike('phone', `%${phoneDigits.slice(-7)}%`)
        .limit(1);
      if (Array.isArray(allByPhone) && allByPhone.length > 0) {
        existingCust = allByPhone[0];
      }
    }
    const nowIso = new Date().toISOString();
    if (existingCust?.id) {
      resolvedCustomerId = Number(existingCust.id);
      const nextCount = Number(existingCust.orders_count || 0) + 1;
      const nextSpent = Number(existingCust.total_spent || 0) + total;
      const custPatch: Record<string, unknown> = {
        orders_count: nextCount,
        total_spent: nextSpent,
        updated_at: nowIso,
      };
      if (name && name !== 'Guest Customer') custPatch.name = name;
      if (phone) custPatch.phone = phone;
      if (body.save_address) custPatch.accepts_marketing = 1;
      await db.from('customers').update(custPatch).eq('id', resolvedCustomerId);
    } else {
      const { data: createdCust, error: custErr } = await db
        .from('customers')
        .insert({
          name: name || 'Guest Customer',
          email: fallbackCustEmail,
          phone,
          password_hash: 'guest_no_password',
          accepts_marketing: body.save_address ? 1 : 0,
          tags: JSON.stringify(['customer']),
          total_spent: total,
          orders_count: 1,
          store_credit: 0,
        })
        .select('id')
        .single();
      if (!custErr && createdCust?.id) {
        resolvedCustomerId = Number(createdCust.id);
      }
    }
  } catch {
    // Non-fatal customer directory sync
  }

  const insertPayload: Record<string, unknown> = {
    order_number: orderNumber,
    customer_id: resolvedCustomerId,
    email: customerLookupEmail || fallbackCustEmail,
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
    discount_code: appliedDiscountRow ? appliedDiscountRow.code : null,
    payment_reference: paymentReference || null,
    payment_token: paymentToken,
    payment_submitted_at: paymentSubmitted ? new Date().toISOString() : null,
  };

  if (body.idempotency_key) {
    insertPayload.idempotency_key = String(body.idempotency_key);
  }

  const inserted = await must<any[]>(db.from('orders').insert(insertPayload).select('*'));
  const order = inserted[0];

  // Mark discount code as used & automatically deactivate once usage_limit is reached
  if (appliedDiscountRow?.id) {
    try {
      const nextUsed = Number(appliedDiscountRow.used_count || 0) + 1;
      const limit = appliedDiscountRow.usage_limit !== null && appliedDiscountRow.usage_limit !== undefined
        ? Number(appliedDiscountRow.usage_limit)
        : null;
      const discPatch: Record<string, unknown> = { used_count: nextUsed };
      if (limit !== null && limit > 0 && nextUsed >= limit) {
        discPatch.is_active = 0;
      }
      await db.from('discounts').update(discPatch).eq('id', appliedDiscountRow.id);
    } catch {
      // Non-fatal
    }
  }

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

    // Decrement variant stock & recompute parent product stock using batched queries
    const requestedVariantIds = [
      ...new Set(orderItems.map((oi: any) => Number(oi.variant_id)).filter((id: number) => id > 0)),
    ];
    if (requestedVariantIds.length > 0) {
      try {
        const nowIso = new Date().toISOString();
        const { data: fetchedVars } = await db
          .from('product_variants')
          .select('id, product_id, stock_quantity')
          .in('id', requestedVariantIds);
        const varById = new Map<number, { id: number; product_id: number; stock_quantity: number }>();
        for (const v of fetchedVars || []) {
          varById.set(Number(v.id), {
            id: Number(v.id),
            product_id: Number(v.product_id),
            stock_quantity: Number(v.stock_quantity || 0),
          });
        }

        const qtyDeltaByVar = new Map<number, number>();
        for (const oi of orderItems) {
          if (oi.variant_id > 0 && varById.has(oi.variant_id)) {
            qtyDeltaByVar.set(oi.variant_id, (qtyDeltaByVar.get(oi.variant_id) || 0) + oi.quantity);
          }
        }

        const historyRows: any[] = [];
        const touchedProductIds = new Set<number>();
        const updatePromises: PromiseLike<any>[] = [];

        for (const [vid, decQty] of qtyDeltaByVar.entries()) {
          const vr = varById.get(vid);
          if (!vr) continue;
          const prevQty = vr.stock_quantity;
          const nextQty = Math.max(0, prevQty - decQty);
          updatePromises.push(
            db.from('product_variants').update({ stock_quantity: nextQty, updated_at: nowIso }).eq('id', vid)
          );
          historyRows.push({
            variant_id: vid,
            product_id: vr.product_id,
            delta: nextQty - prevQty,
            previous_qty: prevQty,
            new_qty: nextQty,
            reason: `order_${orderNumber}`,
          });
          if (vr.product_id > 0) touchedProductIds.add(vr.product_id);
        }

        if (updatePromises.length > 0) {
          await Promise.all([
            ...updatePromises,
            historyRows.length > 0 ? db.from('stock_history').insert(historyRows) : Promise.resolve(),
          ]);
        }

        if (touchedProductIds.size > 0) {
          const pIds = Array.from(touchedProductIds);
          const { data: siblingVars } = await db
            .from('product_variants')
            .select('product_id, stock_quantity')
            .in('product_id', pIds);
          if (Array.isArray(siblingVars)) {
            const totalsByPid = new Map<number, number>();
            for (const pid of pIds) totalsByPid.set(pid, 0);
            for (const sv of siblingVars) {
              const pid = Number(sv.product_id);
              totalsByPid.set(pid, (totalsByPid.get(pid) || 0) + Math.max(0, Number(sv.stock_quantity || 0)));
            }
            await Promise.all(
              pIds.map((pid) =>
                db.from('products').update({ stock: totalsByPid.get(pid) || 0, updated_at: nowIso }).eq('id', pid)
              )
            );
          }
        }
      } catch {
        // Non-fatal stock decrement
      }
    }
  }

  // Persist customer address permanently when linked & requested
  if (resolvedCustomerId && body.save_address) {
    try {
      const { data: existingAddrs } = await db
        .from('addresses')
        .select('id, address_line, city')
        .eq('customer_id', resolvedCustomerId);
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
        await db.from('addresses').update({ is_default: 0 }).eq('customer_id', resolvedCustomerId);
        await db.from('addresses').insert({
          customer_id: resolvedCustomerId,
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
