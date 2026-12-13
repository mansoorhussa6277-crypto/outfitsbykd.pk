import { json, readJsonBody, withErrorHandling } from '../../_lib/http';
import type { PagesContext } from '../../_lib/types';

export const onRequestPost = withErrorHandling(async (ctx: PagesContext) => {
  await readJsonBody(ctx.request);
  return json({ ok: true, message: 'If an account matches that email, password reset instructions have been sent.' }, 200, {}, ctx.request);
});
