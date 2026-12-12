import { getDb } from './db.ts';
import { isSupabaseServerConfigured, STORAGE_BUCKET } from './supabase.ts';

const SIDE_MAP_OBJECT = 'showcase-meta/side-images.json';
let columnCheckResult: boolean | null = null;
let cachedSideMap: Record<string, string> | null = null;

export const STARTER_SHOWCASE_SIDE_BY_KEY: Record<string, string> = {
  'kd-charcoal-sherwani-01': '/src/assets/images/cutout_charcoal_side.png',
  'kd-espresso-waistcoat-02': '/src/assets/images/cutout_espresso_side.png',
  'kd-olive-egyptian-05': '/src/assets/images/cutout_olive_side.png',
  'kd-champagne-silk-04': '/src/assets/images/cutout_champagne_side.png',
  'kd-ivory-linen-03': '/src/assets/images/cutout_ivory_side.png',
  'kd-slate-indigo-07': '/src/assets/images/cutout_slate_side.png',
  'kd-sandstone-kaftan-06': '/src/assets/images/cutout_espresso_side.png',
};

export async function hasShowcaseSideColumn(): Promise<boolean> {
  if (!isSupabaseServerConfigured()) return false;
  if (columnCheckResult !== null) return columnCheckResult;
  try {
    const { error } = await getDb().from('showcase_items').select('side_image').limit(1);
    columnCheckResult = !error;
  } catch {
    columnCheckResult = false;
  }
  return columnCheckResult;
}

export async function loadShowcaseSideMap(): Promise<Record<string, string>> {
  if (!isSupabaseServerConfigured()) return { ...STARTER_SHOWCASE_SIDE_BY_KEY };
  if (cachedSideMap) return cachedSideMap;

  try {
    const { data, error } = await getDb().storage.from(STORAGE_BUCKET).download(SIDE_MAP_OBJECT);
    if (!error && data) {
      const text = await data.text();
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object') {
        const merged: Record<string, string> = { ...STARTER_SHOWCASE_SIDE_BY_KEY, ...parsed };
        cachedSideMap = merged;
        return merged;
      }
    }
  } catch {
    // fallback cleanly to starter defaults
  }
  const fallback: Record<string, string> = { ...STARTER_SHOWCASE_SIDE_BY_KEY };
  cachedSideMap = fallback;
  return fallback;
}

export async function saveShowcaseSideMap(updates: Record<string, string>): Promise<void> {
  if (!isSupabaseServerConfigured()) return;
  const current = await loadShowcaseSideMap();
  const next: Record<string, string> = { ...current };
  for (const [k, v] of Object.entries(updates)) {
    if (!k) continue;
    if (v) next[k] = v;
    else delete next[k];
  }
  cachedSideMap = next;
  try {
    const payload = Buffer.from(JSON.stringify(next), 'utf8');
    await getDb().storage.from(STORAGE_BUCKET).upload(SIDE_MAP_OBJECT, payload, {
      contentType: 'application/json',
      upsert: true,
    });
  } catch (err) {
    console.warn('[ShowcaseSideStore] Unable to persist side-image metadata:', err instanceof Error ? err.message : err);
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
