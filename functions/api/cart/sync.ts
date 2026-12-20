import { json, readJsonBody, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{ session_id?: string; email?: string; phone?: string; items?: unknown[]; subtotal?: number }>(ctx.request);
  if (isSupabaseConfigured(ctx.env) && body.session_id && Array.isArray(body.items) && body.items.length > 0) {
    try {
      const db = getSupabaseAdmin(ctx.env);
      const cartId = String(body.session_id);
      const payload = {
        cart_id: cartId,
        email: body.email ? String(body.email).trim() : null,
        phone: body.phone ? String(body.phone).trim() : null,
        items: JSON.stringify(body.items),
        subtotal: Math.max(0, Math.round(Number(body.subtotal || 0))),
        updated_at: new Date().toISOString(),
      };
      const { data: existing } = await db
        .from('abandoned_carts')
        .select('id')
        .eq('cart_id', cartId)
        .limit(1)
        .maybeSingle();
      if (existing?.id) {
        await db.from('abandoned_carts').update(payload).eq('id', existing.id);
      } else {
        await db.from('abandoned_carts').insert(payload);
      }
    } catch {
      // Non-fatal cart sync
    }
  }
  return json({ ok: true }, 200, {}, ctx.request);
});
