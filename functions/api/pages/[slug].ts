import { errorJson, json, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, mustMaybe } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

export const onRequestGet = withErrorHandling(async (ctx: PagesContext<{ slug: string }>) => {
  const slug = String(ctx.params.slug || '').trim();
  if (!isSupabaseConfigured(ctx.env)) return errorJson('Page not found.', 404, ctx.request);
  const page = await mustMaybe<any>(
    getSupabaseAdmin(ctx.env).from('pages').select('*').eq('slug', slug).maybeSingle()
  );
  if (!page) return errorJson('Page not found.', 404, ctx.request);
  return json({ page }, 200, {}, ctx.request);
});
