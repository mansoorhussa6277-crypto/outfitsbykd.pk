import { hashPassword, signToken } from '../../_lib/auth';
import { buildSetCookie, errorJson, json, readJsonBody, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, must, mustMaybe } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{ name?: string; email?: string; password?: string; phone?: string }>(ctx.request);
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!name || !email || password.length < 6) {
    return errorJson('Name, valid email, and password (min 6 chars) are required.', 400, ctx.request);
  }
  if (!isSupabaseConfigured(ctx.env)) return errorJson('Authentication service is not configured.', 503, ctx.request);

  const db = getSupabaseAdmin(ctx.env);
  const existing = await mustMaybe<any>(db.from('customers').select('id').ilike('email', email).maybeSingle());
  if (existing) return errorJson('An account with this email already exists.', 409, ctx.request);

  const passwordHash = await hashPassword(password);
  const inserted = await must<any[]>(
    db
      .from('customers')
      .insert({
        name,
        email,
        phone: String(body.phone || '').trim(),
        password_hash: passwordHash,
      })
      .select('id, name, email, phone')
  );
  const customer = inserted[0];
  const token = await signToken(ctx.env, { sub: customer.id, email: customer.email, kind: 'customer' });

  return json(
    { ok: true, customer, token },
    201,
    { 'Set-Cookie': buildSetCookie('zayr_customer_session', token) },
    ctx.request
  );
});
