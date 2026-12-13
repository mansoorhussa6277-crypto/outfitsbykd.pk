import { errorJson, json, readJsonBody, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, mustMaybe } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  const body = await readJsonBody<{ code?: string; subtotal?: number }>(ctx.request);
  const code = String(body.code || '').trim().toUpperCase();
  const subtotal = Math.max(0, Number(body.subtotal || 0));
  if (!code) return errorJson('Discount code is required.', 400, ctx.request);
  if (!isSupabaseConfigured(ctx.env)) return errorJson('Invalid discount code.', 404, ctx.request);

  const row = await mustMaybe<any>(
    getSupabaseAdmin(ctx.env).from('discounts').select('*').ilike('code', code).eq('is_active', 1).maybeSingle()
  );
  if (!row) return errorJson('Discount code not found or inactive.', 404, ctx.request);
  if (row.min_order_amount && subtotal < Number(row.min_order_amount)) {
    return errorJson(`Minimum order amount is ${row.min_order_amount}.`, 400, ctx.request);
  }
  const discountAmount =
    row.type === 'percentage'
      ? Math.round((subtotal * Number(row.value || 0)) / 100)
      : Math.min(subtotal, Number(row.value || 0));

  return json(
    {
      valid: true,
      code: row.code,
      type: row.type,
      value: Number(row.value || 0),
      discountAmount,
    },
    200,
    {},
    ctx.request
  );
});
