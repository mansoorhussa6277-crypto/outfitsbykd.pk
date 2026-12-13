import { json, readJsonBody, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{ session_id?: string; email?: string; items?: unknown[]; subtotal?: number }>(ctx.request);
  if (isSupabaseConfigured(ctx.env) && body.session_id && Array.isArray(body.items) && body.items.length > 0) {
    try {
      await getSupabaseAdmin(ctx.env)
        .from('abandoned_checkouts')
        .upsert(
          {
            session_id: String(body.session_id),
            email: body.email || null,
            cart_json: JSON.stringify(body.items),
            subtotal: Number(body.subtotal || 0),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'session_id' }
        );
    } catch {
      // Non-fatal cart sync
    }
  }
  return json({ ok: true }, 200, {}, ctx.request);
});
