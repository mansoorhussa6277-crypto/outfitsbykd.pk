import { requireCustomer } from '../../_lib/auth';
import { errorJson, json, readJsonBody, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, must, mustExec, mustMaybe } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

export const onRequest = withErrorHandling(async (ctx: PagesContext<{ path?: string[] }>) => {
  const customer = await requireCustomer(ctx.request, ctx.env);
  const parts = Array.isArray(ctx.params.path) ? ctx.params.path : [];
  const subPath = parts.join('/');
  const method = ctx.request.method.toUpperCase();
  const db = getSupabaseAdmin(ctx.env);

  if (subPath === 'dashboard' && method === 'GET') {
    const [orders, addresses, wishlist] = await Promise.all([
      must<any[]>(db.from('orders').select('*').eq('customer_id', customer.id).order('id', { ascending: false })),
      must<any[]>(db.from('customer_addresses').select('*').eq('customer_id', customer.id).order('id', { ascending: false })),
      must<any[]>(db.from('wishlists').select('product_id').eq('customer_id', customer.id)),
    ]);
    const profile = await mustMaybe<any>(db.from('customers').select('id, name, email, phone').eq('id', customer.id).maybeSingle());
    return json(
      {
        customer: profile || customer,
        orders,
        addresses,
        wishlistProductIds: wishlist.map((w) => w.product_id),
      },
      200,
      {},
      ctx.request
    );
  }

  if (subPath === 'profile' && method === 'PUT') {
    const body = await readJsonBody<{ name?: string; phone?: string }>(ctx.request);
    await mustExec(
      db
        .from('customers')
        .update({ name: String(body.name || customer.name).trim(), phone: String(body.phone || '').trim() })
        .eq('id', customer.id)
    );
    return json({ ok: true }, 200, {}, ctx.request);
  }

  if (subPath === 'addresses' && method === 'POST') {
    const body = await readJsonBody<any>(ctx.request);
    const inserted = await must<any[]>(
      db
        .from('customer_addresses')
        .insert({
          customer_id: customer.id,
          label: String(body.label || 'Home'),
          name: String(body.name || customer.name),
          phone: String(body.phone || ''),
          address: String(body.address || ''),
          city: String(body.city || ''),
          province: String(body.province || ''),
          postal_code: String(body.postal_code || ''),
        })
        .select('*')
    );
    return json({ ok: true, address: inserted[0] }, 201, {}, ctx.request);
  }

  if (parts[0] === 'addresses' && parts[1] && method === 'DELETE') {
    const id = Number(parts[1]);
    await mustExec(db.from('customer_addresses').delete().eq('id', id).eq('customer_id', customer.id));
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
    const ids = Array.isArray(body.productIds) ? body.productIds.map(Number).filter((n) => n > 0) : [];
    for (const pid of ids) {
      try {
        await db.from('wishlists').upsert({ customer_id: customer.id, product_id: pid }, { onConflict: 'customer_id,product_id' });
      } catch {
        // ignore duplicates
      }
    }
    const rows = await must<any[]>(db.from('wishlists').select('product_id').eq('customer_id', customer.id));
    return json({ ok: true, productIds: rows.map((r) => r.product_id) }, 200, {}, ctx.request);
  }

  return errorJson('Account endpoint not found.', 404, ctx.request);
});
