import { requireCustomer } from '../../_lib/auth';
import { hydrateProducts } from '../../_lib/catalog';
import { errorJson, json, readJsonBody, safeJsonParse, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, must, mustExec, mustMaybe } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

export const onRequest = withErrorHandling(async (ctx: PagesContext<{ path?: string[] }>) => {
  const customer = await requireCustomer(ctx.request, ctx.env);
  const parts = Array.isArray(ctx.params.path) ? ctx.params.path : [];
  const subPath = parts.join('/');
  const method = ctx.request.method.toUpperCase();
  const db = getSupabaseAdmin(ctx.env);

  if (subPath === 'dashboard' && method === 'GET') {
    const [rawOrders, addresses, wishlist, returnsRes, profile] = await Promise.all([
      db.from('orders').select('*').eq('customer_id', customer.id).order('id', { ascending: false }).then((r) => (r.error ? [] : r.data || [])),
      db.from('addresses').select('*').eq('customer_id', customer.id).order('id', { ascending: false }).then((r) => (r.error ? [] : r.data || [])),
      db.from('wishlists').select('product_id').eq('customer_id', customer.id).then((r) => (r.error ? [] : r.data || [])),
      db.from('returns').select('*').ilike('customer_email', customer.email).order('id', { ascending: false }).then((r) => (r.error ? [] : r.data || [])),
      mustMaybe<any>(db.from('customers').select('id, name, email, phone, store_credit').eq('id', customer.id).maybeSingle()),
    ]);

    const orderIds = rawOrders.map((o: any) => Number(o.id)).filter((id: number) => id > 0);
    const itemsByOrder = new Map<number, any[]>();
    if (orderIds.length > 0) {
      const { data: itemRows } = await db.from('order_items').select('*').in('order_id', orderIds);
      if (Array.isArray(itemRows)) {
        for (const it of itemRows) {
          const oid = Number(it.order_id);
          if (!itemsByOrder.has(oid)) itemsByOrder.set(oid, []);
          itemsByOrder.get(oid)!.push(it);
        }
      }
    }

    const orders = rawOrders.map((o: any) => ({
      ...o,
      shipping_address: safeJsonParse<Record<string, any>>(o.shipping_address, {}),
      items: itemsByOrder.get(Number(o.id)) || [],
    }));

    const wishlistProductIds = wishlist.map((w: any) => Number(w.product_id)).filter((id: number) => id > 0);
    let wishlistProducts: any[] = [];
    if (wishlistProductIds.length > 0) {
      const { data: wRows } = await db
        .from('products')
        .select('*')
        .in('id', wishlistProductIds)
        .eq('status', 'active')
        .is('deleted_at', null);
      if (Array.isArray(wRows) && wRows.length > 0) {
        wishlistProducts = await hydrateProducts(ctx.env, wRows);
      }
    }

    const returns = returnsRes.map((r: any) => ({
      ...r,
      items: safeJsonParse<any[]>(r.items, []),
    }));

    return json(
      {
        customer: profile || customer,
        store_credit: Number(profile?.store_credit ?? customer.store_credit ?? 0),
        orders,
        addresses,
        wishlistProductIds,
        wishlistProducts,
        returns,
      },
      200,
      {},
      ctx.request
    );
  }

  if (subPath === 'profile' && method === 'PUT') {
    const body = await readJsonBody<{ name?: string; phone?: string; accepts_marketing?: boolean }>(ctx.request);
    const nextName = String(body.name || customer.name).trim() || customer.name;
    const nextPhone = String(body.phone || '').trim();
    const patch: Record<string, unknown> = {
      name: nextName,
      phone: nextPhone,
      updated_at: new Date().toISOString(),
    };
    if (body.accepts_marketing !== undefined) {
      patch.accepts_marketing = body.accepts_marketing ? 1 : 0;
    }
    const updated = await must<any[]>(
      db
        .from('customers')
        .update(patch)
        .eq('id', customer.id)
        .select('id, name, email, phone, store_credit')
    );
    return json({ ok: true, customer: updated[0] || { ...customer, name: nextName, phone: nextPhone } }, 200, {}, ctx.request);
  }

  if (subPath === 'addresses' && method === 'POST') {
    const body = await readJsonBody<any>(ctx.request);
    const addressLine = String(body.address_line || body.address || '').trim();
    if (!addressLine || !String(body.city || '').trim()) {
      return errorJson('Street address and city are required.', 400, ctx.request);
    }
    const inserted = await must<any[]>(
      db
        .from('addresses')
        .insert({
          customer_id: customer.id,
          name: String(body.name || customer.name).trim(),
          phone: String(body.phone || customer.phone || '').trim(),
          address_line: addressLine,
          city: String(body.city || '').trim(),
          province: String(body.province || 'Punjab').trim(),
          postal_code: String(body.postal_code || '').trim(),
          is_default: body.is_default ? 1 : 0,
          updated_at: new Date().toISOString(),
        })
        .select('*')
    );
    return json({ ok: true, address: inserted[0] }, 201, {}, ctx.request);
  }

  if (parts[0] === 'addresses' && parts[1] && method === 'DELETE') {
    const id = Number(parts[1]);
    if (!Number.isFinite(id) || id <= 0) {
      return errorJson('Invalid address ID.', 400, ctx.request);
    }
    await mustExec(db.from('addresses').delete().eq('id', id).eq('customer_id', customer.id));
    return json({ ok: true }, 200, {}, ctx.request);
  }

  if (subPath === 'wishlist/toggle' && method === 'POST') {
    const body = await readJsonBody<{ product_id?: number }>(ctx.request);
    const pid = Number(body.product_id || 0);
    if (!pid) return errorJson('product_id is required.', 400, ctx.request);
    const existing = await mustMaybe<any>(
      db.from('wishlists').select('id').eq('customer_id', customer.id).eq('product_id', pid).maybeSingle()
    );
    if (existing) {
      await mustExec(db.from('wishlists').delete().eq('id', existing.id));
      return json({ ok: true, saved: false }, 200, {}, ctx.request);
    }
    await mustExec(db.from('wishlists').insert({ customer_id: customer.id, product_id: pid }));
    return json({ ok: true, saved: true }, 200, {}, ctx.request);
  }

  if (subPath === 'wishlist/sync' && method === 'POST') {
    const body = await readJsonBody<{ productIds?: number[] }>(ctx.request);
    const ids = Array.from(
      new Set(Array.isArray(body.productIds) ? body.productIds.map(Number).filter((n) => n > 0) : [])
    );
    if (ids.length > 0) {
      try {
        await db.from('wishlists').upsert(
          ids.map((pid) => ({ customer_id: customer.id, product_id: pid })),
          { onConflict: 'customer_id,product_id' }
        );
      } catch {
        // ignore duplicates
      }
    }
    const rows = await must<any[]>(db.from('wishlists').select('product_id').eq('customer_id', customer.id));
    return json({ ok: true, productIds: rows.map((r) => r.product_id) }, 200, {}, ctx.request);
  }

  return errorJson('Account endpoint not found.', 404, ctx.request);
});
