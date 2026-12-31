import type { Env } from './types';
import { getSupabaseAdmin, isSupabaseConfigured, must, STORAGE_BUCKET } from './supabase';
import { safeJsonParse } from './http';
import { DEFAULT_TYPOGRAPHY, normalizeTypography, type TypographySettings } from '../../src/utils/typography';

const SIDE_MAP_OBJECT = 'showcase-meta/side-images.json';
const SHOWCASE_CONFIG_OBJECT = 'showcase-meta/config.json';

export interface ShowcaseConfig {
  dressEyebrow: string;
  dressHeading: string;
  dressSubtitle: string;
  shoeEyebrow: string;
  shoeHeading: string;
  shoeSubtitle: string;
  rotateEyebrow: string;
  rotateHeading: string;
  rotateSubtitle: string;
  rotateEffectsEnabled: boolean;
  showDressShowcase: boolean;
  showShoeShowcase: boolean;
  showRotateShowcase: boolean;
}

export const DEFAULT_SHOWCASE_CONFIG: ShowcaseConfig = {
  dressEyebrow: 'Outfits By KD · Atelier Lineup',
  dressHeading: 'Collection Showcase',
  dressSubtitle: 'Hover any piece to open · Drag to shake · Click for details',
  shoeEyebrow: 'Outfits By KD · Footwear Studio',
  shoeHeading: 'Footwear Collection',
  shoeSubtitle: 'Drag, swipe or hover to inspect · Click the front pair for details',
  rotateEyebrow: 'Outfits By KD · Hoodie Studio',
  rotateHeading: 'The Collection.',
  rotateSubtitle: 'Tap any card — it rotates to the front.',
  rotateEffectsEnabled: true,
  showDressShowcase: true,
  showShoeShowcase: true,
  showRotateShowcase: true,
};

export const STARTER_SHOWCASE_SIDE_BY_KEY: Record<string, string> = {
  'kd-charcoal-sherwani-01': '/src/assets/images/cutout_charcoal_side.webp',
  'kd-espresso-waistcoat-02': '/src/assets/images/cutout_espresso_side.webp',
  'kd-olive-egyptian-05': '/src/assets/images/cutout_olive_side.webp',
  'kd-champagne-silk-04': '/src/assets/images/cutout_champagne_side.webp',
  'kd-ivory-linen-03': '/src/assets/images/cutout_ivory_side.webp',
  'kd-slate-indigo-07': '/src/assets/images/cutout_slate_side.webp',
  'kd-sandstone-kaftan-06': '/src/assets/images/cutout_espresso_side.webp',
};

export const INTERNAL_SECTION_TYPES = new Set(['showcase_config', 'footer_brand', 'showcase_side_images', 'typography_config', 'navy_theme_config']);

export interface FooterBrandMeta {
  footer_logo_url: string;
  footer_logo_text: string;
}

export const DEFAULT_FOOTER_BRAND: FooterBrandMeta = {
  footer_logo_url: '',
  footer_logo_text: '',
};

async function loadInternalConfigRow<T extends Record<string, any>>(
  env: Env,
  sectionType: string
): Promise<Partial<T> | null> {
  if (!isSupabaseConfigured(env)) return null;
  try {
    const { data, error } = await getSupabaseAdmin(env)
      .from('homepage_sections')
      .select('id, content')
      .eq('type', sectionType)
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    const parsed = safeJsonParse<Record<string, any>>(data.content, {});
    return parsed && typeof parsed === 'object' ? (parsed as Partial<T>) : null;
  } catch {
    return null;
  }
}

export async function loadInternalConfigRows(
  env: Env,
  sectionTypes: string[]
): Promise<Record<string, Partial<Record<string, any>> | null>> {
  const out: Record<string, Partial<Record<string, any>> | null> = {};
  for (const t of sectionTypes) out[t] = null;
  if (!isSupabaseConfigured(env) || sectionTypes.length === 0) return out;
  try {
    const { data, error } = await getSupabaseAdmin(env)
      .from('homepage_sections')
      .select('id, type, content')
      .in('type', sectionTypes)
      .order('id', { ascending: false });
    if (error || !Array.isArray(data)) return out;
    for (const row of data) {
      const t = String((row as any)?.type || '');
      if (!t || out[t] !== null) continue;
      const parsed = safeJsonParse<Record<string, any>>((row as any).content, {});
      out[t] = parsed && typeof parsed === 'object' ? parsed : null;
    }
  } catch {
    // Non-fatal fallback
  }
  return out;
}

export const SHOWCASE_MAX_ITEMS = 50;

export function generateShowcaseKey(base: string, isShoe: boolean | 'rotate' = false): string {
  const isRotate = isShoe === 'rotate';
  const shoeFlag = isShoe === true;
  const fallback = shoeFlag ? 'shoe' : isRotate ? 'hoodie' : 'look';
  const cleanBase = String(base || fallback)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || fallback;
  const prefix =
    shoeFlag && !cleanBase.startsWith('kd-shoe-')
      ? 'kd-shoe-'
      : isRotate && !cleanBase.startsWith('kd-rotate-')
        ? 'kd-rotate-'
        : '';
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return `${prefix}${cleanBase}-${suffix}`;
}

export function isMissingSideImageColumnError(err: { message?: string } | null | undefined): boolean {
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('side_image') && (msg.includes('column') || msg.includes('schema cache') || msg.includes('does not exist'));
}

export async function safeShowcaseInsert(
  db: ReturnType<typeof getSupabaseAdmin>,
  payload: Record<string, any>
): Promise<{ data: any; error: { message: string } | null }> {
  const first = await db.from('showcase_items').insert(payload).select('*').maybeSingle();
  if (!first.error) return { data: first.data, error: null };
  if (isMissingSideImageColumnError(first.error) && 'side_image' in payload) {
    const fallbackPayload = { ...payload };
    delete fallbackPayload.side_image;
    const retry = await db.from('showcase_items').insert(fallbackPayload).select('*').maybeSingle();
    return { data: retry.data, error: retry.error };
  }
  return { data: null, error: first.error };
}

export async function safeShowcaseUpdate(
  db: ReturnType<typeof getSupabaseAdmin>,
  id: number,
  payload: Record<string, any>
): Promise<{ error: { message: string } | null }> {
  const first = await db.from('showcase_items').update(payload).eq('id', id);
  if (!first.error) return { error: null };
  if (isMissingSideImageColumnError(first.error) && 'side_image' in payload) {
    const fallbackPayload = { ...payload };
    delete fallbackPayload.side_image;
    const retry = await db.from('showcase_items').update(fallbackPayload).eq('id', id);
    return { error: retry.error };
  }
  return { error: first.error };
}

export async function safeShowcaseBatchUpsert(
  db: ReturnType<typeof getSupabaseAdmin>,
  rows: Record<string, any>[]
): Promise<{ data: any[]; error: { message: string } | null }> {
  if (rows.length === 0) return { data: [], error: null };
  const first = await db.from('showcase_items').upsert(rows, { onConflict: 'id' }).select('*');
  if (!first.error) return { data: Array.isArray(first.data) ? first.data : [], error: null };
  if (isMissingSideImageColumnError(first.error)) {
    const fallbackRows = rows.map((r) => {
      const copy = { ...r };
      delete copy.side_image;
      return copy;
    });
    const retry = await db.from('showcase_items').upsert(fallbackRows, { onConflict: 'id' }).select('*');
    return { data: Array.isArray(retry.data) ? retry.data : [], error: retry.error };
  }
  return { data: [], error: first.error };
}

export async function safeShowcaseBatchInsert(
  db: ReturnType<typeof getSupabaseAdmin>,
  rows: Record<string, any>[]
): Promise<{ data: any[]; error: { message: string } | null }> {
  if (rows.length === 0) return { data: [], error: null };
  const first = await db.from('showcase_items').insert(rows).select('*');
  if (!first.error) return { data: Array.isArray(first.data) ? first.data : [], error: null };
  if (isMissingSideImageColumnError(first.error)) {
    const fallbackRows = rows.map((r) => {
      const copy = { ...r };
      delete copy.side_image;
      return copy;
    });
    const retry = await db.from('showcase_items').insert(fallbackRows).select('*');
    return { data: Array.isArray(retry.data) ? retry.data : [], error: retry.error };
  }
  return { data: [], error: first.error };
}

export async function selectShowcaseItems(
  db: ReturnType<typeof getSupabaseAdmin>,
  opts: { onlyActive?: boolean; withProductJoin?: boolean } = {}
): Promise<any[]> {
  const baseCols = 'id, key, title, front_image, back_image, price, sale_price, fabric, sizes, description, is_center, product_id, sort_order, is_active';
  const withSideCols = `${baseCols}, side_image`;
  const candidates: Array<{ cols: string; hasJoin: boolean }> = [];
  if (opts.withProductJoin) {
    candidates.push({ cols: `${withSideCols}, products(status, deleted_at)`, hasJoin: true });
    candidates.push({ cols: `${baseCols}, products(status, deleted_at)`, hasJoin: true });
  }
  candidates.push({ cols: withSideCols, hasJoin: false });
  candidates.push({ cols: baseCols, hasJoin: false });

  for (const cand of candidates) {
    let q = db.from('showcase_items').select(cand.cols);
    if (opts.onlyActive) q = q.eq('is_active', 1);
    const res = await q.order('sort_order', { ascending: true }).order('id', { ascending: true });
    if (!res.error && Array.isArray(res.data)) {
      if (opts.withProductJoin && !cand.hasJoin) {
        const items = res.data as any[];
        const linkedIds = [...new Set(items.map((r) => Number(r.product_id || 0)).filter((id) => id > 0))];
        const prodMap = new Map<number, { status?: string; deleted_at?: string | null }>();
        if (linkedIds.length > 0) {
          const prodRes = await db.from('products').select('id, status, deleted_at').in('id', linkedIds);
          if (!prodRes.error && Array.isArray(prodRes.data)) {
            for (const p of prodRes.data) prodMap.set(Number(p.id), p);
          }
        }
        return items.map((r) => ({
          ...r,
          products: r.product_id ? prodMap.get(Number(r.product_id)) || null : null,
        }));
      }
      return res.data as any[];
    }
  }
  return [];
}

async function saveInternalConfigRow(
  env: Env,
  sectionType: string,
  title: string,
  payload: Record<string, any>,
  position: number
): Promise<void> {
  if (!isSupabaseConfigured(env)) return;
  const db = getSupabaseAdmin(env);
  const now = new Date().toISOString();
  const serialized = JSON.stringify(payload);
  const { data: existingRows, error: findErr } = await db
    .from('homepage_sections')
    .select('id')
    .eq('type', sectionType)
    .order('id', { ascending: false });
  if (findErr) throw new Error(findErr.message);

  if (Array.isArray(existingRows) && existingRows.length > 0) {
    const primaryId = existingRows[0].id;
    const { error: updErr } = await db
      .from('homepage_sections')
      .update({
        title,
        content: serialized,
        is_visible: 0,
        position,
        updated_at: now,
      })
      .eq('id', primaryId);
    if (updErr) throw new Error(updErr.message);
    if (existingRows.length > 1) {
      const staleIds = existingRows.slice(1).map((r: any) => r.id).filter(Boolean);
      if (staleIds.length > 0) {
        await db.from('homepage_sections').delete().in('id', staleIds);
      }
    }
  } else {
    const { error: insErr } = await db.from('homepage_sections').insert({
      type: sectionType,
      title,
      subtitle: '',
      content: serialized,
      position,
      is_visible: 0,
      updated_at: now,
    });
    if (insErr) throw new Error(insErr.message);
  }
}

export async function loadFooterBrandMeta(env: Env): Promise<FooterBrandMeta> {
  const fromDb = await loadInternalConfigRow<FooterBrandMeta>(env, 'footer_brand');
  if (!fromDb) return { ...DEFAULT_FOOTER_BRAND };
  return {
    footer_logo_url: typeof fromDb.footer_logo_url === 'string' ? fromDb.footer_logo_url : '',
    footer_logo_text: typeof fromDb.footer_logo_text === 'string' ? fromDb.footer_logo_text : '',
  };
}

export async function saveFooterBrandMeta(env: Env, updates: Partial<FooterBrandMeta>): Promise<FooterBrandMeta> {
  const current = await loadFooterBrandMeta(env);
  const next: FooterBrandMeta = {
    footer_logo_url:
      updates.footer_logo_url !== undefined ? String(updates.footer_logo_url || '').trim() : current.footer_logo_url,
    footer_logo_text:
      updates.footer_logo_text !== undefined ? String(updates.footer_logo_text || '').trim() : current.footer_logo_text,
  };
  await saveInternalConfigRow(env, 'footer_brand', 'Footer Brand Config', next, 998);
  return next;
}

export async function loadTypographyConfig(env: Env): Promise<TypographySettings> {
  const fromDb = await loadInternalConfigRow<TypographySettings>(env, 'typography_config');
  if (!fromDb) return { ...DEFAULT_TYPOGRAPHY, heading: { ...DEFAULT_TYPOGRAPHY.heading }, subheading: { ...DEFAULT_TYPOGRAPHY.subheading }, primary: { ...DEFAULT_TYPOGRAPHY.primary } };
  return normalizeTypography(fromDb);
}

export async function saveTypographyConfig(env: Env, updates: unknown): Promise<TypographySettings> {
  const current = await loadTypographyConfig(env);
  const raw = updates && typeof updates === 'object' ? (updates as Record<string, any>) : {};
  const merged = {
    heading: raw.heading ? { ...current.heading, ...raw.heading } : current.heading,
    subheading: raw.subheading ? { ...current.subheading, ...raw.subheading } : current.subheading,
    primary: raw.primary ? { ...current.primary, ...raw.primary } : current.primary,
  };
  const next = normalizeTypography(merged);
  await saveInternalConfigRow(env, 'typography_config', 'Storefront Typography Config', next, 996);
  return next;
}

export async function loadNavyThemeEnabled(env: Env): Promise<boolean> {
  if (!isSupabaseConfigured(env)) return false;
  try {
    const fromSection = await loadInternalConfigRow<{ enabled?: unknown }>(env, 'navy_theme_config');
    if (fromSection && typeof fromSection.enabled === 'boolean') {
      return fromSection.enabled;
    }
    const { data, error } = await getSupabaseAdmin(env)
      .from('site_settings')
      .select('navy_theme_enabled')
      .eq('id', 1)
      .maybeSingle();
    if (!error && data) {
      return Boolean((data as { navy_theme_enabled?: boolean }).navy_theme_enabled);
    }
  } catch {
    // Non-fatal fallback to default OFF
  }
  return false;
}

export async function saveNavyThemeEnabled(env: Env, enabled: boolean): Promise<boolean> {
  const next = Boolean(enabled);
  // Always persist in existing homepage_sections internal config (same pattern as typography_config & footer_brand,
  // zero schema migration required, covered by public_read & admin_all RLS policies).
  await saveInternalConfigRow(env, 'navy_theme_config', 'Navy Premium Theme Config', { enabled: next }, 995);

  // Best-effort sync to site_settings.navy_theme_enabled if that column has been added via SQL migration.
  if (isSupabaseConfigured(env)) {
    try {
      await getSupabaseAdmin(env)
        .from('site_settings')
        .upsert(
          {
            id: 1,
            navy_theme_enabled: next,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        );
    } catch {
      // Ignore missing-column errors safely since homepage_sections already saved the value
    }
  }
  return next;
}

export async function loadShowcaseConfig(env: Env): Promise<ShowcaseConfig> {
  if (!isSupabaseConfigured(env)) return { ...DEFAULT_SHOWCASE_CONFIG };
  // Primary live source: PostgreSQL homepage_sections (zero CDN cache)
  const fromDb = await loadInternalConfigRow<ShowcaseConfig>(env, 'showcase_config');
  if (fromDb) {
    return {
      dressEyebrow: typeof fromDb.dressEyebrow === 'string' ? fromDb.dressEyebrow : DEFAULT_SHOWCASE_CONFIG.dressEyebrow,
      dressHeading: typeof fromDb.dressHeading === 'string' ? fromDb.dressHeading : DEFAULT_SHOWCASE_CONFIG.dressHeading,
      dressSubtitle: typeof fromDb.dressSubtitle === 'string' ? fromDb.dressSubtitle : DEFAULT_SHOWCASE_CONFIG.dressSubtitle,
      shoeEyebrow: typeof fromDb.shoeEyebrow === 'string' ? fromDb.shoeEyebrow : DEFAULT_SHOWCASE_CONFIG.shoeEyebrow,
      shoeHeading: typeof fromDb.shoeHeading === 'string' ? fromDb.shoeHeading : DEFAULT_SHOWCASE_CONFIG.shoeHeading,
      shoeSubtitle: typeof fromDb.shoeSubtitle === 'string' ? fromDb.shoeSubtitle : DEFAULT_SHOWCASE_CONFIG.shoeSubtitle,
      rotateEyebrow: typeof fromDb.rotateEyebrow === 'string' ? fromDb.rotateEyebrow : DEFAULT_SHOWCASE_CONFIG.rotateEyebrow,
      rotateHeading: typeof fromDb.rotateHeading === 'string' ? fromDb.rotateHeading : DEFAULT_SHOWCASE_CONFIG.rotateHeading,
      rotateSubtitle: typeof fromDb.rotateSubtitle === 'string' ? fromDb.rotateSubtitle : DEFAULT_SHOWCASE_CONFIG.rotateSubtitle,
      rotateEffectsEnabled:
        typeof fromDb.rotateEffectsEnabled === 'boolean'
          ? fromDb.rotateEffectsEnabled
          : DEFAULT_SHOWCASE_CONFIG.rotateEffectsEnabled,
      showDressShowcase: typeof fromDb.showDressShowcase === 'boolean' ? fromDb.showDressShowcase : DEFAULT_SHOWCASE_CONFIG.showDressShowcase,
      showShoeShowcase: typeof fromDb.showShoeShowcase === 'boolean' ? fromDb.showShoeShowcase : DEFAULT_SHOWCASE_CONFIG.showShoeShowcase,
      showRotateShowcase: typeof fromDb.showRotateShowcase === 'boolean' ? fromDb.showRotateShowcase : DEFAULT_SHOWCASE_CONFIG.showRotateShowcase,
    };
  }
  // Legacy fallback if older config.json exists in Storage
  try {
    const { data, error } = await getSupabaseAdmin(env).storage.from(STORAGE_BUCKET).download(SHOWCASE_CONFIG_OBJECT);
    if (!error && data) {
      const text = await data.text();
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object') {
        return {
          dressEyebrow: typeof parsed.dressEyebrow === 'string' ? parsed.dressEyebrow : DEFAULT_SHOWCASE_CONFIG.dressEyebrow,
          dressHeading: typeof parsed.dressHeading === 'string' ? parsed.dressHeading : DEFAULT_SHOWCASE_CONFIG.dressHeading,
          dressSubtitle: typeof parsed.dressSubtitle === 'string' ? parsed.dressSubtitle : DEFAULT_SHOWCASE_CONFIG.dressSubtitle,
          shoeEyebrow: typeof parsed.shoeEyebrow === 'string' ? parsed.shoeEyebrow : DEFAULT_SHOWCASE_CONFIG.shoeEyebrow,
          shoeHeading: typeof parsed.shoeHeading === 'string' ? parsed.shoeHeading : DEFAULT_SHOWCASE_CONFIG.shoeHeading,
          shoeSubtitle: typeof parsed.shoeSubtitle === 'string' ? parsed.shoeSubtitle : DEFAULT_SHOWCASE_CONFIG.shoeSubtitle,
          rotateEyebrow: typeof parsed.rotateEyebrow === 'string' ? parsed.rotateEyebrow : DEFAULT_SHOWCASE_CONFIG.rotateEyebrow,
          rotateHeading: typeof parsed.rotateHeading === 'string' ? parsed.rotateHeading : DEFAULT_SHOWCASE_CONFIG.rotateHeading,
          rotateSubtitle: typeof parsed.rotateSubtitle === 'string' ? parsed.rotateSubtitle : DEFAULT_SHOWCASE_CONFIG.rotateSubtitle,
          rotateEffectsEnabled:
            typeof parsed.rotateEffectsEnabled === 'boolean'
              ? parsed.rotateEffectsEnabled
              : DEFAULT_SHOWCASE_CONFIG.rotateEffectsEnabled,
          showDressShowcase: typeof parsed.showDressShowcase === 'boolean' ? parsed.showDressShowcase : DEFAULT_SHOWCASE_CONFIG.showDressShowcase,
          showShoeShowcase: typeof parsed.showShoeShowcase === 'boolean' ? parsed.showShoeShowcase : DEFAULT_SHOWCASE_CONFIG.showShoeShowcase,
          showRotateShowcase: typeof parsed.showRotateShowcase === 'boolean' ? parsed.showRotateShowcase : DEFAULT_SHOWCASE_CONFIG.showRotateShowcase,
        };
      }
    }
  } catch {
    // Fallback cleanly to defaults
  }
  return { ...DEFAULT_SHOWCASE_CONFIG };
}

export async function saveShowcaseConfig(
  env: Env,
  updates: Partial<ShowcaseConfig>,
  existingConfig?: ShowcaseConfig
): Promise<ShowcaseConfig> {
  const current = existingConfig ?? (await loadShowcaseConfig(env));
  const next: ShowcaseConfig = {
    dressEyebrow: typeof updates.dressEyebrow === 'string' ? updates.dressEyebrow.trim() : current.dressEyebrow,
    dressHeading: typeof updates.dressHeading === 'string' ? (updates.dressHeading.trim() || DEFAULT_SHOWCASE_CONFIG.dressHeading) : current.dressHeading,
    dressSubtitle: typeof updates.dressSubtitle === 'string' ? updates.dressSubtitle.trim() : current.dressSubtitle,
    shoeEyebrow: typeof updates.shoeEyebrow === 'string' ? updates.shoeEyebrow.trim() : current.shoeEyebrow,
    shoeHeading: typeof updates.shoeHeading === 'string' ? (updates.shoeHeading.trim() || DEFAULT_SHOWCASE_CONFIG.shoeHeading) : current.shoeHeading,
    shoeSubtitle: typeof updates.shoeSubtitle === 'string' ? updates.shoeSubtitle.trim() : current.shoeSubtitle,
    rotateEyebrow: typeof updates.rotateEyebrow === 'string' ? updates.rotateEyebrow.trim() : current.rotateEyebrow,
    rotateHeading: typeof updates.rotateHeading === 'string' ? (updates.rotateHeading.trim() || DEFAULT_SHOWCASE_CONFIG.rotateHeading) : current.rotateHeading,
    rotateSubtitle: typeof updates.rotateSubtitle === 'string' ? updates.rotateSubtitle.trim() : current.rotateSubtitle,
    rotateEffectsEnabled:
      typeof updates.rotateEffectsEnabled === 'boolean' ? updates.rotateEffectsEnabled : current.rotateEffectsEnabled,
    showDressShowcase: typeof updates.showDressShowcase === 'boolean' ? updates.showDressShowcase : current.showDressShowcase,
    showShoeShowcase: typeof updates.showShoeShowcase === 'boolean' ? updates.showShoeShowcase : current.showShoeShowcase,
    showRotateShowcase: typeof updates.showRotateShowcase === 'boolean' ? updates.showRotateShowcase : current.showRotateShowcase,
  };
  if (!isSupabaseConfigured(env)) return next;
  await saveInternalConfigRow(env, 'showcase_config', 'Showcase Config', next, 999);
  return next;
}

export async function loadShowcaseSideMap(env: Env): Promise<Record<string, string>> {
  if (!isSupabaseConfigured(env)) return { ...STARTER_SHOWCASE_SIDE_BY_KEY };
  const fromDb = await loadInternalConfigRow<Record<string, string>>(env, 'showcase_side_images');
  if (fromDb && typeof fromDb === 'object') {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(fromDb)) {
      if (typeof v === 'string' && v.trim()) clean[k] = v.trim();
    }
    return { ...STARTER_SHOWCASE_SIDE_BY_KEY, ...clean };
  }
  // Legacy fallback if older side-images.json exists in Storage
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

export async function saveShowcaseSideMap(
  env: Env,
  updates: Record<string, string>,
  existingMap?: Record<string, string>
): Promise<Record<string, string>> {
  const current = existingMap ?? (await loadInternalConfigRow<Record<string, string>>(env, 'showcase_side_images'));
  const next: Record<string, string> = {};
  if (current && typeof current === 'object') {
    for (const [k, v] of Object.entries(current)) {
      if (typeof v === 'string' && v.trim()) next[k] = v.trim();
    }
  }
  for (const [k, v] of Object.entries(updates)) {
    const cleanKey = String(k || '').trim();
    if (!cleanKey) continue;
    const cleanVal = String(v || '').trim();
    if (cleanVal) next[cleanKey] = cleanVal;
    else delete next[cleanKey];
  }
  if (!isSupabaseConfigured(env)) return { ...STARTER_SHOWCASE_SIDE_BY_KEY, ...next };
  await saveInternalConfigRow(env, 'showcase_side_images', 'Showcase Side Images', next, 997);
  return { ...STARTER_SHOWCASE_SIDE_BY_KEY, ...next };
}

export function resolveShowcaseSideImage(
  row: { key?: string; side_image?: string; back_image?: string; front_image?: string },
  sideMap: Record<string, string>
): string {
  const k = String(row.key || '').trim();
  const front = typeof row.front_image === 'string' ? row.front_image.trim() : '';
  const fromRow = typeof row.side_image === 'string' ? row.side_image.trim() : '';
  const fromMap = k && typeof sideMap[k] === 'string' ? sideMap[k].trim() : '';
  const fromBack = typeof row.back_image === 'string' ? row.back_image.trim() : '';

  // Prefer any valid side image that is genuinely distinct from front_image
  if (fromRow && fromRow !== front) return fromRow;
  if (fromMap && fromMap !== front) return fromMap;
  if (fromBack && fromBack !== front) return fromBack;

  return fromRow || fromMap || fromBack || front;
}

export async function hydrateProducts(env: Env, products: any[]): Promise<any[]> {
  if (!products.length || !isSupabaseConfigured(env)) return [];
  const db = getSupabaseAdmin(env);
  const ids = products.map((p) => p.id);
  const [images, options, variants] = await Promise.all([
    must<any[]>(db.from('product_images').select('*').in('product_id', ids).order('position', { ascending: true }).order('id', { ascending: true })),
    must<any[]>(db.from('product_options').select('*').in('product_id', ids).order('position', { ascending: true }).order('id', { ascending: true })),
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

  return products.map((p) => {
    const pImages = imgMap.get(p.id) || [];
    const front = String(p.front_image || pImages[0]?.url || '').trim();
    const backRaw = String(p.back_image || '').trim();
    const secondImg = String(pImages[1]?.url || '').trim();
    const sideImage =
      backRaw && backRaw !== front
        ? backRaw
        : secondImg && secondImg !== front
          ? secondImg
          : backRaw || secondImg || front;
    return {
      ...p,
      side_image: sideImage,
      tags: safeJsonParse<string[]>(p.tags, []),
      colors: safeJsonParse<string[]>(p.colors, []),
      sizes: Array.isArray(p.sizes) ? p.sizes : safeJsonParse<string[]>(p.sizes, []),
      images: pImages,
      options: optMap.get(p.id) || [],
      variants: varMap.get(p.id) || [],
    };
  });
}

function dedupeStrings(values: unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    const s = String(val ?? '').trim();
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

export function extractProductSizes(hydrated: any): string[] {
  if (!hydrated) return [];
  const options = Array.isArray(hydrated.options) ? hydrated.options : [];
  const sizeOpt = options.find((op: any) => /\b(size|sizing|eu|uk|us)\b/i.test(String(op?.name || '')));
  if (sizeOpt && Array.isArray(sizeOpt.values) && sizeOpt.values.length > 0) {
    return dedupeStrings(sizeOpt.values);
  }
  const inlineSizes = Array.isArray(hydrated.sizes)
    ? hydrated.sizes
    : safeJsonParse<string[]>(hydrated.sizes, []);
  if (inlineSizes.length > 0) return dedupeStrings(inlineSizes);
  // Fallback to first option only if it is not a color option
  const firstOpt = options[0];
  if (firstOpt && !/\b(colou?r|shade|tone|finish)\b/i.test(String(firstOpt?.name || '')) && Array.isArray(firstOpt.values) && firstOpt.values.length > 0) {
    return dedupeStrings(firstOpt.values);
  }
  return [];
}

export function extractProductColors(hydrated: any): string[] {
  if (!hydrated) return [];
  const inlineColors = Array.isArray(hydrated.colors)
    ? hydrated.colors
    : safeJsonParse<string[]>(hydrated.colors, []);
  const options = Array.isArray(hydrated.options) ? hydrated.options : [];
  const colorOptValues: unknown[] = [];
  for (const op of options) {
    if (/\b(colou?r|shade|tone|finish)\b/i.test(String(op?.name || '')) && Array.isArray(op?.values)) {
      colorOptValues.push(...op.values);
    }
  }
  return dedupeStrings([...inlineColors, ...colorOptValues]);
}

export async function loadLinkedShowcaseProducts(env: Env, rows: any[]): Promise<Map<number, any>> {
  const map = new Map<number, any>();
  if (!isSupabaseConfigured(env) || !Array.isArray(rows) || rows.length === 0) return map;
  const linkedIds = [...new Set(rows.map((r) => Number(r?.product_id || 0)).filter((id) => Number.isFinite(id) && id > 0))];
  if (linkedIds.length === 0) return map;
  const db = getSupabaseAdmin(env);
  const { data, error } = await db.from('products').select('*').in('id', linkedIds);
  if (error || !Array.isArray(data) || data.length === 0) return map;
  const hydratedList = await hydrateProducts(env, data);
  for (const hp of hydratedList) {
    map.set(Number(hp.id), hp);
  }
  return map;
}

export async function getAllSettings(env: Env): Promise<Record<string, any>> {
  if (!isSupabaseConfigured(env)) return {};
  try {
    const [{ data, error }, internalRows] = await Promise.all([
      getSupabaseAdmin(env).from('site_settings').select('*').eq('id', 1).maybeSingle(),
      loadInternalConfigRows(env, ['footer_brand', 'typography_config', 'navy_theme_config']),
    ]);
    const rawFooter = internalRows.footer_brand;
    const footerMeta: FooterBrandMeta = {
      footer_logo_url: typeof rawFooter?.footer_logo_url === 'string' ? rawFooter.footer_logo_url : '',
      footer_logo_text: typeof rawFooter?.footer_logo_text === 'string' ? rawFooter.footer_logo_text : '',
    };
    const rawTypo = internalRows.typography_config;
    const rawNavy = internalRows.navy_theme_config;
    const hasNavyConfig = rawNavy && typeof rawNavy.enabled === 'boolean';
    const typography = rawTypo
      ? normalizeTypography(rawTypo)
      : {
          ...DEFAULT_TYPOGRAPHY,
          heading: { ...DEFAULT_TYPOGRAPHY.heading },
          subheading: { ...DEFAULT_TYPOGRAPHY.subheading },
          primary: { ...DEFAULT_TYPOGRAPHY.primary },
        };
    if (error || !data) {
      return {
        footer_logo_url: footerMeta.footer_logo_url,
        footer_logo_text: footerMeta.footer_logo_text,
        navy_theme_enabled: hasNavyConfig ? Boolean(rawNavy.enabled) : false,
        typography,
      };
    }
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
      navy_theme_enabled: hasNavyConfig ? Boolean(rawNavy.enabled) : Boolean(row.navy_theme_enabled),
      footer_logo_url: footerMeta.footer_logo_url,
      footer_logo_text: footerMeta.footer_logo_text,
      typography,
    };
  } catch {
    return {};
  }
}
