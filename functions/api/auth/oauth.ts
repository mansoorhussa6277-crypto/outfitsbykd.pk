import { recordAudit, signToken } from '../../_lib/auth';
import { buildSetCookie, errorJson, json, readJsonBody, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, must, mustMaybe } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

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
  const body = await readJsonBody<{ access_token?: string; provider?: string }>(ctx.request);
  const accessToken = String(body.access_token || '').trim();
  const providerRaw = String(body.provider || '').toLowerCase();
  const provider = providerRaw === 'apple' ? 'apple' : 'google';
  const providerLabel = provider === 'apple' ? 'Apple' : 'Google';

  if (!accessToken) {
    return errorJson('OAuth access token is required.', 400, ctx.request);
  }
  if (!isSupabaseConfigured(ctx.env)) {
    return errorJson('Authentication service is not configured.', 503, ctx.request);
  }

  const db = getSupabaseAdmin(ctx.env);
  const { data: userRes, error: authErr } = await db.auth.getUser(accessToken);
  if (authErr || !userRes?.user?.email) {
    return errorJson(`Unable to verify ${providerLabel} sign-in session.`, 401, ctx.request);
  }

  const supaUser = userRes.user;
  const email = String(supaUser.email).trim().toLowerCase();
  const metaName =
    String(
      supaUser.user_metadata?.full_name ||
        supaUser.user_metadata?.name ||
        deriveNameFromEmail(email)
    ).trim() || 'Customer';
  const phone = String(supaUser.phone || supaUser.user_metadata?.phone || '').trim();
  const nowIso = new Date().toISOString();

  let customer = await mustMaybe<any>(
    db.from('customers').select('*').ilike('email', email).maybeSingle()
  );
  let created = false;

  if (!customer) {
    const inserted = await must<any[]>(
      db
        .from('customers')
        .insert({
          name: metaName,
          email,
          phone,
          password_hash: `oauth:${provider}`,
          accepts_marketing: 0,
          tags: JSON.stringify(['customer', `${provider}_oauth`]),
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
    const patch: Record<string, unknown> = { updated_at: nowIso };
    if (!customer.name && metaName) patch.name = metaName;
    if (!customer.phone && phone) patch.phone = phone;
    await db.from('customers').update(patch).eq('id', customer.id);
  }

  const token = await signToken(ctx.env, { sub: customer.id, email: customer.email, kind: 'customer' });
  const safeCustomer = {
    id: customer.id,
    email: customer.email,
    name: customer.name || metaName,
    phone: customer.phone || phone,
    store_credit: Number(customer.store_credit || 0),
  };

  await recordAudit(
    ctx.env,
    { id: Number(customer.id), email: safeCustomer.email, name: safeCustomer.name, role: 'staff', permissions: [] },
    `customer_oauth_${provider}`,
    'customer_login',
    customer.id,
    JSON.stringify({
      method: providerLabel,
      name: safeCustomer.name,
      email: safeCustomer.email,
      phone: safeCustomer.phone,
      created,
    })
  );

  return json(
    { ok: true, created, provider: providerLabel, customer: safeCustomer, token },
    200,
    { 'Set-Cookie': buildSetCookie('zayr_customer_session', token) },
    ctx.request
  );
});
