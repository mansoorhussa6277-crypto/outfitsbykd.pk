import { errorJson, json, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, mustMaybe } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

export const onRequestGet = withErrorHandling(async (ctx: PagesContext<{ slug: string }>) => {
  const slug = String(ctx.params.slug || '').trim();
  if (!isSupabaseConfigured(ctx.env)) return errorJson('Post not found.', 404, ctx.request);
  const post = await mustMaybe<any>(
    getSupabaseAdmin(ctx.env).from('blog_posts').select('*').eq('slug', slug).maybeSingle()
  );
  if (!post) return errorJson('Post not found.', 404, ctx.request);
  return json({ post }, 200, {}, ctx.request);
});
