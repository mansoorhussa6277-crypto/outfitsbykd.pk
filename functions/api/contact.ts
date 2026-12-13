import { errorJson, json, readJsonBody, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{ name?: string; email?: string; message?: string; subject?: string }>(ctx.request);
  if (!body.email || !body.message) return errorJson('Email and message are required.', 400, ctx.request);
  if (isSupabaseConfigured(ctx.env)) {
    await getSupabaseAdmin(ctx.env).from('contact_messages').insert({
      name: String(body.name || 'Guest').trim(),
      email: String(body.email).trim().toLowerCase(),
      subject: String(body.subject || '').trim(),
      message: String(body.message).trim(),
    });
  }
  return json({ ok: true, message: 'Message received. Our team will respond shortly.' }, 200, {}, ctx.request);
});
