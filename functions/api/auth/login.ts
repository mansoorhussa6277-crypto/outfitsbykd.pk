import { hashPassword, recordAudit, signToken, verifyPassword } from '../../_lib/auth';
import { buildSetCookie, errorJson, json, readJsonBody, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, getSupabaseAuthClient, isSupabaseConfigured, must, mustMaybe } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function deriveNameFromEmail(email: string): string {
  const local = email.split('@')[0] || 'Customer';
  return (
    local
      .replace(/[._-]+/g, ' ')
      .trim()
      .split(/\s+/)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
      .join(' ') || 'Customer'
  );
}

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{ email?: string; password?: string; name?: string }>(ctx.request);
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');

  if (!email || !EMAIL_RE.test(email)) {
    return errorJson('Please enter a valid email address.', 400, ctx.request);
  }
  if (!password || password.length < 6) {
    return errorJson('Password must be at least 6 characters.', 400, ctx.request);
  }
  if (!isSupabaseConfigured(ctx.env)) {
    return errorJson('Authentication service is not configured.', 503, ctx.request);
  }

  const db = getSupabaseAdmin(ctx.env);
  let customer = await mustMaybe<any>(
    db.from('customers').select('*').ilike('email', email).maybeSingle()
  );

  let created = false;
  const nowIso = new Date().toISOString();

  if (!customer) {
    // Auto-create permanent customer account on first valid email & password sign-in
    const passwordHash = await hashPassword(password);
    const displayName = String(body.name || '').trim() || deriveNameFromEmail(email);
    const inserted = await must<any[]>(
      db
        .from('customers')
        .insert({
          name: displayName,
          email,
          phone: '',
          password_hash: passwordHash,
          accepts_marketing: 0,
          tags: JSON.stringify(['customer', 'email_login']),
          total_spent: 0,
          orders_count: 0,
          store_credit: 0,
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select('id, email, name, phone, store_credit')
    );
    customer = inserted[0];
    created = true;
  } else {
    const storedHash = String(customer.password_hash || '');
    let ok = false;

    if (storedHash.startsWith('pbkdf2:')) {
      ok = await verifyPassword(password, storedHash);
    }

    if (!ok) {
      // Fallback for accounts created via Supabase Auth
      try {
        const { data } = await getSupabaseAuthClient(ctx.env).auth.signInWithPassword({ email, password });
        if (data?.session) ok = true;
      } catch {
        ok = false;
      }
    }

    if (!ok && (!storedHash || storedHash === 'guest' || storedHash === 'guest_no_password')) {
      // Guest checkout customer signing in for the first time: securely attach password
      const passwordHash = await hashPassword(password);
      await db.from('customers').update({ password_hash: passwordHash, updated_at: nowIso }).eq('id', customer.id);
      ok = true;
    }

    if (!ok) {
      return errorJson('Incorrect password for this email address.', 401, ctx.request);
    }

    await db.from('customers').update({ updated_at: nowIso }).eq('id', customer.id);
  }

  const token = await signToken(ctx.env, { sub: customer.id, email: customer.email, kind: 'customer' });
  const safeCustomer = {
    id: customer.id,
    email: customer.email,
    name: customer.name,
    phone: customer.phone || '',
    store_credit: Number(customer.store_credit || 0),
  };

  await recordAudit(
    ctx.env,
    { id: Number(customer.id), email: customer.email, name: customer.name, role: 'staff', permissions: [] },
    created ? 'customer_signup_login' : 'customer_login',
    'customer_login',
    customer.id,
    JSON.stringify({ method: 'Email', name: customer.name, email: customer.email, phone: customer.phone || '', created })
  );

  return json(
    { ok: true, created, customer: safeCustomer, token },
    200,
    { 'Set-Cookie': buildSetCookie('zayr_customer_session', token) },
    ctx.request
  );
});
