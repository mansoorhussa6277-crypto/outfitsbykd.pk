import type { ProductOption, ProductVariant } from '../../types/store';

export interface ShowcaseExtraOption {
  name: string;
  values: string[];
}

export interface ResolvedShowcaseOptions {
  sizes: string[];
  colors: string[];
  extraOptions: ShowcaseExtraOption[];
  isFootwearSizing: boolean;
}

const SIZE_NAME_RE = /\b(size|sizing|eu|uk|us)\b/i;
const COLOR_NAME_RE = /\b(colou?r|shade|tone|finish)\b/i;
const FOOTWEAR_HINT_RE = /\b(shoe|shoes|footwear|sneaker|sneakers|loafer|loafers|boot|boots|heel|heels|sandal|sandals|slipper|slippers|chappal|khussa|peshawari|oxford|derby|mule|mules|runner|court|trainer|trainers|slide|slides)\b/i;

const COLOR_HEX_MAP: Record<string, string> = {
  black: '#111827',
  obsidian: '#1F2937',
  onyx: '#18181B',
  charcoal: '#374151',
  graphite: '#4B5563',
  grey: '#6B7280',
  gray: '#6B7280',
  slate: '#64748B',
  ash: '#9CA3AF',
  silver: '#CBD5E1',
  white: '#FFFFFF',
  ivory: '#FAF6EE',
  cream: '#F5EEDC',
  'off white': '#F8F6F0',
  offwhite: '#F8F6F0',
  ecru: '#EFEAD8',
  beige: '#D8C7AE',
  sand: '#D4B895',
  sandstone: '#C9A882',
  oat: '#DFD2BE',
  camel: '#B98D5A',
  tan: '#B5895A',
  khaki: '#A6956B',
  nude: '#D8B4A0',
  taupe: '#9C8C7E',
  brown: '#6B442A',
  chocolate: '#4E2E1E',
  espresso: '#3C2820',
  coffee: '#5B3A29',
  rust: '#A44A2C',
  terracotta: '#B85D3B',
  copper: '#B87333',
  gold: '#C9A227',
  champagne: '#D9C39E',
  mustard: '#C69214',
  yellow: '#EAB308',
  amber: '#D97706',
  orange: '#EA580C',
  peach: '#F4B69C',
  coral: '#E57368',
  red: '#B91C1C',
  crimson: '#991B1B',
  maroon: '#6E1E2A',
  burgundy: '#5C1A28',
  wine: '#581C2E',
  plum: '#5B2C4E',
  purple: '#6B21A8',
  lavender: '#B4A7D6',
  lilac: '#C4B5FD',
  pink: '#E57A9A',
  blush: '#EBC3C6',
  rose: '#BE5D74',
  magenta: '#B8296B',
  blue: '#2563EB',
  navy: '#1E2A44',
  'navy blue': '#1E2A44',
  royal: '#1D4ED8',
  cobalt: '#2759C9',
  denim: '#4A6FA5',
  sky: '#7DD3FC',
  'sky blue': '#7DD3FC',
  teal: '#0F766E',
  cyan: '#0891B2',
  mint: '#98D8C8',
  green: '#15803D',
  emerald: '#047857',
  forest: '#1E4620',
  olive: '#556B2F',
  sage: '#7A9175',
  khaki_green: '#6E7F53',
  pistachio: '#93C572',
  lime: '#65A30D',
};

export function normalizeStringList(raw: unknown): string[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) list = parsed;
      } catch {
        list = trimmed.split(',');
      }
    } else {
      list = trimmed.split(',');
    }
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const s = String(item ?? '').trim();
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

export function resolveColorSwatch(colorName: string): string | null {
  const clean = colorName.trim();
  if (!clean) return null;
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(clean)) return clean;
  if (/^rgba?\(/i.test(clean)) return clean;
  const lower = clean.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (COLOR_HEX_MAP[lower]) return COLOR_HEX_MAP[lower];
  // Match multi-word names like "Dark Olive", "Jet Black", "Light Beige"
  const parts = lower.split(' ');
  for (let i = parts.length - 1; i >= 0; i--) {
    if (COLOR_HEX_MAP[parts[i]]) return COLOR_HEX_MAP[parts[i]];
  }
  return null;
}

export function isLightSwatch(hex: string | null): boolean {
  if (!hex || !hex.startsWith('#')) return false;
  let clean = hex.slice(1);
  if (clean.length === 3) clean = clean.split('').map((c) => c + c).join('');
  if (clean.length < 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.78;
}

export function isShoeSizing(
  sizes: string[],
  meta?: { productType?: string; name?: string; fabric?: string }
): boolean {
  if (sizes.length === 0) return false;
  const allShoeLike = sizes.every((sz) => {
    const clean = sz.trim().replace(/^(EU|UK|US)\s*/i, '');
    const num = Number(clean);
    return Number.isFinite(num) && num >= 34 && num <= 50;
  });
  if (!allShoeLike) return false;
  const haystack = `${meta?.productType || ''} ${meta?.name || ''} ${meta?.fabric || ''}`.toLowerCase();
  if (FOOTWEAR_HINT_RE.test(haystack)) return true;
  // Standard EU footwear sizes 35–48 with no clothing letters
  return sizes.every((sz) => {
    const num = Number(sz.trim().replace(/^EU\s*/i, ''));
    return Number.isFinite(num) && num >= 35 && num <= 48;
  });
}

export function formatShowcaseSize(size: string, shoeSizing: boolean): string {
  const clean = size.trim();
  if (!clean) return '';
  if (shoeSizing && !/^(EU|UK|US)\b/i.test(clean)) return `EU ${clean}`;
  return clean;
}

export function resolveShowcaseOptions(input: {
  sizes?: Array<string | number>;
  colors?: string[];
  options?: ProductOption[];
  productType?: string;
  name?: string;
  fabric?: string;
}): ResolvedShowcaseOptions {
  const opts = Array.isArray(input.options) ? input.options : [];
  let sizes: string[] = [];
  let colors: string[] = normalizeStringList(input.colors);
  const extraOptions: ShowcaseExtraOption[] = [];

  for (const op of opts) {
    const opName = String(op?.name || '').trim();
    const values = normalizeStringList(op?.values);
    if (!opName || values.length === 0) continue;

    if (SIZE_NAME_RE.test(opName)) {
      if (sizes.length === 0) sizes = values;
    } else if (COLOR_NAME_RE.test(opName)) {
      const merged = new Set(colors.map((c) => c.toLowerCase()));
      for (const v of values) {
        if (!merged.has(v.toLowerCase())) {
          merged.add(v.toLowerCase());
          colors.push(v);
        }
      }
    } else {
      extraOptions.push({ name: opName, values });
    }
  }

  if (sizes.length === 0) {
    sizes = normalizeStringList(input.sizes);
  }

  const isFootwearSizing = isShoeSizing(sizes, {
    productType: input.productType,
    name: input.name,
    fabric: input.fabric,
  });

  return {
    sizes,
    colors,
    extraOptions,
    isFootwearSizing,
  };
}

export function buildVariantSummary(
  size: string,
  color: string,
  extraSelections: Record<string, string>,
  isFootwearSizing: boolean
): string {
  const parts: string[] = [];
  if (size) parts.push(`Size: ${formatShowcaseSize(size, isFootwearSizing)}`);
  if (color) parts.push(`Color: ${color}`);
  for (const [k, v] of Object.entries(extraSelections)) {
    if (v) parts.push(`${k}: ${v}`);
  }
  return parts.join(' · ') || 'Standard';
}

export function findMatchingVariant(
  variants: ProductVariant[] | undefined,
  size: string,
  color: string,
  extraSelections: Record<string, string>
): ProductVariant | undefined {
  if (!Array.isArray(variants) || variants.length === 0) return undefined;
  const targets = [
    size.trim().toLowerCase(),
    color.trim().toLowerCase(),
    ...Object.values(extraSelections).map((v) => v.trim().toLowerCase()),
  ].filter(Boolean);

  if (targets.length === 0) return variants[0];

  // Exact match covering all selected option values
  const exact = variants.find((v) => {
    const vals = [v.option1, v.option2, v.option3].filter(Boolean).map((x) => String(x).trim().toLowerCase());
    return targets.every((t) => vals.includes(t));
  });
  if (exact) return exact;

  // Fallback: match size first if provided
  if (size.trim()) {
    const sizeLower = size.trim().toLowerCase();
    const bySize = variants.find((v) =>
      [v.option1, v.option2, v.option3].some((x) => x && String(x).trim().toLowerCase() === sizeLower)
    );
    if (bySize) return bySize;
  }

  return variants[0];
}
