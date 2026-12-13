import { errorJson, json, readJsonBody, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<any>(ctx.request);
  if (!body.order_number || !body.reason) {
    return errorJson('Order number and reason are required.', 400, ctx.request);
  }
  if (isSupabaseConfigured(ctx.env)) {
    await getSupabaseAdmin(ctx.env).from('return_requests').insert({
      order_number: String(body.order_number).trim(),
      email: String(body.email || '').trim().toLowerCase(),
      reason: String(body.reason).trim(),
      notes: String(body.notes || '').trim(),
      status: 'pending',
    });
  }
  return json({ ok: true, message: 'Return / exchange request submitted.' }, 201, {}, ctx.request);
});
