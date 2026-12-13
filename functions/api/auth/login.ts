import { signToken, verifyPassword } from '../../_lib/auth';
import { buildSetCookie, errorJson, json, readJsonBody, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, getSupabaseAuthClient, isSupabaseConfigured, mustMaybe } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{ email?: string; password?: string }>(ctx.request);
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!email || !password) return errorJson('Email and password are required.', 400, ctx.request);
  if (!isSupabaseConfigured(ctx.env)) return errorJson('Authentication service is not configured.', 503, ctx.request);

  const db = getSupabaseAdmin(ctx.env);
  const customer = await mustMaybe<any>(
    db.from('customers').select('*').ilike('email', email).maybeSingle()
  );
  if (!customer) return errorJson('Invalid email or password.', 401, ctx.request);

  let ok = await verifyPassword(password, String(customer.password_hash || ''));
  if (!ok) {
    // Fallback for accounts migrated/created via Supabase Auth
    try {
      const { data } = await getSupabaseAuthClient(ctx.env).auth.signInWithPassword({ email, password });
      if (data?.session) ok = true;
    } catch {
      ok = false;
    }
  }
  if (!ok) return errorJson('Invalid email or password.', 401, ctx.request);

  const token = await signToken(ctx.env, { sub: customer.id, email: customer.email, kind: 'customer' });
  const safeCustomer = { id: customer.id, email: customer.email, name: customer.name, phone: customer.phone || '' };

  return json(
    { ok: true, customer: safeCustomer, token },
    200,
    { 'Set-Cookie': buildSetCookie('zayr_customer_session', token) },
    ctx.request
  );
});
