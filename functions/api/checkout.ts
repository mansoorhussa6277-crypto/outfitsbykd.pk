import { attachCustomer } from '../_lib/auth';
import { errorJson, json, readJsonBody, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, must } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<any>(ctx.request);
  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0) return errorJson('Your cart is empty.', 400, ctx.request);

  const email = String(body.email || body.customer_email || '').trim().toLowerCase();
  const phone = String(body.phone || body.shipping_phone || '').trim();
  const name = String(body.name || body.shipping_name || 'Guest Customer').trim();
  const address = String(body.address || body.shipping_address || '').trim();
  const city = String(body.city || body.shipping_city || '').trim();
  const paymentMethod = String(body.payment_method || 'cod').trim();
  const paymentReference = String(body.payment_reference || '').trim();
  const paymentSubmitted = Boolean(body.payment_submitted) || paymentReference.length > 0;
  const resolvedPaymentStatus =
    paymentMethod === 'cod'
      ? 'cod'
      : paymentSubmitted
      ? 'awaiting_verification'
      : 'awaiting_payment';

  if (!phone || !address || !city) {
    return errorJson('Phone, shipping address, and city are required.', 400, ctx.request);
  }

  const subtotal = items.reduce(
    (sum: number, it: any) => sum + Number(it.price || 0) * Math.max(1, Number(it.quantity || 1)),
    0
  );
  const shippingCost = Math.max(0, Number(body.shipping_cost || 0));
  const discountAmount = Math.max(0, Number(body.discount_amount || 0));
  const total = Math.max(0, subtotal + shippingCost - discountAmount);
  const orderNumber = `KD-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

  if (!isSupabaseConfigured(ctx.env)) {
    return json(
      {
        ok: true,
        order: {
          order_number: orderNumber,
          email: email || 'guest@outfitsbykd.com',
          phone,
          total,
          payment_method: paymentMethod,
          payment_status: resolvedPaymentStatus,
          payment_reference: paymentReference || null,
          shipping_address: { name, phone, address_line: address, city },
          items,
        },
        orderNumber,
        order_number: orderNumber,
        total,
        payment_method: paymentMethod,
        payment_status: resolvedPaymentStatus,
      },
      200,
      {},
      ctx.request
    );
  }

  const customer = await attachCustomer(ctx.request, ctx.env);
  const db = getSupabaseAdmin(ctx.env);

  const inserted = await must<any[]>(
    db
      .from('orders')
      .insert({
        order_number: orderNumber,
        customer_id: customer?.id ?? null,
        email: email || customer?.email || 'guest@outfitsbykd.com',
        phone,
        shipping_name: name,
        shipping_address: address,
        shipping_city: city,
        subtotal,
        shipping_cost: shippingCost,
        discount_amount: discountAmount,
        discount_code: body.discount_code || null,
        total,
        payment_method: paymentMethod,
        payment_status: resolvedPaymentStatus,
        payment_reference: paymentReference || null,
        fulfillment_status: 'unfulfilled',
        notes: String(body.notes || ''),
      })
      .select('*')
  );

  const order = inserted[0];
  if (order?.id) {
    const orderItems = items.map((it: any) => ({
      order_id: order.id,
      product_id: Number(it.product_id) > 0 ? Number(it.product_id) : null,
      variant_id: Number(it.variant_id) > 0 ? Number(it.variant_id) : null,
      title: String(it.title || 'Item'),
      variant_title: String(it.variant_title || it.option1 || ''),
      sku: String(it.sku || ''),
      price: Number(it.price || 0),
      quantity: Math.max(1, Number(it.quantity || 1)),
      image_url: String(it.image || it.image_url || ''),
    }));
    await db.from('order_items').insert(orderItems);
    await db.from('order_events').insert({
      order_id: order.id,
      type: 'created',
      message: paymentReference
        ? `Order ${orderNumber} placed via ${paymentMethod.toUpperCase()} with payment reference ${paymentReference} (awaiting verification).`
        : `Order ${orderNumber} placed via ${paymentMethod.toUpperCase()}.`,
    });
  }

  return json(
    {
      ok: true,
      order,
      orderNumber,
      order_number: orderNumber,
      total,
      payment_method: paymentMethod,
      payment_status: resolvedPaymentStatus,
    },
    201,
    {},
    ctx.request
  );
});
