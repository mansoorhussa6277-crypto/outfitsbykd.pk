import { hashPassword, recordAudit, signToken } from '../../_lib/auth';
import { buildSetCookie, errorJson, json, readJsonBody, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, must, mustMaybe } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{ name?: string; email?: string; password?: string; phone?: string }>(ctx.request);
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const phone = String(body.phone || '').trim();

  if (!name || !email || !EMAIL_RE.test(email) || password.length < 6) {
    return errorJson('Name, valid email, and password (min 6 chars) are required.', 400, ctx.request);
  }
  if (!isSupabaseConfigured(ctx.env)) return errorJson('Authentication service is not configured.', 503, ctx.request);

  const db = getSupabaseAdmin(ctx.env);
  const existing = await mustMaybe<any>(db.from('customers').select('id, password_hash').ilike('email', email).maybeSingle());
  const nowIso = new Date().toISOString();
  const passwordHash = await hashPassword(password);

  let customer: any;
  if (existing) {
    const storedHash = String(existing.password_hash || '');
    if (storedHash.startsWith('pbkdf2:') || storedHash.startsWith('oauth:')) {
      return errorJson('An account with this email already exists. Please sign in instead.', 409, ctx.request);
    }
    const updated = await must<any[]>(
      db
        .from('customers')
        .update({ name, phone, password_hash: passwordHash, updated_at: nowIso })
        .eq('id', existing.id)
        .select('id, name, email, phone, store_credit')
    );
    customer = updated[0];
  } else {
    const inserted = await must<any[]>(
      db
        .from('customers')
        .insert({
          name,
          email,
          phone,
          password_hash: passwordHash,
          accepts_marketing: 0,
          tags: JSON.stringify(['customer', 'email_signup']),
          total_spent: 0,
          orders_count: 0,
          store_credit: 0,
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select('id, name, email, phone, store_credit')
    );
    customer = inserted[0];
  }

  const token = await signToken(ctx.env, { sub: customer.id, email: customer.email, kind: 'customer' });

  await recordAudit(
    ctx.env,
    { id: Number(customer.id), email: customer.email, name: customer.name, role: 'staff', permissions: [] },
    'customer_signup',
    'customer_login',
    customer.id,
    JSON.stringify({ method: 'Email', name: customer.name, email: customer.email, phone: customer.phone || '', created: true })
  );

  return json(
    { ok: true, customer, token },
    201,
    { 'Set-Cookie': buildSetCookie('zayr_customer_session', token) },
    ctx.request
  );
});
