import type { Env } from './types';
import { getSupabaseAdmin, isSupabaseConfigured, must, STORAGE_BUCKET } from './supabase';
import { safeJsonParse } from './http';

const SIDE_MAP_OBJECT = 'showcase-meta/side-images.json';

export const STARTER_SHOWCASE_SIDE_BY_KEY: Record<string, string> = {
  'kd-charcoal-sherwani-01': '/src/assets/images/cutout_charcoal_side.webp',
  'kd-espresso-waistcoat-02': '/src/assets/images/cutout_espresso_side.webp',
  'kd-olive-egyptian-05': '/src/assets/images/cutout_olive_side.webp',
  'kd-champagne-silk-04': '/src/assets/images/cutout_champagne_side.webp',
  'kd-ivory-linen-03': '/src/assets/images/cutout_ivory_side.webp',
  'kd-slate-indigo-07': '/src/assets/images/cutout_slate_side.webp',
  'kd-sandstone-kaftan-06': '/src/assets/images/cutout_espresso_side.webp',
};

export async function loadShowcaseSideMap(env: Env): Promise<Record<string, string>> {
  if (!isSupabaseConfigured(env)) return { ...STARTER_SHOWCASE_SIDE_BY_KEY };
  try {
    const { data, error } = await getSupabaseAdmin(env).storage.from(STORAGE_BUCKET).download(SIDE_MAP_OBJECT);
    if (!error && data) {
      const text = await data.text();
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object') {
        return { ...STARTER_SHOWCASE_SIDE_BY_KEY, ...parsed };
      }
    }
  } catch {
    // Fallback cleanly to starter defaults
  }
  return { ...STARTER_SHOWCASE_SIDE_BY_KEY };
}

export async function saveShowcaseSideMap(env: Env, updates: Record<string, string>): Promise<void> {
  if (!isSupabaseConfigured(env)) return;
  const current = await loadShowcaseSideMap(env);
  const next: Record<string, string> = { ...current };
  for (const [k, v] of Object.entries(updates)) {
    if (!k) continue;
    if (v) next[k] = v;
    else delete next[k];
  }
  try {
    const payload = new TextEncoder().encode(JSON.stringify(next));
    await getSupabaseAdmin(env).storage.from(STORAGE_BUCKET).upload(SIDE_MAP_OBJECT, payload, {
      contentType: 'application/json',
      upsert: true,
    });
  } catch {
    // Non-fatal metadata persistence warning
  }
}

export function resolveShowcaseSideImage(
  row: { key?: string; side_image?: string; front_image?: string },
  sideMap: Record<string, string>
): string {
  const fromRow = typeof row.side_image === 'string' ? row.side_image.trim() : '';
  if (fromRow) return fromRow;
  const k = String(row.key || '').trim();
  if (k && sideMap[k]) return sideMap[k];
  return String(row.front_image || '');
}

export async function hydrateProducts(env: Env, products: any[]): Promise<any[]> {
  if (!products.length || !isSupabaseConfigured(env)) return [];
  const db = getSupabaseAdmin(env);
  const ids = products.map((p) => p.id);
  const [images, options, variants] = await Promise.all([
    must<any[]>(db.from('product_images').select('*').in('product_id', ids).order('position', { ascending: true })),
    must<any[]>(db.from('product_options').select('*').in('product_id', ids).order('position', { ascending: true })),
    must<any[]>(db.from('product_variants').select('*').in('product_id', ids).order('id', { ascending: true })),
  ]);

  const imgMap = new Map<number, any[]>();
  const optMap = new Map<number, any[]>();
  const varMap = new Map<number, any[]>();

  for (const im of images) {
    const arr = imgMap.get(im.product_id) || [];
    arr.push(im);
    imgMap.set(im.product_id, arr);
  }
  for (const op of options) {
    const arr = optMap.get(op.product_id) || [];
    arr.push({ ...op, values: safeJsonParse<string[]>(op.values, []) });
    optMap.set(op.product_id, arr);
  }
  for (const v of variants) {
    const arr = varMap.get(v.product_id) || [];
    arr.push(v);
    varMap.set(v.product_id, arr);
  }

  return products.map((p) => ({
    ...p,
    tags: safeJsonParse<string[]>(p.tags, []),
    images: imgMap.get(p.id) || [],
    options: optMap.get(p.id) || [],
    variants: varMap.get(p.id) || [],
  }));
}

export async function getAllSettings(env: Env): Promise<Record<string, string>> {
  if (!isSupabaseConfigured(env)) return {};
  const rows = await must<Array<{ key: string; value: string }>>(
    getSupabaseAdmin(env).from('settings').select('key, value')
  );
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}
