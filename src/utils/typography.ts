export type TypographyRoleKey = 'primary' | 'heading' | 'subheading';

export interface TypographyRoleSetting {
  fontFamily: string;
  weight: number;
  letterSpacing: number;
  sizeScale: number;
}

export interface TypographySettings {
  primary: TypographyRoleSetting;
  heading: TypographyRoleSetting;
  subheading: TypographyRoleSetting;
}

export interface FontOption {
  family: string;
  label: string;
  category: 'serif' | 'sans-serif';
  weights: number[];
  styleNote: string;
  fallback: string;
}

export interface TypographyPreset {
  id: string;
  name: string;
  mood: string;
  typography: TypographySettings;
}

export const HEADING_FONTS: FontOption[] = [
  {
    family: 'Cormorant Garamond',
    label: 'Cormorant Garamond',
    category: 'serif',
    weights: [400, 500, 600, 700],
    styleNote: 'High-contrast couture editorial serif',
    fallback: 'Georgia, "Times New Roman", serif',
  },
  {
    family: 'Playfair Display',
    label: 'Playfair Display',
    category: 'serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Timeless luxury runway serif',
    fallback: 'Georgia, "Times New Roman", serif',
  },
  {
    family: 'Bodoni Moda',
    label: 'Bodoni Moda',
    category: 'serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Architectural Vogue-inspired display serif',
    fallback: 'Georgia, "Times New Roman", serif',
  },
  {
    family: 'Fraunces',
    label: 'Fraunces',
    category: 'serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Warm modern artisan soft serif',
    fallback: 'Georgia, "Times New Roman", serif',
  },
  {
    family: 'Cinzel',
    label: 'Cinzel',
    category: 'serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Heritage classical display capitals',
    fallback: 'Georgia, "Times New Roman", serif',
  },
  {
    family: 'Outfit',
    label: 'Outfit',
    category: 'sans-serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Crisp sculptural 2026 geometric sans',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
  {
    family: 'Bricolage Grotesque',
    label: 'Bricolage Grotesque',
    category: 'sans-serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Expressive contemporary streetwear grotesque',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
  {
    family: 'Syne',
    label: 'Syne',
    category: 'sans-serif',
    weights: [500, 600, 700],
    styleNote: 'Bold wide avant-garde fashion display',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
  {
    family: 'Barlow Condensed',
    label: 'Barlow Condensed',
    category: 'sans-serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Sharp editorial lookbook condensed sans',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
  {
    family: 'Archivo',
    label: 'Archivo',
    category: 'sans-serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Clean modern neo-grotesque display',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
];

export const SUBHEADING_FONTS: FontOption[] = [
  {
    family: 'Outfit',
    label: 'Outfit',
    category: 'sans-serif',
    weights: [300, 400, 500, 600, 700],
    styleNote: 'Refined geometric companion sans',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
  {
    family: 'Plus Jakarta Sans',
    label: 'Plus Jakarta Sans',
    category: 'sans-serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Airy luxury boutique sans',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
  {
    family: 'DM Sans',
    label: 'DM Sans',
    category: 'sans-serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Balanced modernist sans with crisp tracking',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
  {
    family: 'Manrope',
    label: 'Manrope',
    category: 'sans-serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Sleek technical fashion grotesque',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
  {
    family: 'Urbanist',
    label: 'Urbanist',
    category: 'sans-serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Minimalist modern storefront grotesque',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
  {
    family: 'Cormorant Garamond',
    label: 'Cormorant Garamond',
    category: 'serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Poetic luxury atelier serif',
    fallback: 'Georgia, "Times New Roman", serif',
  },
  {
    family: 'Playfair Display',
    label: 'Playfair Display',
    category: 'serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Editorial serif subhead accent',
    fallback: 'Georgia, "Times New Roman", serif',
  },
  {
    family: 'Fraunces',
    label: 'Fraunces',
    category: 'serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Organic editorial soft serif',
    fallback: 'Georgia, "Times New Roman", serif',
  },
  {
    family: 'Barlow Condensed',
    label: 'Barlow Condensed',
    category: 'sans-serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Compact uppercase eyebrow sans',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
  {
    family: 'Archivo',
    label: 'Archivo',
    category: 'sans-serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Sharp structured subheading sans',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
];

export const PRIMARY_FONTS: FontOption[] = [
  {
    family: 'Plus Jakarta Sans',
    label: 'Plus Jakarta Sans',
    category: 'sans-serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Effortless modern legibility for product & UI copy',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
  {
    family: 'DM Sans',
    label: 'DM Sans',
    category: 'sans-serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Clean luxury retail body font',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
  {
    family: 'Manrope',
    label: 'Manrope',
    category: 'sans-serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Crisp high-density commerce readability',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
  {
    family: 'Urbanist',
    label: 'Urbanist',
    category: 'sans-serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Light airy contemporary fashion copy',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
  {
    family: 'Outfit',
    label: 'Outfit',
    category: 'sans-serif',
    weights: [300, 400, 500, 600, 700],
    styleNote: 'Warm geometric modern copy',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
  {
    family: 'Public Sans',
    label: 'Public Sans',
    category: 'sans-serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Neutral editorial workhorse',
    fallback: '-apple-system, BlinkMacSystemFont, sans-serif',
  },
  {
    family: 'Lora',
    label: 'Lora',
    category: 'serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Refined literary serif for luxury storytelling',
    fallback: 'Georgia, "Times New Roman", serif',
  },
  {
    family: 'Source Serif 4',
    label: 'Source Serif 4',
    category: 'serif',
    weights: [400, 500, 600, 700],
    styleNote: 'Crisp heritage serif body reading experience',
    fallback: 'Georgia, "Times New Roman", serif',
  },
];

export const ROLE_FONT_CATALOG: Record<TypographyRoleKey, FontOption[]> = {
  heading: HEADING_FONTS,
  subheading: SUBHEADING_FONTS,
  primary: PRIMARY_FONTS,
};

const ALL_FONTS_MAP = new Map<string, FontOption>();
for (const list of [HEADING_FONTS, SUBHEADING_FONTS, PRIMARY_FONTS]) {
  for (const font of list) {
    const existing = ALL_FONTS_MAP.get(font.family);
    if (!existing) {
      ALL_FONTS_MAP.set(font.family, { ...font, weights: [...font.weights] });
    } else {
      const merged = Array.from(new Set([...existing.weights, ...font.weights])).sort((a, b) => a - b);
      ALL_FONTS_MAP.set(font.family, { ...existing, weights: merged });
    }
  }
}

export const ALL_TYPOGRAPHY_FONTS: FontOption[] = Array.from(ALL_FONTS_MAP.values());

export const DEFAULT_TYPOGRAPHY: TypographySettings = {
  heading: {
    fontFamily: 'Cormorant Garamond',
    weight: 600,
    letterSpacing: -0.015,
    sizeScale: 1.08,
  },
  subheading: {
    fontFamily: 'Outfit',
    weight: 500,
    letterSpacing: 0.02,
    sizeScale: 1,
  },
  primary: {
    fontFamily: 'Plus Jakarta Sans',
    weight: 400,
    letterSpacing: 0,
    sizeScale: 1,
  },
};

export const TYPOGRAPHY_PRESETS: TypographyPreset[] = [
  {
    id: 'editorial-couture',
    name: 'Editorial Couture',
    mood: 'Luxury serif headings with crisp sculptural sans',
    typography: {
      heading: { fontFamily: 'Cormorant Garamond', weight: 600, letterSpacing: -0.015, sizeScale: 1.08 },
      subheading: { fontFamily: 'Outfit', weight: 500, letterSpacing: 0.02, sizeScale: 1 },
      primary: { fontFamily: 'Plus Jakarta Sans', weight: 400, letterSpacing: 0, sizeScale: 1 },
    },
  },
  {
    id: 'modern-minimalist',
    name: 'Modern Minimalist',
    mood: 'Clean 2026 geometric hierarchy for effortless luxury',
    typography: {
      heading: { fontFamily: 'Outfit', weight: 600, letterSpacing: -0.025, sizeScale: 1 },
      subheading: { fontFamily: 'DM Sans', weight: 500, letterSpacing: 0.01, sizeScale: 1 },
      primary: { fontFamily: 'Plus Jakarta Sans', weight: 400, letterSpacing: 0, sizeScale: 1 },
    },
  },
  {
    id: 'runway-serif',
    name: 'Runway Serif',
    mood: 'Classic high-fashion contrast inspired by Paris ateliers',
    typography: {
      heading: { fontFamily: 'Playfair Display', weight: 600, letterSpacing: -0.01, sizeScale: 1.04 },
      subheading: { fontFamily: 'Manrope', weight: 500, letterSpacing: 0.03, sizeScale: 1 },
      primary: { fontFamily: 'DM Sans', weight: 400, letterSpacing: 0, sizeScale: 1 },
    },
  },
  {
    id: 'luxury-atelier',
    name: 'Luxury Atelier',
    mood: 'High-contrast magazine serif paired with airy copy',
    typography: {
      heading: { fontFamily: 'Bodoni Moda', weight: 600, letterSpacing: -0.01, sizeScale: 1.06 },
      subheading: { fontFamily: 'Cormorant Garamond', weight: 500, letterSpacing: 0.03, sizeScale: 1.06 },
      primary: { fontFamily: 'DM Sans', weight: 400, letterSpacing: 0, sizeScale: 1 },
    },
  },
  {
    id: 'bold-contemporary',
    name: 'Bold Contemporary',
    mood: 'Confident neo-grotesque energy for modern drops',
    typography: {
      heading: { fontFamily: 'Bricolage Grotesque', weight: 600, letterSpacing: -0.03, sizeScale: 1 },
      subheading: { fontFamily: 'Urbanist', weight: 500, letterSpacing: 0.02, sizeScale: 1 },
      primary: { fontFamily: 'Manrope', weight: 400, letterSpacing: 0, sizeScale: 1 },
    },
  },
  {
    id: 'heritage-craft',
    name: 'Heritage Craft',
    mood: 'Warm tactile serifs tailored for artisanal textiles',
    typography: {
      heading: { fontFamily: 'Fraunces', weight: 600, letterSpacing: -0.02, sizeScale: 1.02 },
      subheading: { fontFamily: 'Plus Jakarta Sans', weight: 500, letterSpacing: 0.02, sizeScale: 1 },
      primary: { fontFamily: 'Source Serif 4', weight: 400, letterSpacing: 0, sizeScale: 1 },
    },
  },
];

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function getFontOption(family: string, role?: TypographyRoleKey): FontOption | undefined {
  const clean = String(family || '').trim();
  if (role) {
    const match = ROLE_FONT_CATALOG[role].find((f) => f.family.toLowerCase() === clean.toLowerCase());
    if (match) return match;
  }
  return Array.from(ALL_FONTS_MAP.values()).find((f) => f.family.toLowerCase() === clean.toLowerCase());
}

export function formatFontStack(family: string, role?: TypographyRoleKey): string {
  const opt = getFontOption(family, role);
  const safeFamily = (opt?.family || DEFAULT_TYPOGRAPHY[role || 'primary'].fontFamily).replace(/"/g, '');
  const fallback = opt?.fallback || (opt?.category === 'serif' ? 'Georgia, serif' : '-apple-system, BlinkMacSystemFont, sans-serif');
  return `"${safeFamily}", ${fallback}`;
}

export function normalizeRoleSetting(raw: unknown, role: TypographyRoleKey): TypographyRoleSetting {
  const defaults = DEFAULT_TYPOGRAPHY[role];
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const candidateFamily = typeof obj.fontFamily === 'string' ? obj.fontFamily.trim() : defaults.fontFamily;
  const option = getFontOption(candidateFamily, role) || getFontOption(defaults.fontFamily, role)!;

  const rawWeight = Number(obj.weight);
  const weight = Number.isFinite(rawWeight)
    ? option.weights.reduce((best, w) => (Math.abs(w - rawWeight) < Math.abs(best - rawWeight) ? w : best), option.weights[0])
    : option.weights.includes(defaults.weight)
      ? defaults.weight
      : option.weights[0];

  const rawTracking = obj.letterSpacing !== undefined ? Number(obj.letterSpacing) : defaults.letterSpacing;
  const letterSpacing = Number(clamp(Number.isFinite(rawTracking) ? rawTracking : defaults.letterSpacing, -0.04, 0.16).toFixed(3));

  const rawScale = obj.sizeScale !== undefined ? Number(obj.sizeScale) : defaults.sizeScale;
  const sizeScale = Number(clamp(Number.isFinite(rawScale) ? rawScale : defaults.sizeScale, 0.85, 1.25).toFixed(2));

  return {
    fontFamily: option.family,
    weight,
    letterSpacing,
    sizeScale,
  };
}

export function normalizeTypography(raw: unknown): TypographySettings {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    heading: normalizeRoleSetting(obj.heading, 'heading'),
    subheading: normalizeRoleSetting(obj.subheading, 'subheading'),
    primary: normalizeRoleSetting(obj.primary, 'primary'),
  };
}

export function buildGoogleFontsUrl(families: string[]): string {
  const uniqueFamilies = Array.from(
    new Set(
      families
        .map((f) => String(f || '').trim())
        .filter(Boolean)
    )
  );
  if (uniqueFamilies.length === 0) return '';

  const parts: string[] = [];
  for (const name of uniqueFamilies) {
    const opt = ALL_FONTS_MAP.get(name);
    const weights = opt ? opt.weights : [400, 500, 600, 700];
    const encoded = encodeURIComponent(name).replace(/%20/g, '+');
    parts.push(`family=${encoded}:wght@${weights.join(';')}`);
  }
  return `https://fonts.googleapis.com/css2?${parts.join('&')}&display=swap`;
}

function ensureStylesheetLink(id: string, href: string): void {
  if (typeof document === 'undefined' || !href) return;
  const existing = document.getElementById(id) as HTMLLinkElement | null;
  if (existing) {
    if (existing.getAttribute('href') !== href) {
      existing.setAttribute('href', href);
    }
    return;
  }
  const link = document.createElement('link');
  link.id = id;
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
}

export function applyTypographyToDocument(raw?: unknown): TypographySettings {
  const normalized = normalizeTypography(raw);
  if (typeof document === 'undefined') return normalized;

  const root = document.documentElement;
  const primaryStack = formatFontStack(normalized.primary.fontFamily, 'primary');
  const headingStack = formatFontStack(normalized.heading.fontFamily, 'heading');
  const subheadingStack = formatFontStack(normalized.subheading.fontFamily, 'subheading');

  root.style.setProperty('--font-primary', primaryStack);
  root.style.setProperty('--font-sans', primaryStack);
  root.style.setProperty('--font-heading', headingStack);
  root.style.setProperty('--font-display', headingStack);
  root.style.setProperty('--font-subheading', subheadingStack);

  root.style.setProperty('--primary-weight', String(normalized.primary.weight));
  root.style.setProperty('--primary-tracking', `${normalized.primary.letterSpacing}em`);
  root.style.setProperty('--primary-scale', String(normalized.primary.sizeScale));

  root.style.setProperty('--heading-weight', String(normalized.heading.weight));
  root.style.setProperty('--heading-tracking', `${normalized.heading.letterSpacing}em`);
  root.style.setProperty('--heading-scale', String(normalized.heading.sizeScale));

  root.style.setProperty('--subheading-weight', String(normalized.subheading.weight));
  root.style.setProperty('--subheading-tracking', `${normalized.subheading.letterSpacing}em`);
  root.style.setProperty('--subheading-scale', String(normalized.subheading.sizeScale));

  // Dynamically load active font families from Google Fonts so admin edits reflect live immediately
  const activeUrl = buildGoogleFontsUrl([
    normalized.heading.fontFamily,
    normalized.subheading.fontFamily,
    normalized.primary.fontFamily,
    'Plus Jakarta Sans',
  ]);
  ensureStylesheetLink('obkd-dynamic-fonts', activeUrl);

  return normalized;
}

export function loadTypographyCatalogPreviewFonts(): void {
  const url = buildGoogleFontsUrl(ALL_TYPOGRAPHY_FONTS.map((f) => f.family));
  ensureStylesheetLink('obkd-font-previews', url);
}
