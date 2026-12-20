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

  const optionIds = options.map((op) => Number(op.id)).filter((id) => Number.isFinite(id) && id > 0);
  let optionValues: any[] = [];
  if (optionIds.length > 0) {
    try {
      optionValues = await must<any[]>(
        db.from('product_option_values').select('*').in('option_id', optionIds).order('id', { ascending: true })
      );
    } catch {
      optionValues = [];
    }
  }

  const imgMap = new Map<number, any[]>();
  const optMap = new Map<number, any[]>();
  const optValMap = new Map<number, string[]>();
  const varMap = new Map<number, any[]>();

  for (const ov of optionValues) {
    const oid = Number(ov.option_id);
    const arr = optValMap.get(oid) || [];
    if (ov.value !== undefined && ov.value !== null && String(ov.value).trim()) {
      arr.push(String(ov.value));
    }
    optValMap.set(oid, arr);
  }
  for (const im of images) {
    const arr = imgMap.get(im.product_id) || [];
    arr.push(im);
    imgMap.set(im.product_id, arr);
  }
  for (const op of options) {
    const arr = optMap.get(op.product_id) || [];
    const fromTable = optValMap.get(Number(op.id)) || [];
    const fallbackInline = safeJsonParse<string[]>(op.values, []);
    arr.push({ ...op, values: fromTable.length > 0 ? fromTable : fallbackInline });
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
    colors: safeJsonParse<string[]>(p.colors, []),
    images: imgMap.get(p.id) || [],
    options: optMap.get(p.id) || [],
    variants: varMap.get(p.id) || [],
  }));
}

export async function getAllSettings(env: Env): Promise<Record<string, any>> {
  if (!isSupabaseConfigured(env)) return {};
  try {
    const { data, error } = await getSupabaseAdmin(env)
      .from('site_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle();
    if (error || !data) return {};
    const row = data as Record<string, any>;
    return {
      ...row,
      announcement_messages: safeJsonParse<string[]>(row.announcement_messages, []),
      announcement_config: safeJsonParse<Record<string, any>>(row.announcement_config, {
        enabled: true,
        bg_color: '#18181B',
        text_color: '#FAF9F6',
      }),
      social_links: safeJsonParse<Record<string, any>>(row.social_links, {}),
      payment_methods: safeJsonParse<Record<string, any>>(row.payment_methods, {
        cod: false,
        jazzcash: true,
        easypaisa: true,
        bank_transfer: true,
        card: false,
      }),
      bank_details: safeJsonParse<Record<string, any>>(row.bank_details, {}),
    };
  } catch {
    return {};
  }
}
