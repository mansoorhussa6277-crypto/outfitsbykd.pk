import { errorJson, json, readJsonBody, withErrorHandling } from '../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{ email?: string }>(ctx.request);
  const email = String(body.email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) return errorJson('Please enter a valid email address.', 400, ctx.request);
  if (isSupabaseConfigured(ctx.env)) {
    try {
      await getSupabaseAdmin(ctx.env).from('newsletter_subscribers').upsert({ email }, { onConflict: 'email' });
    } catch {
      // ignore duplicate
    }
  }
  return json({ ok: true, message: 'Thank you for subscribing to our dispatch.' }, 200, {}, ctx.request);
});
