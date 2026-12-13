import { json, withErrorHandling } from '../_lib/http';
import type { PagesContext } from '../_lib/types';

export const onRequest = withErrorHandling(async (_ctx: PagesContext) => {
  return json({ ok: true, runtime: 'cloudflare-pages-functions' });
});
