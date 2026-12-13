import { buildClearCookie, json, withErrorHandling } from '../../_lib/http';
import type { PagesContext } from '../../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  return json(
    { ok: true },
    200,
    { 'Set-Cookie': buildClearCookie('zayr_customer_session') },
    ctx.request
  );
});
