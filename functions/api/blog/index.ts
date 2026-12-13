import { json, withErrorHandling } from '../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, must } from '../../_lib/supabase';
import type { PagesContext } from '../../_lib/types';

export const onRequestGet = withErrorHandling(async (ctx: PagesContext) => {
  if (!isSupabaseConfigured(ctx.env)) return json({ posts: [] }, 200, {}, ctx.request);
  const posts = await must<any[]>(
    getSupabaseAdmin(ctx.env).from('blog_posts').select('*').eq('status', 'published').order('id', { ascending: false })
  );
  return json({ posts }, 200, {}, ctx.request);
});
