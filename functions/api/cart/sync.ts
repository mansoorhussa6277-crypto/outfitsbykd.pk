import { json, readJsonBody, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{
    session_id?: string;
    email?: string;
    phone?: string;
    items?: Array<{ price?: number; quantity?: number; title?: string; variant_title?: string }>;
    subtotal?: number;
  }>(ctx.request);

  if (isSupabaseConfigured(ctx.env) && Array.isArray(body.items) && body.items.length > 0) {
    try {
      const db = getSupabaseAdmin(ctx.env);
      const email = body.email ? String(body.email).trim().toLowerCase() : null;
      const phone = body.phone ? String(body.phone).trim() : null;
      const cartId =
        String(body.session_id || '').trim() ||
        (email ? `email_${email}` : phone ? `phone_${phone}` : `guest_${Date.now()}`);

      const computedSubtotal = body.items.reduce(
        (sum, it) => sum + Math.max(0, Number(it?.price || 0)) * Math.max(1, Number(it?.quantity || 1)),
        0
      );
      const subtotal = Math.max(0, Math.round(Number(body.subtotal || 0) || computedSubtotal));

      const payload = {
        cart_id: cartId,
        email,
        phone,
        items: JSON.stringify(body.items),
        subtotal,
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
