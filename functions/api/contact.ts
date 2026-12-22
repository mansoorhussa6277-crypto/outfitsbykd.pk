import { errorJson, json, readJsonBody, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{ name?: string; email?: string; phone?: string; message?: string }>(ctx.request);
  const message = String(body.message || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const phone = String(body.phone || '').trim();
  if ((!email && !phone) || !message) {
    return errorJson('Phone or email and message are required.', 400, ctx.request);
  }
  if (isSupabaseConfigured(ctx.env)) {
    const { error } = await getSupabaseAdmin(ctx.env).from('contact_messages').insert({
      name: String(body.name || 'Guest').trim(),
      email,
      phone,
      message,
      updated_at: new Date().toISOString(),
    });
    if (error) {
      return errorJson(error.message || 'Unable to save message right now.', 500, ctx.request);
    }
  }
  return json({ ok: true, message: 'Message received. Our team will respond shortly.' }, 200, {}, ctx.request);
});
