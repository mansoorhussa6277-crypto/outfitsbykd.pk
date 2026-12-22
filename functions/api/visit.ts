import { attachCustomer, recordAudit } from '../_lib/auth';
import { json, readJsonBody, withErrorHandling } from '../_lib/http';
import { isSupabaseConfigured } from '../_lib/supabase';
import type { PagesContext } from '../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{
    path?: string;
    referrer?: string;
    device?: string;
    email?: string;
    name?: string;
  }>(ctx.request);

  if (!isSupabaseConfigured(ctx.env)) {
    return json({ ok: true }, 200, {}, ctx.request);
  }

  const customer = await attachCustomer(ctx.request, ctx.env).catch(() => null);
  const cleanPath = String(body.path || '/').slice(0, 180);
  if (cleanPath.startsWith('/admin')) {
    return json({ ok: true }, 200, {}, ctx.request);
  }

  const ua = ctx.request.headers.get('user-agent') || '';
  const device =
    String(body.device || '').trim() ||
    (/mobile|android|iphone|ipad/i.test(ua) ? 'Mobile' : 'Desktop');
  const referrer = String(body.referrer || ctx.request.headers.get('referer') || '').slice(0, 180);
  const email = customer?.email || String(body.email || '').trim().toLowerCase() || '';
  const name = customer?.name || String(body.name || '').trim() || '';

  await recordAudit(
    ctx.env,
    {
      id: customer?.id ?? 0,
      email: email || 'visitor',
      name: name || 'Website Visitor',
      role: 'staff',
      permissions: [],
    },
    'page_visit',
    'visitor',
    cleanPath,
    JSON.stringify({
      path: cleanPath,
      device,
      referrer,
      name: name || 'Guest Visitor',
      email,
    })
  );

  return json({ ok: true }, 200, {}, ctx.request);
});
