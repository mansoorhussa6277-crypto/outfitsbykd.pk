import type { HeroButton, HeroSlide, HeroSliderSettings, HomepageSection } from '../types/store';

export const DEFAULT_HERO_SLIDER: HeroSliderSettings = {
  autoplay: true,
  speedMs: 5500,
  showArrows: true,
  showDots: true,
  heightDesktopVh: 86,
  heightTabletVh: 74,
  heightMobileVh: 70,
};

export function normalizeSocialUrl(raw: unknown, fallback: string): string {
  const value = String(raw || '').trim();
  if (!value) return fallback;
  if (/^javascript:/i.test(value) || /^data:/i.test(value)) return fallback;
  if (/^https?:\/\//i.test(value)) return value;
  return `https://${value.replace(/^\/+/, '')}`;
}

const DUMMY_HERO_IMAGE_MARKERS = [
  'hero_atelier_editorial_1796932376219.webp',
  'artisanal_leather_shawl_craft_1796932377362.webp',
];

export function isDummyHeroImageUrl(url: unknown): boolean {
  const raw = String(url || '').trim().toLowerCase();
  if (!raw) return false;
  return DUMMY_HERO_IMAGE_MARKERS.some((marker) => raw.includes(marker));
}

export function resolveHeroBannerSources(
  slide?: Partial<Pick<HeroSlide, 'heroBannerDesktop' | 'heroBannerMobile'>> | null
): {
  desktopRaw: string;
  mobileRaw: string;
  displayDesktop: string;
  displayMobile: string;
  hasDesktopOwn: boolean;
  hasMobileOwn: boolean;
  isBothEmpty: boolean;
} {
  const rawDesktop = String(slide?.heroBannerDesktop || '').trim();
  const rawMobile = String(slide?.heroBannerMobile || '').trim();
  const desktopRaw = isDummyHeroImageUrl(rawDesktop) ? '' : rawDesktop;
  const mobileRaw = isDummyHeroImageUrl(rawMobile) ? '' : rawMobile;
  const displayDesktop = desktopRaw;
  const displayMobile = mobileRaw;
  return {
    desktopRaw,
    mobileRaw,
    displayDesktop,
    displayMobile,
    hasDesktopOwn: Boolean(desktopRaw),
    hasMobileOwn: Boolean(mobileRaw),
    isBothEmpty: !desktopRaw && !mobileRaw,
  };
}

export function createDefaultHeroSlide(overrides: Partial<HeroSlide> = {}): HeroSlide {
  return {
    id: overrides.id || `slide-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    visible: true,
    heroBannerDesktop: '',
    heroBannerMobile: '',
    fit: 'cover',
    focalX: 50,
    focalY: 35,
    focalXDesktop: overrides.focalXDesktop ?? overrides.focalX ?? 50,
    focalYDesktop: overrides.focalYDesktop ?? overrides.focalY ?? 35,
    focalXMobile: overrides.focalXMobile ?? overrides.focalX ?? 50,
    focalYMobile: overrides.focalYMobile ?? overrides.focalY ?? 35,
    overlayColor: '#FFFFFF',
    overlayOpacity: 0,
    eyebrow: '',
    heading: 'Crafted for Warm Days & Quiet Evenings',
    subheading: '',
    buttonText: 'Shop Now',
    buttonLink: '/collections/all',
    secondaryText: '',
    secondaryLink: '',
    textAlign: 'left',
    verticalAlign: 'bottom',
    textColor: '#EAE7E1',
    fontSize: 'lg',
    ...overrides,
  };
}

export function normalizeHeroConfig(section?: Partial<HomepageSection> | null): {
  slides: HeroSlide[];
  slider: HeroSliderSettings;
} {
  const content = (section?.content || {}) as Record<string, any>;
  const rawSlider = content.slider || {};
  const slider: HeroSliderSettings = {
    autoplay: rawSlider.autoplay !== undefined ? Boolean(rawSlider.autoplay) : DEFAULT_HERO_SLIDER.autoplay,
    speedMs: Number(rawSlider.speedMs) >= 1500 ? Number(rawSlider.speedMs) : DEFAULT_HERO_SLIDER.speedMs,
    showArrows: rawSlider.showArrows !== undefined ? Boolean(rawSlider.showArrows) : DEFAULT_HERO_SLIDER.showArrows,
    showDots: rawSlider.showDots !== undefined ? Boolean(rawSlider.showDots) : DEFAULT_HERO_SLIDER.showDots,
    heightDesktopVh: clampNum(rawSlider.heightDesktopVh, 40, 100, DEFAULT_HERO_SLIDER.heightDesktopVh),
    heightTabletVh: clampNum(rawSlider.heightTabletVh, 35, 95, DEFAULT_HERO_SLIDER.heightTabletVh),
    heightMobileVh: clampNum(rawSlider.heightMobileVh, 35, 95, DEFAULT_HERO_SLIDER.heightMobileVh),
  };

  if (Array.isArray(content.slides) && content.slides.length > 0) {
    const slides: HeroSlide[] = content.slides.map((s: any, i: number) => {
      const hasExplicitDesktop = s.heroBannerDesktop !== undefined;
      const legacyDesktop =
        s.desktopImage !== undefined
          ? String(s.desktopImage || '')
          : i === 0 && content.heroBannerDesktop !== undefined
          ? String(content.heroBannerDesktop || '')
          : i === 0 && content.image !== undefined
          ? String(content.image || '')
          : '';
      const resolvedDesktop = hasExplicitDesktop ? String(s.heroBannerDesktop || '') : legacyDesktop;

      const hasExplicitMobile = s.heroBannerMobile !== undefined;
      let resolvedMobile = '';
      if (hasExplicitMobile) {
        resolvedMobile = String(s.heroBannerMobile || '');
      } else if (s.mobileImage !== undefined) {
        const legacyMob = String(s.mobileImage || '');
        // Legacy bug copied desktop image directly into mobileImage; do not treat duplicate as separate upload
        resolvedMobile = legacyMob && legacyMob !== resolvedDesktop ? legacyMob : '';
      } else if (i === 0 && content.heroBannerMobile !== undefined) {
        resolvedMobile = String(content.heroBannerMobile || '');
      }

      const rawSlideColor = String(s.textColor || '').trim().toLowerCase();
      const normalizedSlideColor =
        !rawSlideColor || ['#fff', '#ffffff', '#f2efe9', '#faf9f6', '#f7f7f8', '#1f2937'].includes(rawSlideColor)
          ? '#EAE7E1'
          : s.textColor;

      return createDefaultHeroSlide({
        id: String(s.id || `slide-${i + 1}`),
        visible: s.visible !== false,
        heroBannerDesktop: resolvedDesktop,
        heroBannerMobile: resolvedMobile,
        fit: s.fit === 'contain' ? 'contain' : 'cover',
        focalX: clampNum(s.focalX, 0, 100, 50),
        focalY: clampNum(s.focalY, 0, 100, 35),
        focalXDesktop: clampNum(s.focalXDesktop ?? s.focalX, 0, 100, 50),
        focalYDesktop: clampNum(s.focalYDesktop ?? s.focalY, 0, 100, 35),
        focalXMobile: clampNum(s.focalXMobile ?? s.focalX, 0, 100, 50),
        focalYMobile: clampNum(s.focalYMobile ?? s.focalY, 0, 100, 35),
        overlayColor: s.overlayColor || '#FFFFFF',
        overlayOpacity: clampNum(s.overlayOpacity, 0, 85, 0),
        eyebrow: '',
        heading:
          s.heading !== undefined && s.heading !== null
            ? String(s.heading)
            : section?.title !== undefined && section?.title !== null
            ? String(section.title)
            : 'Crafted for Warm Days & Quiet Evenings',
        subheading: '',
        buttonText:
          s.buttonText !== undefined && s.buttonText !== null
            ? String(s.buttonText)
            : content.ctaText !== undefined && content.ctaText !== null
            ? String(content.ctaText)
            : 'Shop Now',
        buttonLink:
          s.buttonLink !== undefined && s.buttonLink !== null
            ? String(s.buttonLink)
            : content.ctaUrl !== undefined && content.ctaUrl !== null
            ? String(content.ctaUrl)
            : '/collections/all',
        buttons: Array.isArray(s.buttons)
          ? s.buttons.map((b: any, bi: number): HeroButton => ({
              id: String(b?.id || `btn-${i + 1}-${bi + 1}`),
              text: String(b?.text ?? ''),
              link: String(b?.link ?? '/collections/all'),
              style: b?.style === 'outline' ? 'outline' : 'solid',
              syncWithHeading: b?.syncWithHeading !== false,
              bgColor: typeof b?.bgColor === 'string' && b.bgColor.trim() ? b.bgColor.trim() : undefined,
              textColor: typeof b?.textColor === 'string' && b.textColor.trim() ? b.textColor.trim() : undefined,
              borderColor: typeof b?.borderColor === 'string' && b.borderColor.trim() ? b.borderColor.trim() : undefined,
              showArrow: b?.showArrow !== false,
            }))
          : undefined,
        secondaryText: '',
        secondaryLink: '',
        textAlign: 'left',
        verticalAlign: s.verticalAlign === 'top' || s.verticalAlign === 'middle' ? s.verticalAlign : 'bottom',
        textColor: normalizedSlideColor,
        fontSize: ['sm', 'md', 'lg', 'xl'].includes(s.fontSize) ? s.fontSize : 'lg',
      });
    });
    return { slides, slider };
  }

  const topDesktop =
    content.heroBannerDesktop !== undefined
      ? String(content.heroBannerDesktop || '')
      : content.image !== undefined
      ? String(content.image || '')
      : '';
  const topMobile =
    content.heroBannerMobile !== undefined ? String(content.heroBannerMobile || '') : '';

  return {
    slides: [
      createDefaultHeroSlide({
        id: 'slide-1',
        heroBannerDesktop: topDesktop,
        heroBannerMobile: topMobile,
        eyebrow: '',
        heading: section?.title || 'Crafted for Warm Days & Quiet Evenings',
        subheading: '',
        buttonText: content.ctaText || 'Shop Now',
        buttonLink: content.ctaUrl || '/collections/all',
        secondaryText: '',
        secondaryLink: '',
      }),
    ],
    slider,
  };
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function resolveReadableContrast(hex: string): string {
  const clean = String(hex || '').trim().replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.length >= 6
      ? clean.slice(0, 6)
      : '';
  if (!/^[0-9a-f]{6}$/i.test(full)) return '#171717';
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum > 0.56 ? '#171717' : '#FFFFFF';
}

export function getHeroSlideButtons(slide?: Partial<HeroSlide> | null): HeroButton[] {
  if (!slide) return [];
  if (Array.isArray(slide.buttons)) {
    return slide.buttons;
  }
  const out: HeroButton[] = [];
  if (slide.buttonText) {
    out.push({
      id: `${slide.id || 'slide'}-btn-1`,
      text: String(slide.buttonText),
      link: String(slide.buttonLink || '/collections/all'),
      style: 'solid',
      syncWithHeading: true,
      showArrow: true,
    });
  }
  if (slide.secondaryText) {
    out.push({
      id: `${slide.id || 'slide'}-btn-2`,
      text: String(slide.secondaryText),
      link: String(slide.secondaryLink || '/collections/all'),
      style: 'outline',
      syncWithHeading: true,
      showArrow: false,
    });
  }
  return out;
}

export function resolveHeroButtonColors(
  btn: HeroButton,
  headingColor: string
): { backgroundColor: string; borderColor: string; color: string } {
  const safeHeading = headingColor || '#EAE7E1';
  const isOutline = btn.style === 'outline';
  if (btn.syncWithHeading !== false) {
    if (isOutline) {
      return {
        backgroundColor: 'transparent',
        borderColor: safeHeading,
        color: safeHeading,
      };
    }
    return {
      backgroundColor: safeHeading,
      borderColor: safeHeading,
      color: resolveReadableContrast(safeHeading),
    };
  }
  const bg = isOutline ? 'transparent' : btn.bgColor || safeHeading;
  const border = btn.borderColor || (isOutline ? btn.textColor || safeHeading : bg);
  const text = btn.textColor || (isOutline ? border : resolveReadableContrast(bg));
  return {
    backgroundColor: bg,
    borderColor: border,
    color: text,
  };
}

export function getHeroFocalPoint(
  slide: Partial<HeroSlide> | null | undefined,
  device: 'desktop' | 'mobile'
): { x: number; y: number } {
  if (!slide) return { x: 50, y: 35 };
  if (device === 'mobile') {
    return {
      x: clampNum(slide.focalXMobile ?? slide.focalX, 0, 100, 50),
      y: clampNum(slide.focalYMobile ?? slide.focalY, 0, 100, 35),
    };
  }
  return {
    x: clampNum(slide.focalXDesktop ?? slide.focalX, 0, 100, 50),
    y: clampNum(slide.focalYDesktop ?? slide.focalY, 0, 100, 35),
  };
}

export function hexToRgba(hex: string, opacityPct: number): string {
  const clean = (hex || '#000000').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return `rgba(0, 0, 0, ${Math.max(0, Math.min(1, opacityPct / 100))})`;
  }
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  const a = Math.max(0, Math.min(1, opacityPct / 100));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

export function dataUrlByteSize(dataUrl: string): number {
  const idx = dataUrl.indexOf(',');
  if (idx < 0) return dataUrl.length;
  const base64 = dataUrl.slice(idx + 1);
  return Math.floor((base64.length * 3) / 4);
}

export async function canvasToCompressedWebP(
  canvas: HTMLCanvasElement,
  maxBytes = 100 * 1024
): Promise<{ dataUrl: string; width: number; height: number; byteSize: number }> {
  let workingCanvas = canvas;
  const qualities = [0.85, 0.78, 0.7, 0.6, 0.5, 0.4, 0.32];

  for (let pass = 0; pass < 5; pass++) {
    for (const q of qualities) {
      let url = workingCanvas.toDataURL('image/webp', q);
      if (!url.startsWith('data:image/webp')) {
        url = workingCanvas.toDataURL('image/jpeg', q);
      }
      const size = dataUrlByteSize(url);
      if (size <= maxBytes) {
        return { dataUrl: url, width: workingCanvas.width, height: workingCanvas.height, byteSize: size };
      }
    }
    const minEdge = Math.min(workingCanvas.width, workingCanvas.height);
    if (minEdge <= 280) break;
    const scale = 0.78;
    const nextW = Math.max(240, Math.round(workingCanvas.width * scale));
    const nextH = Math.max(240, Math.round(workingCanvas.height * scale));
    const scaled = document.createElement('canvas');
    scaled.width = nextW;
    scaled.height = nextH;
    const ctx = scaled.getContext('2d');
    if (!ctx) break;
    ctx.drawImage(workingCanvas, 0, 0, nextW, nextH);
    workingCanvas = scaled;
  }

  let fallbackUrl = workingCanvas.toDataURL('image/webp', 0.32);
  if (!fallbackUrl.startsWith('data:image/webp')) {
    fallbackUrl = workingCanvas.toDataURL('image/jpeg', 0.55);
  }
  return {
    dataUrl: fallbackUrl,
    width: workingCanvas.width,
    height: workingCanvas.height,
    byteSize: dataUrlByteSize(fallbackUrl),
  };
}

export async function compressFileToWebP(
  file: File,
  opts: { maxWidth?: number; maxHeight?: number; maxBytes?: number } = {}
): Promise<{ dataUrl: string; width: number; height: number; byteSize: number }> {
  const maxWidth = opts.maxWidth ?? 1600;
  const maxHeight = opts.maxHeight ?? 1600;
  const maxBytes = opts.maxBytes ?? 100 * 1024;

  const raw = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });

  if (file.type === 'image/gif') {
    return { dataUrl: raw, width: 0, height: 0, byteSize: file.size };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid or unsupported image file.'));
    el.src = raw;
  });

  let { width, height } = img;
  if (width > maxWidth || height > maxHeight) {
    const ratio = Math.min(maxWidth / width, maxHeight / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: raw, width, height, byteSize: dataUrlByteSize(raw) };
  }
  ctx.drawImage(img, 0, 0, width, height);
  return canvasToCompressedWebP(canvas, maxBytes);
}

/**
 * Inspects an uploaded image file on an offscreen HTML5 Canvas to detect whether
 * it contains genuine alpha-channel transparency (transparent cutout PNG/WebP).
 */
export async function inspectImageTransparency(file: File): Promise<boolean> {
  if (file.type === 'image/jpeg' || file.type === 'image/jpg') return false;
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file for transparency check.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file.'));
    el.src = dataUrl;
  });

  const maxDim = 256;
  const scale = Math.min(1, maxDim / Math.max(1, img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] < 245) {
      return true;
    }
  }
  return false;
}

