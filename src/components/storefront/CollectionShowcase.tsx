import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, ShoppingBag } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { apiFetch } from '../../utils/api';
import { formatMoney } from '../../utils/format';
import { DetailDrawerShell } from '../showcase/DetailDrawerShell';
import { ZoomableFrontImage } from '../showcase/ZoomableFrontImage';
import { ShopifyCheckoutModal, type ExpressCheckoutItem } from '../showcase/ShopifyCheckoutModal';
import { SEED_SHOWCASE_DRESSES } from '../../data/seedCatalog';
import { AutoFitGarmentFace } from './AutoFitGarmentHanger';
import { isBagKeyword, isFootwearKeyword, isKnownTransparentCutoutUrl } from '../ui/DesignSystem';
import type { Product, ProductVariant, ShowcaseConfig, ShowcaseDress } from '../../types/store';
import {
  buildVariantSummary,
  findMatchingVariant,
  formatShowcaseSize,
  isLightSwatch,
  normalizeStringList,
  resolveColorSwatch,
  resolveShowcaseOptions,
} from '../showcase/showcaseOptions';
import { useFullSectionReveal } from '../showcase/useFullSectionReveal';
import {
  fetchShowcasePayload,
  getCachedShowcasePayload,
  invalidateShowcaseCache,
} from '../../utils/showcaseData';

interface CollectionShowcaseProps {
  dresses?: ShowcaseDress[];
  defaultCenterIndex?: number;
  embedded?: boolean;
  previewMode?: boolean;
  eyebrow?: string;
  heading?: string;
  subtitle?: string;
}

type ViewportTier = 'mobile' | 'tablet' | 'desktop';
type BuyAnimPhase = 'idle' | 'playing' | 'packed';

const EMPTY_HANGER_URL = '/src/assets/images/cutout_hanger_empty.webp';

const FALLBACK_FRONT_BY_TOKEN: Record<string, string> = {
  charcoal: '/src/assets/images/cutout_charcoal_front.webp',
  espresso: '/src/assets/images/cutout_espresso_front.webp',
  ivory: '/src/assets/images/cutout_ivory_front.webp',
  champagne: '/src/assets/images/cutout_champagne_front.webp',
  olive: '/src/assets/images/cutout_olive_front.webp',
  sandstone: '/src/assets/images/cutout_champagne_front.webp',
  slate: '/src/assets/images/cutout_slate_front.webp',
};

const DRESS_DROP_SHADOW = [
  'drop-shadow(10px 18px 22px rgba(0, 0, 0, 0.16))',
  'drop-shadow(4px 8px 10px rgba(0, 0, 0, 0.10))',
  'drop-shadow(1px 2px 3px rgba(0, 0, 0, 0.06))',
].join(' ');
const DRESS_DROP_SHADOW_MOBILE = 'drop-shadow(0 6px 10px rgba(0, 0, 0, 0.13))';
const DETAILS_VIEWER_SHADOW = 'drop-shadow(6px 8px 6px rgba(0,0,0,0.16))';
const DEFAULT_GLOW_COLOR = '#c2185b';
const FALLBACK_GLOW_BY_TOKEN: Record<string, string> = {
  charcoal: '#64748b',
  espresso: '#8d5b3c',
  ivory: '#d6c3a5',
  champagne: '#d4a373',
  olive: '#6b8e5a',
  sandstone: '#c2956e',
  slate: '#5b7c99',
};

const BAG_DIMS = {
  mobile: { boxWidth: 148, boxHeight: 102, sideWidth: 20, mouthHeight: 12 },
  tablet: { boxWidth: 178, boxHeight: 122, sideWidth: 24, mouthHeight: 14 },
  desktop: { boxWidth: 196, boxHeight: 134, sideWidth: 28, mouthHeight: 16 },
} as const;

const CARD_WIDTH: Record<ViewportTier, number> = { mobile: 184, tablet: 228, desktop: 272 };
const SIDE_SCALE_X: Record<ViewportTier, number> = { mobile: 0.44, tablet: 0.48, desktop: 0.50 };
const OPEN_SCALE: Record<ViewportTier, number> = { mobile: 1.09, tablet: 1.14, desktop: 1.19 };
const MAX_STEP_X: Record<ViewportTier, number> = { mobile: 40, tablet: 54, desktop: 64 };
const MIN_STEP_X: Record<ViewportTier, number> = { mobile: 24, tablet: 32, desktop: 40 };
const CLEAR_GAP_PX: Record<ViewportTier, number> = { mobile: 10, tablet: 14, desktop: 18 };

const ROD_Y = 26;
const HOOK_TOP_RATIO = 14 / 800;
const TURN_DURATION_MS = 460;

function getViewportTier(width: number): ViewportTier {
  if (width < 768) return 'mobile';
  if (width < 1024) return 'tablet';
  return 'desktop';
}

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function resolveAssetUrl(src: string | undefined, fallbackSrc?: string): string {
  const s = String(src || '').trim();
  if (!s) return fallbackSrc || FALLBACK_FRONT_BY_TOKEN.charcoal;
  if (s.startsWith('svg:garment:')) {
    const key = s.replace('svg:garment:', '').split('-')[0] || 'charcoal';
    return FALLBACK_FRONT_BY_TOKEN[key] || FALLBACK_FRONT_BY_TOKEN.charcoal;
  }
  return s.replace(/(\/src\/assets\/images\/(?:cutout_[a-z_]+|shoe_[a-z_]+_cutout))\.png(\?.*)?$/i, '$1.webp$2');
}

function hashDressKey(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) {
    h = (h * 31 + key.charCodeAt(i)) | 0;
  }
  return Math.max(1, Math.abs(h) % 900000);
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

function boostColorForGlow(r: number, g: number, b: number): string {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  let l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  // Gently boost saturation and clamp lightness for an elegant, non-neon studio glow
  s = s < 0.08 ? 0.18 : Math.min(0.76, Math.max(0.36, s * 1.25 + 0.08));
  l = Math.min(0.56, Math.max(0.4, l));

  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return rgbToHex(hue2rgb(p, q, h + 1 / 3) * 255, hue2rgb(p, q, h) * 255, hue2rgb(p, q, h - 1 / 3) * 255);
}

function getFallbackDressColor(dress: ShowcaseDress): string {
  const explicit = (dress as any)?.color;
  if (typeof explicit === 'string' && /^#[0-9a-f]{3,8}$/i.test(explicit.trim())) {
    return explicit.trim();
  }
  const haystack = `${dress.name || ''} ${dress.frontImage || ''} ${dress.sideImage || ''}`.toLowerCase();
  for (const [token, hex] of Object.entries(FALLBACK_GLOW_BY_TOKEN)) {
    if (haystack.includes(token)) return hex;
  }
  return DEFAULT_GLOW_COLOR;
}

function extractDominantColor(imageUrl: string, fallback: string): Promise<string> {
  if (typeof window === 'undefined' || !imageUrl) return Promise.resolve(fallback);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      try {
        const size = 32;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(fallback);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 40) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          // Ignore near-white and near-black pixels
          if (r > 235 && g > 235 && b > 235) continue;
          if (r < 22 && g < 22 && b < 22) continue;
          rSum += r;
          gSum += g;
          bSum += b;
          count += 1;
        }
        if (count < 4) {
          resolve(fallback);
          return;
        }
        resolve(boostColorForGlow(rSum / count, gSum / count, bSum / count));
      } catch {
        // Cross-origin canvas taint fallback
        resolve(fallback);
      }
    };
    img.onerror = () => resolve(fallback);
    img.src = imageUrl;
  });
}

interface TurnState {
  p: number;
  startP: number;
  targetP: number;
  startTime: number;
  duration: number;
}

interface BuySnapshot {
  runId: number;
  slotKey: string;
  dress: ShowcaseDress;
  size: string;
  color: string;
  extraSelections: Record<string, string>;
  variantLabel: string;
  waUrl: string;
  tier: ViewportTier;
  startRect: { left: number; top: number; width: number; height: number };
  reducedMotion: boolean;
}

const DEFAULT_DRESS_EYEBROW = 'Outfits By KD · Atelier Lineup';
const DEFAULT_DRESS_HEADING = 'Collection Showcase';
const DEFAULT_DRESS_SUBTITLE = 'Hover any piece to open · Drag to shake · Click for details';

export function CollectionShowcase({
  dresses: dressesProp,
  defaultCenterIndex,
  embedded = false,
  previewMode = false,
  eyebrow,
  heading,
  subtitle,
}: CollectionShowcaseProps) {
  const { settings, currency, addToCart, showToast, guestSessionId } = useStore();
  const initialShared = dressesProp === undefined ? getCachedShowcasePayload() : null;

  const [liveDresses, setLiveDresses] = useState<ShowcaseDress[]>(
    () => dressesProp ?? initialShared?.dresses ?? []
  );
  const [liveConfig, setLiveConfig] = useState<Partial<ShowcaseConfig>>(
    () => initialShared?.config ?? {}
  );
  const [loading, setLoading] = useState<boolean>(
    () => dressesProp === undefined && initialShared === null
  );
  const [loadError, setLoadError] = useState(false);

  const dresses = useMemo<ShowcaseDress[]>(() => {
    const rawList = dressesProp !== undefined ? dressesProp : liveDresses;
    return rawList.map((d) => {
      const front = resolveAssetUrl(d.frontImage);
      const back = resolveAssetUrl(d.backImage, front);
      const rawSide = d.sideImage ? resolveAssetUrl(d.sideImage, front) : '';
      const side = rawSide && rawSide !== front ? rawSide : back && back !== front ? back : rawSide || front;
      const salePrice =
        d.salePrice !== undefined && d.salePrice !== null && Number(d.salePrice) < Number(d.price)
          ? Number(d.salePrice)
          : null;
      return {
        ...d,
        frontImage: front,
        backImage: back,
        sideImage: side,
        salePrice,
        sizes: normalizeStringList(d.sizes),
        colors: normalizeStringList(d.colors),
        options: Array.isArray(d.options) ? d.options : [],
        variants: Array.isArray(d.variants) ? d.variants : [],
      };
    });
  }, [dressesProp, liveDresses]);

  const total = dresses.length;
  const computedInitialIdx = useMemo(() => {
    if (defaultCenterIndex !== undefined && total > 0) {
      return Math.max(0, Math.min(defaultCenterIndex, total - 1));
    }
    const flagged = dresses.findIndex((d) => d.isDefaultCenter || (d as any).isCenter);
    if (flagged >= 0) return flagged;
    return Math.min(Math.floor(total / 2), Math.max(0, total - 1));
  }, [defaultCenterIndex, dresses, total]);

  const [selectedIndex, setSelectedIndex] = useState<number>(computedInitialIdx);
  const [touchActiveKey, setTouchActiveKey] = useState<string | null>(null);
  const [hasInteracted, setHasInteracted] = useState(false);

  const preloadedUrlsRef = useRef<Set<string>>(new Set());

  // Color-reactive room glow state (two stacked layers cross-fading smoothly)
  const colorCacheRef = useRef<Map<string, string>>(new Map());
  const [hoveredDressIdx, setHoveredDressIdx] = useState<number | null>(null);
  const [glowLayers, setGlowLayers] = useState<{
    colors: [string, string];
    activeSlot: 0 | 1;
    visible: boolean;
  }>({ colors: [DEFAULT_GLOW_COLOR, DEFAULT_GLOW_COLOR], activeSlot: 0, visible: false });

  // Details & Buy-to-bag state
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [selectedSize, setSelectedSize] = useState('');
  const [selectedColor, setSelectedColor] = useState('');
  const [extraSelections, setExtraSelections] = useState<Record<string, string>>({});
  const [sizePrompt, setSizePrompt] = useState(false);
  const [colorPrompt, setColorPrompt] = useState(false);
  const [extraPrompts, setExtraPrompts] = useState<Record<string, boolean>>({});
  const [buyAnimPhase, setBuyAnimPhase] = useState<BuyAnimPhase>('idle');
  const [buyingDressId, setBuyingDressId] = useState<string | null>(null);
  const [buyingSlotKey, setBuyingSlotKey] = useState<string | null>(null);
  const [removedFromHanger, setRemovedFromHanger] = useState(false);
  const [buySnapshot, setBuySnapshot] = useState<BuySnapshot | null>(null);
  const [checkoutItem, setCheckoutItem] = useState<ExpressCheckoutItem | null>(null);

  const [stageWidth, setStageWidth] = useState<number>(() =>
    typeof window === 'undefined' ? 1280 : window.innerWidth
  );
  const [viewportTier, setViewportTier] = useState<ViewportTier>(() =>
    typeof window === 'undefined' ? 'desktop' : getViewportTier(window.innerWidth)
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const [supportsHover, setSupportsHover] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : window.matchMedia('(hover: hover) and (pointer: fine)').matches
  );

  useEffect(() => {
    const updateTier = () => setViewportTier(getViewportTier(window.innerWidth));
    const mqReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mqHover = window.matchMedia('(hover: hover) and (pointer: fine)');
    const onReduced = () => setPrefersReducedMotion(mqReduced.matches);
    const onHover = () => setSupportsHover(mqHover.matches);

    window.addEventListener('resize', updateTier, { passive: true });
    mqReduced.addEventListener?.('change', onReduced);
    mqHover.addEventListener?.('change', onHover);
    return () => {
      window.removeEventListener('resize', updateTier);
      mqReduced.removeEventListener?.('change', onReduced);
      mqHover.removeEventListener?.('change', onHover);
    };
  }, []);

  // Load live dresses and headings from shared showcase cache/prefetch when uncontrolled
  useEffect(() => {
    if (dressesProp !== undefined) {
      setLoading(false);
      setLoadError(false);
      return;
    }
    let cancelled = false;
    const loadShowcase = async (forceFresh: boolean) => {
      try {
        const data = await fetchShowcasePayload({ forceFresh, usePrefetch: !forceFresh });
        if (cancelled) return;
        if (data) {
          const list = Array.isArray(data.dresses) ? data.dresses.slice(0, 50) : [];
          setLiveConfig(data.config || {});
          setLiveDresses(list);
          setSelectedIndex(
            list.length > 0 ? Math.max(0, Math.min(data.defaultCenterIndex || 0, list.length - 1)) : 0
          );
          setLoadError(false);
        } else if (!getCachedShowcasePayload()) {
          setLiveDresses((prev) => (prev.length > 0 ? prev : SEED_SHOWCASE_DRESSES.slice(0, 7)));
          setLoadError(false);
        }
      } catch {
        if (!cancelled && !getCachedShowcasePayload()) {
          setLiveDresses((prev) => (prev.length > 0 ? prev : SEED_SHOWCASE_DRESSES.slice(0, 7)));
          setLoadError(false);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadShowcase(false);
    const onUpdated = () => {
      invalidateShowcaseCache();
      loadShowcase(true);
    };
    window.addEventListener('obkd:showcase-updated', onUpdated);
    window.addEventListener('obkd:catalog-updated', onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener('obkd:showcase-updated', onUpdated);
      window.removeEventListener('obkd:catalog-updated', onUpdated);
    };
  }, [dressesProp]);

  // Preload all garment side, front, and empty-hanger WebP images immediately in parallel
  useEffect(() => {
    if (typeof window === 'undefined' || dresses.length === 0) return;
    const urls = new Set<string>([EMPTY_HANGER_URL]);
    dresses.forEach((d) => {
      if (d.sideImage) urls.add(d.sideImage);
      if (d.frontImage) urls.add(d.frontImage);
    });
    const imgs: HTMLImageElement[] = [];
    urls.forEach((src) => {
      if (preloadedUrlsRef.current.has(src)) return;
      preloadedUrlsRef.current.add(src);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.src = src;
      imgs.push(img);
    });
    return () => {
      imgs.length = 0;
    };
  }, [dresses]);

  // Extract & cache dominant color per garment for color-reactive room glow
  const resolveDressGlowColor = useCallback(async (dress: ShowcaseDress | undefined): Promise<string> => {
    if (!dress) return DEFAULT_GLOW_COLOR;
    const cached = colorCacheRef.current.get(dress.id);
    if (cached) return cached;
    const fallback = getFallbackDressColor(dress);
    const detected = await extractDominantColor(dress.frontImage || dress.sideImage || '', fallback);
    colorCacheRef.current.set(dress.id, detected);
    return detected;
  }, []);

  useEffect(() => {
    if (dresses.length === 0) return;
    if ((navigator as any)?.connection?.saveData) return;
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      dresses.forEach((d) => {
        if (colorCacheRef.current.has(d.id)) return;
        const fallback = getFallbackDressColor(d);
        extractDominantColor(d.sideImage || d.frontImage || '', fallback).then((hex) => {
          if (!cancelled) {
            colorCacheRef.current.set(d.id, hex);
          }
        });
      });
    };
    const w = window as any;
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(run, { timeout: 2500 });
      return () => {
        cancelled = true;
        w.cancelIdleCallback?.(id);
      };
    }
    const timer = window.setTimeout(run, 900);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [dresses]);

  // Drive room glow: desktop reacts to hovered garment; mobile/touch reacts to center/tapped garment
  const activeGlowIdx = supportsHover ? hoveredDressIdx : selectedIndex;
  useEffect(() => {
    if (activeGlowIdx === null || !dresses[activeGlowIdx]) {
      setGlowLayers((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    let cancelled = false;
    const targetDress = dresses[activeGlowIdx];
    const applyColor = (nextHex: string) => {
      if (cancelled) return;
      setGlowLayers((prev) => {
        const currentHex = prev.colors[prev.activeSlot];
        if (prev.visible && currentHex.toLowerCase() === nextHex.toLowerCase()) return prev;
        if (!prev.visible) {
          const nextColors: [string, string] = [prev.colors[0], prev.colors[1]];
          nextColors[prev.activeSlot] = nextHex;
          return { colors: nextColors, activeSlot: prev.activeSlot, visible: true };
        }
        const nextSlot: 0 | 1 = prev.activeSlot === 0 ? 1 : 0;
        const nextColors: [string, string] = [prev.colors[0], prev.colors[1]];
        nextColors[nextSlot] = nextHex;
        return { colors: nextColors, activeSlot: nextSlot, visible: true };
      });
    };

    const cached = colorCacheRef.current.get(targetDress.id);
    if (cached) {
      applyColor(cached);
    } else {
      resolveDressGlowColor(targetDress).then(applyColor);
    }
    return () => {
      cancelled = true;
    };
  }, [activeGlowIdx, dresses, resolveDressGlowColor]);

  // Lazy product catalog cache populated on demand when details drawer opens or Buy Now is clicked
  const catalogCacheRef = useRef<Product[] | null>(null);
  useEffect(() => {
    if (previewMode || !detailsOpen || catalogCacheRef.current) return;
    let cancelled = false;
    fetch('/api/collections/all?limit=48')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && Array.isArray(data.products)) {
          catalogCacheRef.current = data.products;
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [previewMode, detailsOpen]);

  const cardWidth = CARD_WIDTH[viewportTier];
  const cardHeight = Math.round((cardWidth * 4) / 3);
  const hookOffsetY = Math.round(cardHeight * HOOK_TOP_RATIO);
  const stageHeight = Math.round(cardHeight * OPEN_SCALE[viewportTier]) + 72;

  // Dynamic tight boutique rack geometry (fixed, zero sliding, guaranteed no clipping or overlap)
  const rackLayout = useMemo(() => {
    const W = Math.max(320, stageWidth);
    const sideScaleX = SIDE_SCALE_X[viewportTier];
    const openScale = OPEN_SCALE[viewportTier];
    const clearGap = CLEAR_GAP_PX[viewportTier];
    const halfFront = cardWidth * (470 / 600) * 0.5 * openScale;
    const halfSide = cardWidth * (350 / 600) * 0.5 * sideScaleX;
    const sidePad = 14;
    const availForSteps = Math.max(0, W - sidePad * 2 - halfFront * 2 - clearGap * 2 - halfSide * 2);
    const adaptiveMinStep =
      total > 1
        ? Math.min(MIN_STEP_X[viewportTier], Math.max(10, (W - sidePad * 2 - halfSide * 2) / (total - 1)))
        : MIN_STEP_X[viewportTier];
    const stepX =
      total > 1
        ? Math.max(adaptiveMinStep, Math.min(MAX_STEP_X[viewportTier], availForSteps / (total - 1)))
        : MAX_STEP_X[viewportTier];
    const partPx = total > 1 ? Math.max(0, Math.ceil(halfFront + clearGap - (stepX - halfSide))) : 0;
    const baseSpan = (Math.max(1, total) - 1) * stepX;
    const rowStartX = W / 2 - baseSpan / 2;
    return { stepX, partPx, halfFront, halfSide, clearGap, sideScaleX, openScale, baseSpan, rowStartX };
  }, [stageWidth, total, viewportTier, cardWidth]);

  const { stepX } = rackLayout;

  // Render each garment EXACTLY ONCE on the fixed steel rod
  const wheelSlots = useMemo(() => {
    if (total === 0) return [];
    return dresses.map((dress, dressIdx) => ({
      slotKey: `${dress.id}__s${dressIdx}`,
      dress,
      dressIdx,
      slotIdx: dressIdx,
    }));
  }, [dresses, total]);

  // Refs for direct 180-FPS DOM transforms (no React state per pointer move / frame)
  const showcaseRootRef = useRef<HTMLElement | null>(null);
  const hangerStaggerMs = total <= 7 ? 185 : Math.max(95, Math.round(1350 / Math.max(1, total)));
  const hangerSettleMs = Math.max(1100, (Math.max(1, total) - 1) * hangerStaggerMs + 1020);
  const {
    hasEntered: rackHasEntered,
    settled: rackEntranceSettled,
    enterCycle: rackEnterCycle,
    forceSettle: forceRackSettle,
  } = useFullSectionReveal(showcaseRootRef, {
    immediate: previewMode,
    disabled: prefersReducedMotion,
    settleMs: hangerSettleMs,
    readyKey: `${loading}-${total}`,
    replay: true,
  });
  const inViewRef = useRef(true);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const slotRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const outerRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const innerRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const sideFaceRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const frontFaceRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const bagAnchorRef = useRef<HTMLDivElement | null>(null);

  const turnStatesRef = useRef<Record<string, TurnState>>({});
  const swingStatesRef = useRef<Record<string, { angle: number; vel: number }>>({});
  const hangerRecoilRef = useRef<{ slotKey: string; startTime: number } | null>(null);
  const activeHoveredSlotRef = useRef<string | null>(null);
  const touchActiveKeyRef = useRef<string | null>(null);
  touchActiveKeyRef.current = touchActiveKey;
  const centerIdxRef = useRef<number>(computedInitialIdx);
  const detailsOpenRef = useRef<boolean>(false);
  detailsOpenRef.current = detailsOpen;
  const didDragRef = useRef(false);

  const physRef = useRef<{
    x: number;
    targetX: number;
    vel: number;
    mode: 'idle' | 'drag' | 'inertia' | 'target';
    rafId: number | null;
    lastTime: number;
    initialized: boolean;
    samples: Array<{ t: number; x: number }>;
  }>({
    x: 0,
    targetX: 0,
    vel: 0,
    mode: 'idle',
    rafId: null,
    lastTime: 0,
    initialized: false,
    samples: [],
  });

  const rodRef = useRef<HTMLDivElement | null>(null);
  const stackShadowRef = useRef<HTMLDivElement | null>(null);
  const styleCacheRef = useRef<{
    rodLeft: string;
    rodWidth: string;
    shLeft: string;
    shWidth: string;
    zIndex: Record<string, string>;
    sideVis: Record<string, string>;
    frontVis: Record<string, string>;
    opacity: Record<string, string>;
    filter: Record<string, string>;
  }>({
    rodLeft: '',
    rodWidth: '',
    shLeft: '',
    shWidth: '',
    zIndex: {},
    sideVis: {},
    frontVis: {},
    opacity: {},
    filter: {},
  });
  const renderedCentersRef = useRef<{
    centers: number[];
    minEdge: number;
    maxEdge: number;
  }>({ centers: [], minEdge: 0, maxEdge: 0 });
  const dragRef = useRef<{
    active: boolean;
    dragging: boolean;
    pointerId: number | null;
    pointerType: string;
    startClientX: number;
    startClientY: number;
    lastClientX: number;
    lastTime: number;
    totalMoveX: number;
    activeKey: string | null;
    activeIdx: number;
    captured: boolean;
  }>({
    active: false,
    dragging: false,
    pointerId: null,
    pointerType: 'touch',
    startClientX: 0,
    startClientY: 0,
    lastClientX: 0,
    lastTime: 0,
    totalMoveX: 0,
    activeKey: null,
    activeIdx: -1,
    captured: false,
  });

  // Track last hovered mouse position for gentle speed-responsive sway on desktop hover
  const hoverMotionRef = useRef<{ slotKey: string | null; lastX: number; lastTime: number }>({
    slotKey: null,
    lastX: 0,
    lastTime: 0,
  });

  const renderStateRef = useRef({
    wheelSlots,
    total,
    stageWidth,
    cardWidth,
    rackLayout,
    hookOffsetY,
    viewportTier,
    prefersReducedMotion,
    supportsHover,
    touchActiveKey,
    buyAnimPhase,
    buyingDressId,
    buyingSlotKey,
  });
  renderStateRef.current = {
    wheelSlots,
    total,
    stageWidth,
    cardWidth,
    rackLayout,
    hookOffsetY,
    viewportTier,
    prefersReducedMotion,
    supportsHover,
    touchActiveKey,
    buyAnimPhase,
    buyingDressId,
    buyingSlotKey,
  };

  const renderFrame = useCallback((now: number, dt = 0): boolean => {
    const {
      wheelSlots: slots,
      stageWidth: W,
      cardWidth: cw,
      rackLayout: layout,
      hookOffsetY: hOffY,
      viewportTier: tier,
      prefersReducedMotion: reduced,
      buyAnimPhase: phase,
      buyingDressId: buyId,
      buyingSlotKey: buySlotKey,
    } = renderStateRef.current;

    const count = slots.length;
    if (count === 0 || W <= 0) return false;

    let anyTurning = false;
    for (let i = 0; i < count; i++) {
      const key = slots[i].slotKey;
      if (!turnStatesRef.current[key]) {
        turnStatesRef.current[key] = { p: 0, startP: 0, targetP: 0, startTime: 0, duration: TURN_DURATION_MS };
      }
      const st = turnStatesRef.current[key];
      if (st.p !== st.targetP) {
        if (reduced || st.duration <= 1) {
          st.p = st.targetP;
        } else {
          const t = Math.min(1, Math.max(0, (now - st.startTime) / st.duration));
          const e = easeInOutCubic(t);
          st.p = st.startP + (st.targetP - st.startP) * e;
          if (t >= 1) {
            st.p = st.targetP;
          } else {
            anyTurning = true;
          }
        }
      }
    }

    // Track the active open garment (hover or touch), OR smoothly track the highest-p closing garment
    // so neighbors glide cleanly back together instead of snapping when hand/finger is lifted
    let activeTurnKey = activeHoveredSlotRef.current || touchActiveKeyRef.current;
    let activeTurnSlotIdx = activeTurnKey ? slots.findIndex((s) => s.slotKey === activeTurnKey) : -1;
    if (activeTurnSlotIdx < 0) {
      let bestP = 0.001;
      for (let i = 0; i < count; i++) {
        const candidateP = turnStatesRef.current[slots[i].slotKey]?.p ?? 0;
        if (candidateP > bestP) {
          bestP = candidateP;
          activeTurnSlotIdx = i;
          activeTurnKey = slots[i].slotKey;
        }
      }
    }
    const activeTurnBoost =
      activeTurnKey && activeTurnSlotIdx >= 0
        ? easeInOutCubic(turnStatesRef.current[activeTurnKey]?.p ?? 0)
        : 0;

    const { stepX: sx, partPx, halfSide, halfFront, sideScaleX, openScale, rowStartX } = layout;
    const sidePad = tier === 'mobile' ? 14 : 20;
    const hasLeftNeighbor = activeTurnSlotIdx > 0;
    const hasRightNeighbor = activeTurnSlotIdx >= 0 && activeTurnSlotIdx < count - 1;

    // Exact edge-safe parting & centering: never subtract phantom left/right neighbors when
    // opening the first (leftmost) or last (rightmost) garment, and cap parting width so
    // BOTH left and right sides ALWAYS stay inside [sidePad, W - sidePad].
    let partLeftPx = hasLeftNeighbor ? partPx * activeTurnBoost : 0;
    let partRightPx = hasRightNeighbor ? partPx * activeTurnBoost : 0;
    let rowShiftX = 0;

    if (activeTurnSlotIdx >= 0 && activeTurnBoost > 0.001) {
      const openLeft = rowStartX + activeTurnSlotIdx * sx - halfFront;
      const openRight = rowStartX + activeTurnSlotIdx * sx + halfFront;
      const rawLeft = hasLeftNeighbor ? Math.min(openLeft, rowStartX - partLeftPx - halfSide) : openLeft;
      const rawRight = hasRightNeighbor
        ? Math.max(openRight, rowStartX + (count - 1) * sx + partRightPx + halfSide)
        : openRight;

      const maxSpan = Math.max(120, W - sidePad * 2);
      const rawSpan = rawRight - rawLeft;
      if (rawSpan > maxSpan) {
        const baseNoPartLeft = hasLeftNeighbor ? Math.min(openLeft, rowStartX - halfSide) : openLeft;
        const baseNoPartRight = hasRightNeighbor
          ? Math.max(openRight, rowStartX + (count - 1) * sx + halfSide)
          : openRight;
        const baseSpanWidth = baseNoPartRight - baseNoPartLeft;
        const extraBudget = Math.max(0, maxSpan - baseSpanWidth);
        const desiredExtra = partLeftPx + partRightPx;
        if (desiredExtra > 0) {
          const scale = Math.min(1, extraBudget / desiredExtra);
          partLeftPx *= scale;
          partRightPx *= scale;
        }
      }

      const adjLeft = hasLeftNeighbor ? Math.min(openLeft, rowStartX - partLeftPx - halfSide) : openLeft;
      const adjRight = hasRightNeighbor
        ? Math.max(openRight, rowStartX + (count - 1) * sx + partRightPx + halfSide)
        : openRight;

      if (adjRight - adjLeft > maxSpan) {
        rowShiftX = (W - (adjLeft + adjRight)) / 2;
      } else if (adjLeft < sidePad) {
        rowShiftX = sidePad - adjLeft;
      } else if (adjRight > W - sidePad) {
        rowShiftX = W - sidePad - adjRight;
      }
    } else {
      const restLeft = rowStartX - halfSide;
      const restRight = rowStartX + (count - 1) * sx + halfSide;
      if (restLeft < sidePad || restRight > W - sidePad) {
        rowShiftX = (W - (restLeft + restRight)) / 2;
      }
    }

    const tSec = now * 0.001;
    let minGarmentEdgeX = W;
    let maxGarmentEdgeX = 0;

    const nextCenters: number[] = new Array(count);
    for (let i = 0; i < count; i++) {
      const slot = slots[i];
      const key = slot.slotKey;
      const st = turnStatesRef.current[key];
      const p = st?.p ?? 0;
      const e = easeInOutCubic(p);

      // Part left/right neighbors away cleanly with ZERO overlap and guaranteed viewport fit
      let nudgeX = 0;
      if (activeTurnSlotIdx >= 0 && i !== activeTurnSlotIdx && activeTurnBoost > 0.001) {
        nudgeX = i < activeTurnSlotIdx ? -partLeftPx : partRightPx;
      }

      const centerX = rowStartX + i * sx + nudgeX + rowShiftX;
      nextCenters[i] = centerX;
      const visHalf = halfSide + (halfFront - halfSide) * e;
      if (centerX - visHalf < minGarmentEdgeX) minGarmentEdgeX = centerX - visHalf;
      if (centerX + visHalf > maxGarmentEdgeX) maxGarmentEdgeX = centerX + visHalf;

      // Axis-only pendulum shake physics (grabbed/dragged speed drives intensity directly, recovers smoothly)
      if (!swingStatesRef.current[key]) {
        swingStatesRef.current[key] = { angle: 0, vel: 0 };
      }
      const sw = swingStatesRef.current[key];
      if (reduced) {
        sw.angle = 0;
        sw.vel = 0;
      } else if (dt > 0) {
        const k = 155 * (0.94 + (i % 3) * 0.05);
        const c = 10.5;
        const accel = -sw.angle * k - sw.vel * c;
        sw.vel += accel * dt;
        sw.angle += sw.vel * dt;
        sw.angle = Math.max(-34, Math.min(34, sw.angle));
        if (Math.abs(sw.angle) < 0.02 && Math.abs(sw.vel) < 0.08) {
          sw.angle = 0;
          sw.vel = 0;
        } else {
          anyTurning = true;
        }
      }

      // Realistic sharp empty-hanger recoil when the garment lifts off on Buy Now
      const recoil = hangerRecoilRef.current;
      const isRecoiling = !reduced && recoil !== null && recoil.slotKey === key;
      let recoilSwingDeg = 0;
      let recoilHopY = 0;
      let recoilYawDeg = 0;
      if (isRecoiling && recoil) {
        const recoilT = Math.max(0, (now - recoil.startTime) * 0.001);
        if (recoilT < 2.35) {
          recoilSwingDeg = -28 * Math.exp(-2.15 * recoilT) * Math.sin(18.5 * recoilT);
          recoilHopY = -7.5 * Math.exp(-7.2 * recoilT) * Math.cos(25 * recoilT);
          recoilYawDeg = 18 * Math.exp(-2.3 * recoilT) * Math.sin(13.5 * recoilT);
          anyTurning = true;
        } else {
          hangerRecoilRef.current = null;
        }
      }

      // Very gentle slow organic sway while idle (disabled on mobile to save low-end CPU/battery)
      const swayPhase = i * 1.23;
      const idleSwingDeg =
        reduced || isRecoiling || tier === 'mobile'
          ? 0
          : (Math.sin(tSec * 0.72 + swayPhase) * 0.65 + Math.sin(tSec * 0.31 + swayPhase * 1.5) * 0.25) *
            (1 - 0.6 * e);
      const bendYawDeg = reduced ? 0 : sw.angle * 0.32 * (1 - 0.4 * e);

      const scaleFactor = 1 + (openScale - 1) * e;
      const tiltDeg = idleSwingDeg + sw.angle + recoilSwingDeg;

      const slotEl = slotRefs.current[key];
      if (slotEl) {
        const tx = centerX - cw / 2;
        const ty = ROD_Y - hOffY + recoilHopY;
        slotEl.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${scaleFactor.toFixed(4)}) rotate(${tiltDeg.toFixed(2)}deg)`;

        const isBuyingSlot = phase !== 'idle' && (buySlotKey ? key === buySlotKey : slot.dress.id === buyId);
        const isTop = isBuyingSlot || key === activeTurnKey || p > 0.05;
        // Closed stack layers naturally left-to-right just like the reference image
        const nextZ = isBuyingSlot ? '55' : isTop ? '40' : String(10 + i);
        if (styleCacheRef.current.zIndex[key] !== nextZ) {
          styleCacheRef.current.zIndex[key] = nextZ;
          slotEl.style.zIndex = nextZ;
        }

        // Keep the main/active garment razor-sharp while softly stepping back other garments
        const isMainActive = isBuyingSlot || (activeTurnSlotIdx >= 0 && i === activeTurnSlotIdx);
        const hasOpenFocus = activeTurnSlotIdx >= 0 && activeTurnBoost > 0.001;
        const nextOpacity =
          !hasOpenFocus || isMainActive ? '1' : (1 - 0.42 * activeTurnBoost).toFixed(3);
        const nextFilter =
          !hasOpenFocus || isMainActive || tier === 'mobile'
            ? 'none'
            : `blur(${(activeTurnBoost * 1.2).toFixed(2)}px) saturate(${(1 - 0.22 * activeTurnBoost).toFixed(2)}) brightness(${(1 - 0.04 * activeTurnBoost).toFixed(2)})`;
        if (styleCacheRef.current.opacity[key] !== nextOpacity) {
          styleCacheRef.current.opacity[key] = nextOpacity;
          slotEl.style.opacity = nextOpacity;
        }
        if (styleCacheRef.current.filter[key] !== nextFilter) {
          styleCacheRef.current.filter[key] = nextFilter;
          slotEl.style.filter = nextFilter;
        }
      }

      const innerEl = innerRefs.current[key];
      const sideFaceEl = sideFaceRefs.current[key];
      const frontFaceEl = frontFaceRefs.current[key];
      if (isRecoiling && innerEl) {
        innerEl.style.transform = `rotateY(${recoilYawDeg.toFixed(2)}deg)`;
      } else if (innerEl && sideFaceEl && frontFaceEl) {
        const cache = styleCacheRef.current;
        if (reduced) {
          innerEl.style.transform = 'rotateY(0deg)';
          const sVis = p < 0.5 ? 'visible' : 'hidden';
          const fVis = p < 0.5 ? 'hidden' : 'visible';
          if (cache.sideVis[key] !== sVis) {
            cache.sideVis[key] = sVis;
            sideFaceEl.style.visibility = sVis;
          }
          sideFaceEl.style.transform = `scaleX(${sideScaleX.toFixed(3)})`;
          if (cache.frontVis[key] !== fVis) {
            cache.frontVis[key] = fVis;
            frontFaceEl.style.visibility = fVis;
          }
          frontFaceEl.style.transform = 'scaleX(1)';
        } else if (p < 0.5) {
          const halfT = p / 0.5;
          const deg = halfT * 90 + bendYawDeg;
          const sxFace = sideScaleX + (0.86 - sideScaleX) * halfT;
          innerEl.style.transform = `rotateY(${deg.toFixed(2)}deg)`;
          if (cache.sideVis[key] !== 'visible') {
            cache.sideVis[key] = 'visible';
            sideFaceEl.style.visibility = 'visible';
          }
          sideFaceEl.style.transform = `scaleX(${sxFace.toFixed(3)})`;
          if (cache.frontVis[key] !== 'hidden') {
            cache.frontVis[key] = 'hidden';
            frontFaceEl.style.visibility = 'hidden';
          }
        } else {
          const halfT = (p - 0.5) / 0.5;
          const deg = -(1 - halfT) * 90 + bendYawDeg;
          const sxFace = 0.88 + 0.12 * halfT;
          innerEl.style.transform = `rotateY(${deg.toFixed(2)}deg)`;
          if (cache.sideVis[key] !== 'hidden') {
            cache.sideVis[key] = 'hidden';
            sideFaceEl.style.visibility = 'hidden';
          }
          if (cache.frontVis[key] !== 'visible') {
            cache.frontVis[key] = 'visible';
            frontFaceEl.style.visibility = 'visible';
          }
          frontFaceEl.style.transform = `scaleX(${sxFace.toFixed(3)})`;
        }
      }
    }

    // Update fixed steel rod width only when geometry changes (avoids 60fps forced reflow on mobile)
    const cache = styleCacheRef.current;
    if (rodRef.current && count > 0) {
      const rodLeft = Math.max(12, minGarmentEdgeX - 36);
      const rodRight = Math.min(W - 12, maxGarmentEdgeX + 36);
      const nextRodLeft = `${Math.round(rodLeft)}px`;
      const nextRodWidth = `${Math.round(Math.max(120, rodRight - rodLeft))}px`;
      if (cache.rodLeft !== nextRodLeft) {
        cache.rodLeft = nextRodLeft;
        rodRef.current.style.left = nextRodLeft;
      }
      if (cache.rodWidth !== nextRodWidth) {
        cache.rodWidth = nextRodWidth;
        rodRef.current.style.width = nextRodWidth;
      }
    }

    // Update soft studio shadow only when geometry changes
    if (stackShadowRef.current && count > 0) {
      const shLeft = Math.max(0, minGarmentEdgeX - 30);
      const shWidth = Math.max(80, maxGarmentEdgeX - minGarmentEdgeX + 46);
      const nextShLeft = `${Math.round(shLeft)}px`;
      const nextShWidth = `${Math.round(shWidth)}px`;
      if (cache.shLeft !== nextShLeft) {
        cache.shLeft = nextShLeft;
        stackShadowRef.current.style.left = nextShLeft;
      }
      if (cache.shWidth !== nextShWidth) {
        cache.shWidth = nextShWidth;
        stackShadowRef.current.style.width = nextShWidth;
      }
    }

    renderedCentersRef.current = {
      centers: nextCenters,
      minEdge: minGarmentEdgeX,
      maxEdge: maxGarmentEdgeX,
    };

    return anyTurning;
  }, []);

  const wakeRaf = useCallback(() => {
    const sp = physRef.current;
    if (sp.rafId !== null) return;
    sp.lastTime = performance.now();

    const tick = (now: number) => {
      const p = physRef.current;
      const { prefersReducedMotion: reduced, viewportTier: activeTier } = renderStateRef.current;
      const dt = Math.min(0.05, Math.max(0.001, (now - p.lastTime) / 1000));
      p.lastTime = now;

      const keepTurning = renderFrame(now, dt);
      const keepSwaying = activeTier !== 'mobile' && !reduced && inViewRef.current && !document.hidden;
      if (keepTurning || keepSwaying) {
        p.rafId = window.requestAnimationFrame(tick);
      } else {
        p.rafId = null;
      }
    };

    sp.rafId = window.requestAnimationFrame(tick);
  }, [renderFrame]);

  useEffect(() => {
    const el = showcaseRootRef.current;
    const onVisibility = () => {
      if (!document.hidden && inViewRef.current && !prefersReducedMotion) {
        wakeRaf();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    let io: IntersectionObserver | null = null;
    if (el && typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(
        (entries) => {
          const visible = entries.some((e) => e.isIntersecting);
          inViewRef.current = visible;
          if (visible && !document.hidden && !prefersReducedMotion) {
            wakeRaf();
          }
        },
        { rootMargin: '120px 0px' }
      );
      io.observe(el);
    }

    if (!prefersReducedMotion && !document.hidden) {
      wakeRaf();
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      io?.disconnect();
      if (physRef.current.rafId !== null) {
        window.cancelAnimationFrame(physRef.current.rafId);
        physRef.current.rafId = null;
      }
    };
  }, [prefersReducedMotion, wakeRaf]);

  const setItemTurnTarget = useCallback(
    (slotKey: string, nextTargetP: number) => {
      if (!turnStatesRef.current[slotKey]) {
        turnStatesRef.current[slotKey] = { p: 0, startP: 0, targetP: 0, startTime: 0, duration: TURN_DURATION_MS };
      }
      const st = turnStatesRef.current[slotKey];
      if (st.targetP === nextTargetP) return;
      const dist = Math.abs(nextTargetP - st.p);
      st.startP = st.p;
      st.targetP = nextTargetP;
      st.startTime = performance.now();
      st.duration = prefersReducedMotion ? 1 : Math.max(120, Math.round(dist * TURN_DURATION_MS));
      wakeRaf();
    },
    [prefersReducedMotion, wakeRaf]
  );

  // Smoothly recover all garments back to their slim tightly-packed resting state
  const closeAllGarments = useCallback(() => {
    hoverMotionRef.current.slotKey = null;
    if (activeHoveredSlotRef.current) {
      activeHoveredSlotRef.current = null;
      setHoveredDressIdx(null);
    }
    if (touchActiveKeyRef.current) {
      touchActiveKeyRef.current = null;
      setTouchActiveKey(null);
    }
    for (let i = 0; i < wheelSlots.length; i++) {
      setItemTurnTarget(wheelSlots[i].slotKey, 0);
    }
    wakeRaf();
  }, [wheelSlots, setItemTurnTarget, wakeRaf]);

  // Recover opened touch garment when user taps outside the rack stage
  useEffect(() => {
    if (!touchActiveKey || detailsOpen) return;
    const onDocPointerDown = (ev: PointerEvent) => {
      const stageEl = stageRef.current;
      if (stageEl && ev.target instanceof Node && stageEl.contains(ev.target)) return;
      closeAllGarments();
    };
    document.addEventListener('pointerdown', onDocPointerDown);
    return () => document.removeEventListener('pointerdown', onDocPointerDown);
  }, [touchActiveKey, detailsOpen, closeAllGarments]);

  // Measure full stage width via ResizeObserver
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setStageWidth(w);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure, { passive: true });
    return () => window.removeEventListener('resize', measure);
  }, [loading, total]);

  // Keep selectedIndex clamped and reset style caches whenever the lineup or image URLs change
  const slotSignature = useMemo(
    () => wheelSlots.map((s) => `${s.slotKey}|${s.dress.sideImage}|${s.dress.frontImage}`).join(';'),
    [wheelSlots]
  );

  useEffect(() => {
    if (total === 0) return;
    if (selectedIndex >= total) {
      setSelectedIndex(Math.max(0, total - 1));
    }
  }, [total, selectedIndex]);

  useEffect(() => {
    styleCacheRef.current = {
      rodLeft: '',
      rodWidth: '',
      shLeft: '',
      shWidth: '',
      zIndex: {},
      sideVis: {},
      frontVis: {},
      opacity: {},
      filter: {},
    };
    const activeKeys = new Set(wheelSlots.map((s) => s.slotKey));
    if (activeHoveredSlotRef.current && !activeKeys.has(activeHoveredSlotRef.current)) {
      activeHoveredSlotRef.current = null;
      setHoveredDressIdx(null);
    }
    if (touchActiveKeyRef.current && !activeKeys.has(touchActiveKeyRef.current)) {
      touchActiveKeyRef.current = null;
      setTouchActiveKey(null);
    }
    if (total > 0 && stageWidth > 0) {
      renderFrame(performance.now());
    }
  }, [slotSignature, wheelSlots, total, stageWidth, renderFrame]);

  // Repaint cleanly on geometry/state changes
  useEffect(() => {
    if (total === 0 || stageWidth <= 0) return;
    renderFrame(performance.now());
  }, [total, stageWidth, rackLayout, renderFrame, removedFromHanger, buyAnimPhase]);

  // Open a specific garment in place (closes any previously opened garment, NO rack movement)
  const focusDressInPlace = useCallback(
    (targetIdx: number) => {
      if (buyAnimPhase !== 'idle' || total === 0) return;
      const clampedIdx = Math.max(0, Math.min(total - 1, targetIdx));
      const targetSlot = wheelSlots[clampedIdx];
      if (!targetSlot) return;

      forceRackSettle();
      setHasInteracted(true);
      setSelectedIndex(clampedIdx);
      centerIdxRef.current = clampedIdx;

      for (let i = 0; i < wheelSlots.length; i++) {
        const s = wheelSlots[i];
        setItemTurnTarget(s.slotKey, s.slotKey === targetSlot.slotKey ? 1 : 0);
      }

      if (supportsHover) {
        activeHoveredSlotRef.current = targetSlot.slotKey;
        setHoveredDressIdx(clampedIdx);
      } else {
        touchActiveKeyRef.current = targetSlot.slotKey;
        setTouchActiveKey(targetSlot.slotKey);
      }
      wakeRaf();
    },
    [buyAnimPhase, total, wheelSlots, supportsHover, setItemTurnTarget, wakeRaf, forceRackSettle]
  );

  const goToDressIndex = useCallback(
    (targetIdx: number) => {
      focusDressInPlace(targetIdx);
    },
    [focusDressInPlace]
  );

  const slideByStep = useCallback(
    (steps: number) => {
      if (buyAnimPhase !== 'idle' || total === 0) return;
      const nextIdx = (selectedIndex + steps + total) % total;
      focusDressInPlace(nextIdx);
    },
    [buyAnimPhase, total, selectedIndex, focusDressInPlace]
  );

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (e.key === 'Escape' && detailsOpen) {
        e.preventDefault();
        if (buyAnimPhase === 'idle') setDetailsOpen(false);
        return;
      }
      const isRelevant =
        !embedded ||
        detailsOpen ||
        (showcaseRootRef.current && showcaseRootRef.current.contains(document.activeElement));
      if (!isRelevant && embedded) return;

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setHasInteracted(true);
        slideByStep(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setHasInteracted(true);
        slideByStep(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailsOpen, embedded, buyAnimPhase, slideByStep]);

  // Feed horizontal pointer velocity directly into a garment's hook-axis shake (NO moving!)
  const impulseGarmentShake = useCallback(
    (slotKey: string, slotIdx: number, vxPxPerSec: number) => {
      if (prefersReducedMotion || !slotKey) return;
      if (!swingStatesRef.current[slotKey]) {
        swingStatesRef.current[slotKey] = { angle: 0, vel: 0 };
      }
      const sw = swingStatesRef.current[slotKey];
      // Slow movement -> gentle small swing; fast movement -> fast sharp swing
      const impulse = Math.max(-240, Math.min(240, vxPxPerSec * 0.14));
      sw.vel = Math.max(-340, Math.min(340, sw.vel * 0.35 + impulse));
      sw.angle = Math.max(-30, Math.min(30, sw.angle + vxPxPerSec * 0.0045));

      // Subtle sympathetic jostle on immediate hanging neighbors
      const prevSlot = wheelSlots[slotIdx - 1];
      const nextSlot = wheelSlots[slotIdx + 1];
      if (prevSlot) {
        const psw = (swingStatesRef.current[prevSlot.slotKey] ||= { angle: 0, vel: 0 });
        psw.vel = Math.max(-180, Math.min(180, psw.vel + impulse * 0.18));
      }
      if (nextSlot) {
        const nsw = (swingStatesRef.current[nextSlot.slotKey] ||= { angle: 0, vel: 0 });
        nsw.vel = Math.max(-180, Math.min(180, nsw.vel + impulse * 0.18));
      }
      wakeRaf();
    },
    [prefersReducedMotion, wheelSlots, wakeRaf]
  );

  // Hit-test fixed un-nudged base slots so mobile touch scrubbing never jitters!
  const hitTestBaseSlotIndex = useCallback(
    (clientX: number): number => {
      const stageEl = stageRef.current;
      if (!stageEl || total === 0) return -1;
      const rect = stageEl.getBoundingClientRect();
      const localX = clientX - rect.left;
      const { rowStartX, stepX: sx } = rackLayout;
      const raw = Math.round((localX - rowStartX) / Math.max(1, sx));
      return Math.max(0, Math.min(total - 1, raw));
    },
    [total, rackLayout]
  );

  // Hit-test actual rendered garment centers for crisp desktop hover/click with zero invisible-margin hijacking
  const hitTestRenderedSlot = useCallback(
    (clientX: number, keepActiveOpen = true): number => {
      const stageEl = stageRef.current;
      if (!stageEl || total === 0) return -1;
      const rect = stageEl.getBoundingClientRect();
      const localX = clientX - rect.left;
      const { centers, minEdge, maxEdge } = renderedCentersRef.current;
      if (centers.length !== total) return hitTestBaseSlotIndex(clientX);

      // While a garment is already open on hover, keep a forgiving hitbox so parted neighbors never flicker
      const activeKey = supportsHover ? activeHoveredSlotRef.current : touchActiveKeyRef.current;
      if (keepActiveOpen && activeKey) {
        const activeIdx = wheelSlots.findIndex((s) => s.slotKey === activeKey);
        if (activeIdx >= 0) {
          const ac = centers[activeIdx];
          if (Math.abs(localX - ac) <= rackLayout.halfFront * 0.96) {
            return activeIdx;
          }
        }
      }

      if (localX < minEdge - 14 || localX > maxEdge + 14) return -1;
      let bestIdx = -1;
      let bestDist = Infinity;
      for (let i = 0; i < total; i++) {
        const d = Math.abs(localX - centers[i]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      return bestIdx;
    },
    [total, wheelSlots, supportsHover, rackLayout.halfFront, hitTestBaseSlotIndex]
  );

  const handleWheel = () => {
    // Fixed rack: horizontal wheel sliding disabled intentionally
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (buyAnimPhase !== 'idle' || total === 0) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-no-drag="true"]')) return;

    const hitIdx = e.pointerType === 'mouse' ? hitTestRenderedSlot(e.clientX, true) : hitTestBaseSlotIndex(e.clientX);
    const hitSlot = hitIdx >= 0 ? wheelSlots[hitIdx] : null;
    const now = performance.now();
    dragRef.current = {
      active: true,
      dragging: false,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      startClientX: e.clientX,
      startClientY: e.clientY,
      lastClientX: e.clientX,
      lastTime: now,
      totalMoveX: 0,
      activeKey: hitSlot?.slotKey || null,
      activeIdx: hitIdx,
      captured: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    const now = performance.now();

    // Active drag / touch-scrub handling
    if (drag.active && drag.pointerId === e.pointerId) {
      const dx = e.clientX - drag.startClientX;
      const dy = e.clientY - drag.startClientY;
      const dtSec = Math.max(0.008, (now - drag.lastTime) / 1000);
      const stepDx = e.clientX - drag.lastClientX;
      const vx = Math.max(-2400, Math.min(2400, stepDx / dtSec));
      drag.lastClientX = e.clientX;
      drag.lastTime = now;
      drag.totalMoveX += Math.abs(stepDx);

      if (!drag.dragging) {
        if (drag.pointerType !== 'mouse' && Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx) * 1.1) {
          drag.active = false;
          return;
        }
        if (Math.abs(dx) < 6) return;

        drag.dragging = true;
        didDragRef.current = true;
        setHasInteracted(true);
        if (!drag.captured) {
          try {
            stageRef.current?.setPointerCapture(e.pointerId);
            drag.captured = true;
          } catch {
            // ignore
          }
        }
      }

      if (drag.pointerType === 'mouse') {
        // Desktop grab-and-shake: shakes the grabbed garment in place on its own axis (NO moving!)
        if (drag.activeKey && drag.activeIdx >= 0) {
          impulseGarmentShake(drag.activeKey, drag.activeIdx, vx);
        }
      } else {
        // Mobile touch scrub left↔right: opens whichever garment finger reaches, closes previous, shakes by finger speed!
        const hitIdx = hitTestBaseSlotIndex(e.clientX);
        const hitSlot = hitIdx >= 0 ? wheelSlots[hitIdx] : null;
        if (hitSlot) {
          if (touchActiveKeyRef.current !== hitSlot.slotKey) {
            if (touchActiveKeyRef.current) {
              setItemTurnTarget(touchActiveKeyRef.current, 0);
            }
            touchActiveKeyRef.current = hitSlot.slotKey;
            setTouchActiveKey(hitSlot.slotKey);
            setSelectedIndex(hitIdx);
            centerIdxRef.current = hitIdx;
            setItemTurnTarget(hitSlot.slotKey, 1);
          }
          drag.activeKey = hitSlot.slotKey;
          drag.activeIdx = hitIdx;
          impulseGarmentShake(hitSlot.slotKey, hitIdx, vx);
        }
      }
      return;
    }

    // Desktop passive hover (no drag): pixel-accurate hit-testing parts neighbors cleanly with zero overlap
    if (!supportsHover || e.pointerType !== 'mouse' || buyAnimPhase !== 'idle') return;
    const hitIdx = hitTestRenderedSlot(e.clientX, true);
    const hitSlot = hitIdx >= 0 ? wheelSlots[hitIdx] : null;
    const prevKey = activeHoveredSlotRef.current;

    if (!hitSlot) {
      hoverMotionRef.current.slotKey = null;
      if (prevKey) {
        activeHoveredSlotRef.current = null;
        setHoveredDressIdx(null);
        setItemTurnTarget(prevKey, 0);
      }
      return;
    }

    if (prevKey !== hitSlot.slotKey) {
      setHasInteracted(true);
      if (prevKey) setItemTurnTarget(prevKey, 0);
      activeHoveredSlotRef.current = hitSlot.slotKey;
      setHoveredDressIdx(hitIdx);
      setSelectedIndex(hitIdx);
      centerIdxRef.current = hitIdx;
      setItemTurnTarget(hitSlot.slotKey, 1);
      hoverMotionRef.current = { slotKey: hitSlot.slotKey, lastX: e.clientX, lastTime: now };
    } else {
      const hm = hoverMotionRef.current;
      const dtSec = Math.max(0.01, (now - hm.lastTime) / 1000);
      const stepDx = e.clientX - hm.lastX;
      if (Math.abs(stepDx) > 1.5) {
        const vx = Math.max(-1600, Math.min(1600, stepDx / dtSec));
        impulseGarmentShake(hitSlot.slotKey, hitIdx, vx * 0.42);
      }
      hm.slotKey = hitSlot.slotKey;
      hm.lastX = e.clientX;
      hm.lastTime = now;
    }
  };

  const finishDrag = (e: React.PointerEvent, cancelled = false) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;
    const wasDragging = drag.dragging;
    const wasTouch = drag.pointerType !== 'mouse';
    drag.active = false;
    drag.dragging = false;

    if (drag.captured) {
      try {
        stageRef.current?.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      drag.captured = false;
    }

    // When lifting finger after a touch drag/scrub (or on cancel), immediately recover garment back to side profile
    if (wasTouch && (wasDragging || cancelled)) {
      closeAllGarments();
    } else if (!wasTouch) {
      // Desktop: if mouse released outside stage or outside rack, recover back cleanly
      const stageEl = stageRef.current;
      const rect = stageEl?.getBoundingClientRect();
      const outsideStage =
        !rect ||
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom;
      if (cancelled || outsideStage || hitTestRenderedSlot(e.clientX, true) < 0) {
        closeAllGarments();
      }
    }

    if (!wasDragging) return;

    window.setTimeout(() => {
      didDragRef.current = false;
    }, 90);
  };

  const handleStageLeave = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    closeAllGarments();
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (buyAnimPhase !== 'idle' || total === 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-no-drag="true"]')) return;
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }

    const hitIdx = hitTestRenderedSlot(e.clientX, true);
    if (hitIdx < 0) {
      closeAllGarments();
      return;
    }
    const hitSlot = wheelSlots[hitIdx];
    if (!hitSlot) return;

    handleItemClick(hitSlot.slotKey, hitIdx);
  };

  const handleItemClick = (slotKey: string, dressIdx: number) => {
    if (buyAnimPhase !== 'idle') return;
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    setHasInteracted(true);

    // Mobile: first tap opens front view (parts neighbors, closes previous); second tap opens details drawer
    if (!supportsHover && touchActiveKey !== slotKey) {
      if (touchActiveKey) setItemTurnTarget(touchActiveKey, 0);
      touchActiveKeyRef.current = slotKey;
      setTouchActiveKey(slotKey);
      setSelectedIndex(dressIdx);
      centerIdxRef.current = dressIdx;
      setItemTurnTarget(slotKey, 1);
      return;
    }

    setSelectedIndex(dressIdx);
    setSelectedSize('');
    setSelectedColor('');
    setExtraSelections({});
    setSizePrompt(false);
    setColorPrompt(false);
    setExtraPrompts({});
    setDetailsOpen(true);
  };

  const activeDress = useMemo(() => dresses[selectedIndex] || dresses[0] || null, [dresses, selectedIndex]);
  const activeDressOptions = useMemo(
    () =>
      activeDress
        ? resolveShowcaseOptions({
            sizes: activeDress.sizes,
            colors: activeDress.colors,
            options: activeDress.options,
            productType: activeDress.productType,
            name: activeDress.name,
            fabric: activeDress.fabric,
          })
        : { sizes: [], colors: [], extraOptions: [], isFootwearSizing: false },
    [activeDress]
  );

  // Keep selections empty when switching items so customers explicitly pick their size & color
  useEffect(() => {
    setSelectedSize('');
    setSelectedColor('');
    setExtraSelections({});
    setSizePrompt(false);
    setColorPrompt(false);
    setExtraPrompts({});
  }, [activeDress?.id]);

  const validateDressOptions = () => {
    const needSize = activeDressOptions.sizes.length > 0 && !selectedSize;
    const needColor = activeDressOptions.colors.length > 0 && !selectedColor;
    const missingExtras: Record<string, boolean> = {};
    let hasMissingExtra = false;
    for (const opt of activeDressOptions.extraOptions) {
      if (!extraSelections[opt.name]) {
        missingExtras[opt.name] = true;
        hasMissingExtra = true;
      }
    }
    setSizePrompt(needSize);
    setColorPrompt(needColor);
    setExtraPrompts(missingExtras);
    if (needSize || needColor || hasMissingExtra) {
      const missing: string[] = [];
      if (needSize) missing.push('size');
      if (needColor) missing.push('color');
      for (const opt of activeDressOptions.extraOptions) {
        if (missingExtras[opt.name]) missing.push(opt.name.toLowerCase());
      }
      showToast(`Please select ${missing.join(' and ')} first`, 'error');
      return false;
    }
    return true;
  };

  // WhatsApp & Cart helpers
  const whatsappNumber =
    (settings?.whatsapp_number || '923709317114').replace(/[^0-9]/g, '') || '923709317114';

  const buildWhatsappUrl = (
    dress: ShowcaseDress,
    sizeLabel: string,
    colorLabel = '',
    extras: Record<string, string> = {}
  ) => {
    const activePrice = dress.salePrice ?? dress.price;
    const opts = resolveShowcaseOptions({
      sizes: dress.sizes,
      colors: dress.colors,
      options: dress.options,
      productType: dress.productType,
      name: dress.name,
      fabric: dress.fabric,
    });
    const summary = buildVariantSummary(sizeLabel, colorLabel, extras, opts.isFootwearSizing);
    const detailPart = summary !== 'Standard' ? ` (${summary})` : '';
    const msg = `Assalam-o-Alaikum Outfits By KD, I would like to order "${dress.name}"${detailPart} — ${formatMoney(activePrice, currency)}.`;
    return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(msg)}`;
  };

  const openWhatsappTab = (url: string) => {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const commitDressToCart = useCallback(
    async (
      dress: ShowcaseDress,
      sizeLabel: string,
      colorLabel = '',
      extras: Record<string, string> = {}
    ) => {
      try {
        // Prefer real linked variant data straight from /api/showcase
        const directVariant =
          dress.productId && Array.isArray(dress.variants) && dress.variants.length > 0
            ? findMatchingVariant(dress.variants, sizeLabel, colorLabel, extras)
            : undefined;

        let storeProducts = catalogCacheRef.current;
        if (!directVariant && !storeProducts && !previewMode) {
          const res = await fetch('/api/collections/all?limit=48');
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data?.products)) {
              storeProducts = data.products;
              catalogCacheRef.current = storeProducts;
            }
          }
        }

        const matchedProduct =
          storeProducts?.find((p) => dress.productId && Number(p.id) === Number(dress.productId)) ||
          storeProducts?.find((p) => p.title.toLowerCase() === dress.name.toLowerCase()) ||
          null;

        const opts = resolveShowcaseOptions({
          sizes: dress.sizes,
          colors: dress.colors,
          options: dress.options,
          productType: dress.productType,
          name: dress.name,
          fabric: dress.fabric,
        });

        if (directVariant && dress.productId) {
          const activePrice = dress.salePrice ?? dress.price;
          const realProduct: Product = matchedProduct || {
            id: Number(dress.productId),
            title: dress.name,
            slug: dress.id,
            description: dress.description,
            vendor: 'Outfits By KD',
            product_type: dress.productType || 'Showcase',
            tags: ['showcase'],
            status: 'active',
            is_featured: 1,
            is_new: 0,
            fabric: dress.fabric || '',
            colors: opts.colors,
            back_image: dress.backImage,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            images: [{ id: Number(dress.productId), product_id: Number(dress.productId), url: dress.frontImage, alt_text: dress.name, position: 0 }],
            options: dress.options || [],
            variants: dress.variants || [],
          };
          const chosenVariant = {
            ...directVariant,
            price: Number(directVariant.price || activePrice),
            option1: sizeLabel || directVariant.option1,
            option2: colorLabel || directVariant.option2,
          };
          await addToCart(realProduct, chosenVariant, 1, false);
          return;
        }

        if (matchedProduct && matchedProduct.variants.length > 0) {
          const matchedVariant =
            findMatchingVariant(matchedProduct.variants, sizeLabel, colorLabel, extras) ||
            matchedProduct.variants[0];
          await addToCart(matchedProduct, matchedVariant, 1, false);
          return;
        }

        const summary = buildVariantSummary(sizeLabel, colorLabel, extras, opts.isFootwearSizing);
        const syntheticId = -hashDressKey(`${dress.id}-${summary}`);
        const activePrice = dress.salePrice ?? dress.price;
        const syntheticProduct: Product = {
          id: syntheticId,
          title: dress.name,
          slug: dress.id,
          description: dress.description,
          vendor: 'Outfits By KD',
          product_type: dress.productType || 'Showcase',
          tags: ['showcase'],
          status: 'active',
          is_featured: 1,
          is_new: 0,
          fabric: dress.fabric || '',
          colors: opts.colors,
          back_image: dress.backImage,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          images: [{ id: syntheticId, product_id: syntheticId, url: dress.frontImage, alt_text: dress.name, position: 0 }],
          options: dress.options?.length ? dress.options : [{ id: syntheticId, product_id: syntheticId, name: 'Size', position: 0, values: opts.sizes }],
          variants: [],
        };
        const syntheticVariant: ProductVariant = {
          id: syntheticId,
          product_id: syntheticId,
          sku: `KD-${Math.abs(syntheticId)}`,
          price: activePrice,
          compare_at_price: dress.salePrice != null && dress.salePrice < dress.price ? dress.price : null,
          stock_quantity: 12,
          weight: opts.isFootwearSizing ? 0.9 : 0.6,
          option1: sizeLabel || summary,
          option2: colorLabel || null,
          allow_backorder: 1,
          track_inventory: 0,
        };
        await addToCart(syntheticProduct, syntheticVariant, 1, false);
      } catch {
        // non-blocking
      }
    },
    [addToCart, previewMode]
  );

  // Buy-to-bag animation refs (matte-black rising boutique tote in bottom-right corner)
  const bagShadowRef = useRef<HTMLDivElement | null>(null);
  const boxBackRef = useRef<HTMLDivElement | null>(null);
  const boxFrontRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<SVGSVGElement | null>(null);
  const clipPocketRef = useRef<HTMLDivElement | null>(null);
  const animItemRef = useRef<HTMLDivElement | null>(null);
  const buyTimersRef = useRef<number[]>([]);
  const buyAnimsRef = useRef<Animation[]>([]);

  const commitDressToCartRef = useRef(commitDressToCart);
  commitDressToCartRef.current = commitDressToCart;
  const lastRunIdRef = useRef<number>(0);
  const isAnimatingRef = useRef<boolean>(false);
  const hasCommittedCartRef = useRef<boolean>(false);

  const resetBuyState = useCallback(() => {
    buyTimersRef.current.forEach((id) => window.clearTimeout(id));
    buyTimersRef.current = [];
    buyAnimsRef.current.forEach((a) => {
      try {
        a.cancel();
      } catch {
        // ignore
      }
    });
    buyAnimsRef.current = [];
  }, []);

  useEffect(() => {
    if (!buySnapshot || buySnapshot.runId === 0) {
      isAnimatingRef.current = false;
      hasCommittedCartRef.current = false;
      resetBuyState();
      return;
    }
    if (lastRunIdRef.current === buySnapshot.runId || isAnimatingRef.current) {
      return;
    }
    lastRunIdRef.current = buySnapshot.runId;
    isAnimatingRef.current = true;
    hasCommittedCartRef.current = false;
    resetBuyState();

    const bagShadow = bagShadowRef.current;
    const boxBack = boxBackRef.current;
    const boxFront = boxFrontRef.current;
    const handleEl = handleRef.current;
    const clipPocket = clipPocketRef.current;
    const itemEl = animItemRef.current;

    if (!bagShadow || !boxBack || !boxFront || !handleEl || !clipPocket || !itemEl) {
      return;
    }

    const bagDims = BAG_DIMS[buySnapshot.tier];
    const track = (a: Animation) => {
      buyAnimsRef.current.push(a);
      return a;
    };

    const rafId = window.requestAnimationFrame(() => {
      // Dynamic bottom-right corner position (same side as the details drawer)
      const rightPad = buySnapshot.tier === 'mobile' ? 18 : 34;
      const bottomPad = buySnapshot.tier === 'mobile' ? 20 : 30;
      const bagLeft = Math.max(12, window.innerWidth - bagDims.boxWidth - bagDims.sideWidth - rightPad);
      const bagTop = Math.max(140, window.innerHeight - bagDims.boxHeight - bottomPad);
      const bagCenterX = bagLeft + bagDims.boxWidth / 2;

      const startLeft = buySnapshot.startRect.left;
      const startTop = buySnapshot.startRect.top;
      const startW = buySnapshot.startRect.width;
      const startH = buySnapshot.startRect.height;
      const startCenterX = startLeft + startW / 2;
      const startCenterY = startTop + startH / 2;

      boxBack.style.left = `${bagLeft}px`;
      boxBack.style.top = `${bagTop - bagDims.mouthHeight}px`;
      boxFront.style.left = `${bagLeft}px`;
      boxFront.style.top = `${bagTop}px`;

      clipPocket.style.left = '0px';
      clipPocket.style.top = '0px';
      clipPocket.style.width = '100vw';
      clipPocket.style.height = `${Math.round(bagTop + bagDims.boxHeight - 4)}px`;
      clipPocket.style.overflow = 'hidden';

      bagShadow.style.left = `${bagLeft - 6}px`;
      bagShadow.style.top = `${bagTop + bagDims.boxHeight - 10}px`;
      bagShadow.style.width = `${bagDims.boxWidth + bagDims.sideWidth + 46}px`;
      bagShadow.style.height = '20px';

      itemEl.style.left = `${startLeft}px`;
      itemEl.style.top = `${startTop}px`;
      itemEl.style.width = `${startW}px`;
      itemEl.style.height = `${startH}px`;
      itemEl.style.visibility = 'visible';
      itemEl.style.opacity = '0';
      itemEl.style.transform = 'translate3d(0px, 0px, 0) scale(1)';

      const completeCleanup = () => {
        resetBuyState();
        hangerRecoilRef.current = null;
        isAnimatingRef.current = false;
        hasCommittedCartRef.current = false;
        setBuySnapshot(null);
        setBuyingDressId(null);
        setBuyingSlotKey(null);
        setRemovedFromHanger(false);
        setBuyAnimPhase('idle');
      };

      const commitOnce = () => {
        if (hasCommittedCartRef.current) return;
        hasCommittedCartRef.current = true;
        commitDressToCartRef.current(
          buySnapshot.dress,
          buySnapshot.size,
          buySnapshot.color,
          buySnapshot.extraSelections
        );
      };

      const buildExpressItem = (): ExpressCheckoutItem => {
        const d = buySnapshot.dress;
        const matchedVar =
          d.productId && Array.isArray(d.variants) && d.variants.length > 0
            ? findMatchingVariant(d.variants, buySnapshot.size, buySnapshot.color, buySnapshot.extraSelections)
            : undefined;
        const hasReal = Boolean(d.productId && matchedVar && matchedVar.id > 0);
        const productId = hasReal ? Number(d.productId) : -hashDressKey(`${d.id}-${buySnapshot.variantLabel}`);
        const variantId = hasReal ? Number(matchedVar!.id) : productId;
        const effectivePrice =
          matchedVar && Number(matchedVar.price) > 0
            ? Number(matchedVar.price)
            : d.salePrice != null && d.salePrice > 0 && d.salePrice < d.price
              ? Number(d.salePrice)
              : Number(d.price);
        return {
          product_id: productId,
          variant_id: variantId,
          title: d.name,
          variant_title: buySnapshot.variantLabel,
          sku: (hasReal && matchedVar?.sku) || `KD-${Math.abs(variantId)}`,
          price: effectivePrice,
          quantity: 1,
          image: d.frontImage,
          weight: matchedVar?.weight || 0.6,
        };
      };

      if (buySnapshot.reducedMotion) {
        setRemovedFromHanger(true);
        commitOnce();
        const tOpenCheckout = window.setTimeout(() => {
          setCheckoutItem(buildExpressItem());
          completeCleanup();
        }, 420);
        buyTimersRef.current = [tOpenCheckout];
        return;
      }

      // 1) Matte-black bag rises smoothly from bottom-right off-screen into view
      const riseKeyframes: Keyframe[] = [
        { offset: 0, opacity: 0, transform: 'translate3d(0px, 140px, 0) scale(0.94)', easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        { offset: 1, opacity: 1, transform: 'translate3d(0px, 0px, 0) scale(1)' },
      ];
      track(boxBack.animate(riseKeyframes, { duration: 420, fill: 'forwards' }));
      track(boxFront.animate(riseKeyframes, { duration: 420, fill: 'forwards' }));
      track(
        bagShadow.animate(
          [
            { offset: 0, opacity: 0, transform: 'translate3d(0px, 42px, 0) scale(0.75)' },
            { offset: 1, opacity: 1, transform: 'translate3d(0px, 0px, 0) scale(1)' },
          ],
          { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
        )
      );

      // 2) Detach garment ONLY from hanger (empty wooden hanger stays hanging on the rod and shakes sharply!)
      const activeSlotKey = buySnapshot.slotKey;
      const tLeaveHanger = window.setTimeout(() => {
        setRemovedFromHanger(true);
        itemEl.style.opacity = '1';
        if (activeSlotKey) {
          hangerRecoilRef.current = { slotKey: activeSlotKey, startTime: performance.now() };
          wakeRaf();
        }
      }, 60);

      // 3) Unfolded garment lifts slightly UP off the hanger, moves smoothly toward back-right & shrinks gently
      //    into the open mouth of the matte-black bag (NO folding, NO hanger!)
      const targetBagX = bagCenterX - startCenterX;
      const entryCenterY = bagTop - bagDims.mouthHeight - startH * 0.12;
      const entryTranslateY = entryCenterY - startCenterY;
      const dropCenterY = bagTop + bagDims.boxHeight * 0.56;
      const dropTranslateY = dropCenterY - startCenterY;
      const liftY = -62;
      const midX = targetBagX * 0.58;
      const midY = Math.min(-42, entryTranslateY * 0.35 - 26);

      itemEl.style.transformOrigin = '50% 18%';
      itemEl.style.willChange = 'transform, opacity';

      const mainFlightAnim = track(
        itemEl.animate(
          [
            {
              offset: 0,
              opacity: 1,
              transform: 'translate3d(0px, 0px, 0) scale(1) rotate(0deg)',
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            },
            {
              offset: 0.28,
              opacity: 1,
              transform: `translate3d(${Math.round(targetBagX * 0.22)}px, ${liftY}px, 0) scale(0.94) rotate(-5deg)`,
              easing: 'ease-in-out',
            },
            {
              offset: 0.56,
              opacity: 1,
              transform: `translate3d(${Math.round(midX)}px, ${Math.round(midY)}px, 0) scale(0.76) rotate(4deg)`,
              easing: 'cubic-bezier(0.32, 0, 0.67, 0)',
            },
            {
              offset: 0.78,
              opacity: 1,
              transform: `translate3d(${Math.round(targetBagX)}px, ${Math.round(entryTranslateY)}px, 0) scale(0.56) rotate(0deg)`,
              easing: 'cubic-bezier(0.4, 0, 1, 1)',
            },
            {
              offset: 0.94,
              opacity: 0.96,
              transform: `translate3d(${Math.round(targetBagX)}px, ${Math.round(dropTranslateY)}px, 0) scale(0.48) rotate(0deg)`,
              easing: 'ease-in',
            },
            {
              offset: 1,
              opacity: 0,
              transform: `translate3d(${Math.round(targetBagX)}px, ${Math.round(dropTranslateY + 26)}px, 0) scale(0.44) rotate(0deg)`,
            },
          ],
          { delay: 60, duration: 1180, fill: 'forwards' }
        )
      );

      mainFlightAnim.onfinish = () => {
        itemEl.style.opacity = '0';
        itemEl.style.visibility = 'hidden';
        itemEl.style.willChange = '';
      };

      // 4) Weighted catch dip on the bag right as the garment drops inside
      const catchKeyframes: Keyframe[] = [
        { offset: 0, transform: 'translate3d(0px, 0px, 0) scale(1, 1)', easing: 'ease-in' },
        { offset: 0.35, transform: 'translate3d(0px, 9px, 0) scale(1.03, 0.96)', easing: 'ease-out' },
        { offset: 0.7, transform: 'translate3d(0px, -3px, 0) scale(0.99, 1.01)', easing: 'ease-in-out' },
        { offset: 1, transform: 'translate3d(0px, 0px, 0) scale(1, 1)' },
      ];
      track(boxBack.animate(catchKeyframes, { delay: 1140, duration: 420, fill: 'forwards' }));
      track(boxFront.animate(catchKeyframes, { delay: 1140, duration: 420, fill: 'forwards' }));
      track(
        handleEl.animate(
          [
            { offset: 0, transform: 'rotate(0deg)', easing: 'ease-out' },
            { offset: 0.32, transform: 'rotate(-6deg)', easing: 'ease-in-out' },
            { offset: 0.68, transform: 'rotate(4deg)', easing: 'ease-in-out' },
            { offset: 1, transform: 'rotate(0deg)' },
          ],
          { delay: 1140, duration: 460, fill: 'forwards' }
        )
      );
      track(
        bagShadow.animate(
          [
            { offset: 0, opacity: 1, transform: 'scale(1)' },
            { offset: 0.35, opacity: 1, transform: 'scale(1.06)' },
            { offset: 1, opacity: 1, transform: 'scale(1)' },
          ],
          { delay: 1140, duration: 420, easing: 'ease-out', fill: 'forwards' }
        )
      );

      // Commit item to cart once dropped inside
      const tCommit = window.setTimeout(() => {
        setBuyAnimPhase('packed');
        commitOnce();
      }, 1220);

      // 5) Bag slowly disappears back down after garment is inside
      const exitKeyframes: Keyframe[] = [
        { offset: 0, opacity: 1, transform: 'translate3d(0px, 0px, 0) scale(1)', easing: 'ease-in' },
        { offset: 1, opacity: 0, transform: 'translate3d(0px, 72px, 0) scale(0.95)' },
      ];
      const tBagExit = window.setTimeout(() => {
        track(boxBack.animate(exitKeyframes, { duration: 680, fill: 'forwards' }));
        track(boxFront.animate(exitKeyframes, { duration: 680, fill: 'forwards' }));
        track(
          bagShadow.animate(
            [
              { offset: 0, opacity: 1, transform: 'translate3d(0px, 0px, 0) scale(1)' },
              { offset: 1, opacity: 0, transform: 'translate3d(0px, 28px, 0) scale(0.85)' },
            ],
            { duration: 680, easing: 'ease-in', fill: 'forwards' }
          )
        );
      }, 1720);

      // 6) Stay on the same page and open the Shopify-style checkout dashboard right after the bag finishes disappearing
      const tOpenCheckout = window.setTimeout(() => {
        const itemForCheckout = buildExpressItem();
        completeCleanup();
        setCheckoutItem(itemForCheckout);
      }, 2420);

      buyTimersRef.current = [tLeaveHanger, tCommit, tBagExit, tOpenCheckout];
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      resetBuyState();
      isAnimatingRef.current = false;
    };
  }, [buySnapshot, resetBuyState, wakeRaf]);

  const handleBuyNow = () => {
    if (!activeDress || buyAnimPhase !== 'idle' || isAnimatingRef.current) return;
    if (!validateDressOptions()) return;

    const matchedSlot =
      wheelSlots.find((s) => s.dress.id === activeDress.id) || wheelSlots[selectedIndex] || wheelSlots[0];
    const slotKey = matchedSlot ? matchedSlot.slotKey : activeDress.id;
    if (!turnStatesRef.current[slotKey]) {
      turnStatesRef.current[slotKey] = { p: 1, startP: 1, targetP: 1, startTime: performance.now(), duration: 1 };
    } else {
      turnStatesRef.current[slotKey].p = 1;
      turnStatesRef.current[slotKey].startP = 1;
      turnStatesRef.current[slotKey].targetP = 1;
    }
    renderFrame(performance.now());

    const outerEl = outerRefs.current[slotKey];
    const cardRect = outerEl?.getBoundingClientRect();
    const startRect = cardRect
      ? { left: cardRect.left, top: cardRect.top, width: cardRect.width, height: cardRect.height }
      : { left: window.innerWidth / 2 - cardWidth / 2, top: 160, width: cardWidth, height: cardHeight };

    const variantLabel = buildVariantSummary(
      selectedSize,
      selectedColor,
      extraSelections,
      activeDressOptions.isFootwearSizing
    );
    const waUrl = buildWhatsappUrl(activeDress, selectedSize, selectedColor, extraSelections);

    // Immediately close the details dashboard before the hanger/bag animation runs!
    setDetailsOpen(false);
    setSizePrompt(false);
    setColorPrompt(false);
    setExtraPrompts({});
    setHasInteracted(true);
    setBuyingDressId(activeDress.id);
    setBuyingSlotKey(slotKey);
    setRemovedFromHanger(false);
    setBuyAnimPhase('playing');
    setBuySnapshot({
      runId: Date.now(),
      slotKey,
      dress: activeDress,
      size: selectedSize,
      color: selectedColor,
      extraSelections: { ...extraSelections },
      variantLabel,
      waUrl,
      tier: viewportTier,
      startRect,
      reducedMotion: prefersReducedMotion,
    });
  };


  if (loading) {
    return (
      <section
        aria-label="Collection Showcase loading"
        className="w-full bg-[var(--ivory)] text-[var(--text)] border-b border-[var(--border)] py-10 md:py-12"
      >
        <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] flex flex-col items-center gap-2 mb-6">
          <div className="h-3 w-36 rounded bg-[var(--off-white)] animate-pulse" />
          <div className="h-7 w-56 rounded bg-[var(--off-white)] animate-pulse" />
        </div>
        <div
          style={{ height: `${stageHeight}px` }}
          className="mx-auto max-w-[1440px] px-6 flex items-center justify-center gap-4 overflow-hidden"
        >
          {[0, 1, 2, 3, 4].map((sk) => (
            <div
              key={sk}
              style={{ width: `${Math.round(cardWidth * 0.78)}px`, height: `${Math.round(cardHeight * 0.72)}px` }}
              className="shrink-0 rounded-[var(--radius)] bg-[var(--off-white)] animate-pulse"
            />
          ))}
        </div>
      </section>
    );
  }

  if (!previewMode && liveConfig.showDressShowcase === false) {
    if (embedded) return null;
    return (
      <section className="mx-auto max-w-[1440px] px-4 md:px-[24px] py-20 text-center">
        <h2 className="text-xl font-semibold text-[var(--text)]">Showcase Currently Hidden</h2>
        <p className="mt-2 text-sm text-[var(--text-muted)]">
          This collection showcase is currently hidden by the store admin.
        </p>
      </section>
    );
  }

  if (loadError || total === 0) {
    if (previewMode) {
      return (
        <div className="py-12 text-center text-xs text-[var(--text-muted)] bg-[var(--ivory)]">
          Enable at least one active dress to preview the showcase.
        </div>
      );
    }
    return null;
  }

  const outerSectionClass = embedded
    ? 'relative w-full bg-[var(--ivory)] text-[var(--text)] border-b border-[var(--border)] select-none overflow-x-clip'
    : 'relative w-full bg-[var(--ivory)] text-[var(--text)] border-b border-[var(--border)] select-none overflow-x-clip min-h-[calc(100svh-112px)] flex flex-col justify-between';

  const bagDims = BAG_DIMS[viewportTier];
  const activeHasSale =
    activeDress?.salePrice != null && activeDress.salePrice > 0 && activeDress.salePrice < activeDress.price;
  const activeEffectivePrice = activeDress
    ? activeHasSale
      ? Number(activeDress.salePrice)
      : Number(activeDress.price)
    : 0;
  const glowTransitionStyle = prefersReducedMotion ? 'none' : 'opacity 600ms ease-in-out';

  return (
    <section
      ref={showcaseRootRef}
      aria-label="Collection Showcase"
      data-reveal-cycle={rackEnterCycle}
      className={outerSectionClass}
      style={{
        backgroundColor: 'var(--ivory)',
      }}
    >

      <div className="relative z-10 mx-auto w-full max-w-[1440px] px-4 md:px-[24px] pt-[40px] md:pt-[56px] lg:pt-[80px] pb-2 text-center">
        <p className="font-subheading text-[11px] font-medium uppercase tracking-[0.22em] text-[var(--text-muted)]">
          {eyebrow !== undefined ? eyebrow : (liveConfig.dressEyebrow || DEFAULT_DRESS_EYEBROW)}
        </p>
        <h2 className="mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--text)]">
          {(heading !== undefined ? heading : liveConfig.dressHeading) || DEFAULT_DRESS_HEADING}
        </h2>
        <p
          className={`font-subheading mt-2 text-xs text-[var(--text-muted)] transition-opacity duration-500 ${
            hasInteracted ? 'opacity-80' : 'opacity-100'
          }`}
        >
          {subtitle !== undefined ? subtitle : (liveConfig.dressSubtitle || (supportsHover
            ? DEFAULT_DRESS_SUBTITLE
            : 'Swipe or tap to preview · Tap again for details'))}
        </p>
      </div>

      {/* Fixed Boutique Steel Rail Stage (tightly packed like reference image, zero rack scrolling) */}
      <div
        ref={stageRef}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishDrag(e, false)}
        onPointerCancel={(e) => finishDrag(e, true)}
        onPointerLeave={handleStageLeave}
        onClick={handleStageClick}
        style={{ height: `${stageHeight}px` }}
        className="relative z-10 w-full cursor-pointer overflow-hidden touch-pan-y select-none"
      >
        {/* Soft left-cast depth shadow behind the packed garment row (matches reference image) */}
        <div
          ref={stackShadowRef}
          aria-hidden="true"
          className="pointer-events-none absolute top-[54px] bottom-[34px] rounded-full transition-opacity duration-700"
          style={{
            opacity: rackHasEntered ? 0.9 : 0,
            background:
              'radial-gradient(ellipse 65% 50% at 32% 52%, rgba(0, 0, 0, 0.13) 0%, rgba(0, 0, 0, 0.05) 55%, transparent 82%)',
          }}
        />

        {/* Sleek Horizontal Brushed Steel Hanging Rod */}
        <div
          ref={rodRef}
          aria-hidden="true"
          style={{ top: `${ROD_Y - 4}px`, height: '7px' }}
          className="pointer-events-none absolute z-[1] rounded-full shadow-[0_3px_6px_rgba(0,0,0,0.16)]"
        >
          <div
            className="h-full w-full rounded-full"
            style={{
              background:
                'linear-gradient(180deg, #E5E7EB 0%, #FFFFFF 34%, #9CA3AF 68%, #6B7280 100%)',
            }}
          />
        </div>

        {wheelSlots.map((slot) => {
          const { slotKey, dress, dressIdx } = slot;
          const isEmptyHanger =
            removedFromHanger && (buyingSlotKey ? buyingSlotKey === slotKey : buyingDressId === dress.id);
          const sideSrc = dress.sideImage || dress.frontImage;
          const frontSrc = dress.frontImage;

          return (
            <div
              key={slotKey}
              ref={(el) => {
                slotRefs.current[slotKey] = el;
              }}
              style={{
                left: '0px',
                top: '0px',
                width: `${cardWidth}px`,
                height: `${cardHeight}px`,
                transformOrigin: `50% ${hookOffsetY}px`,
              }}
              className="showcase-slot pointer-events-none absolute"
            >
              <div
                ref={(el) => {
                  outerRefs.current[slotKey] = el;
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleItemClick(slotKey, dressIdx);
                  }
                }}
                aria-label={`${dress.name} — view outfit details`}
                style={
                  !rackEntranceSettled
                    ? {
                        transformOrigin: `50% ${hookOffsetY}px`,
                        animationDelay: rackHasEntered ? `${dressIdx * hangerStaggerMs}ms` : undefined,
                      }
                    : undefined
                }
                className={`showcase-outer-3d pointer-events-none relative h-full w-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F2937]/70 ${
                  !rackHasEntered
                    ? 'clothes-drop-hidden'
                    : !rackEntranceSettled
                      ? 'clothes-drop-active'
                      : ''
                }`}
              >
                <div
                  ref={(el) => {
                    innerRefs.current[slotKey] = el;
                  }}
                  className="showcase-inner-3d relative h-full w-full"
                >
                  {isEmptyHanger ? (
                    <div className="showcase-face flex items-center justify-center pointer-events-none">
                      <img
                        src={EMPTY_HANGER_URL}
                        alt="Empty wooden hanger"
                        width={cardWidth}
                        height={cardHeight}
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        style={{ filter: viewportTier === 'mobile' ? DRESS_DROP_SHADOW_MOBILE : DRESS_DROP_SHADOW }}
                        className="h-full w-full object-contain select-none pointer-events-none"
                      />
                    </div>
                  ) : (
                    <>
                      <div
                        ref={(el) => {
                          sideFaceRefs.current[slotKey] = el;
                        }}
                        className="showcase-face flex items-center justify-center pointer-events-none"
                      >
                        <AutoFitGarmentFace
                          productId={dress.id}
                          name={dress.name}
                          view="side"
                          src={sideSrc}
                          frontSrc={frontSrc}
                          cardWidth={cardWidth}
                          cardHeight={cardHeight}
                          hookOffsetY={hookOffsetY}
                          eager
                          fetchPriority={Math.abs(dressIdx - computedInitialIdx) <= 2 ? 'high' : 'auto'}
                          dropShadow={viewportTier === 'mobile' ? DRESS_DROP_SHADOW_MOBILE : DRESS_DROP_SHADOW}
                        />
                      </div>
                      <div
                        ref={(el) => {
                          frontFaceRefs.current[slotKey] = el;
                        }}
                        style={{ visibility: 'hidden' }}
                        className="showcase-face flex items-center justify-center pointer-events-none"
                      >
                        <AutoFitGarmentFace
                          productId={dress.id}
                          name={dress.name}
                          view="front"
                          src={frontSrc}
                          frontSrc={frontSrc}
                          cardWidth={cardWidth}
                          cardHeight={cardHeight}
                          hookOffsetY={hookOffsetY}
                          eager
                          fetchPriority={hoveredDressIdx === dressIdx || touchActiveKey === slotKey ? 'high' : 'auto'}
                          shouldLoad
                          dropShadow={viewportTier === 'mobile' ? DRESS_DROP_SHADOW_MOBILE : DRESS_DROP_SHADOW}
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Active Dress Price + Dots (matches Footwear Showcase count indicator) */}
      {activeDress && (
        <div className="relative z-10 mx-auto w-full max-w-[1440px] px-4 md:px-[24px] pt-3 sm:pt-4 pb-5 sm:pb-6 flex flex-col items-center gap-3.5 select-none">
          <div className="inline-flex items-baseline gap-2 tabular-nums pointer-events-none">
            <span className="text-base sm:text-lg font-semibold text-[var(--text)]">
              {formatMoney(activeEffectivePrice, currency)}
            </span>
            {activeHasSale && (
              <span className="text-xs sm:text-sm text-[var(--text-muted)] line-through">
                {formatMoney(activeDress.price, currency)}
              </span>
            )}
          </div>

          {total > 1 && (
            <div className="flex flex-wrap items-center justify-center gap-2 max-w-full" data-no-drag="true">
              {dresses.map((d, idx) => (
                <button
                  key={`${d.id}-${idx}`}
                  type="button"
                  aria-label={`View ${d.name}`}
                  onClick={() => goToDressIndex(idx)}
                  className={`h-1.5 rounded-full transition-[transform,opacity,background-color] duration-300 cursor-pointer ${
                    idx === selectedIndex
                      ? 'w-7 bg-[var(--dark)]'
                      : 'w-2 bg-[var(--border)] hover:bg-[var(--text-muted)]'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Slide-In Details Panel */}
      <DetailDrawerShell
        open={Boolean(detailsOpen && activeDress)}
        onClose={() => {
          if (buyAnimPhase === 'idle') setDetailsOpen(false);
        }}
        disableClose={buyAnimPhase !== 'idle'}
        eyebrow={activeDress?.productType ? `${activeDress.productType} Details` : 'Atelier Piece Details'}
        title={activeDress?.name || ''}
        mobileMaxHeightClass={buyAnimPhase !== 'idle' ? 'max-h-[60dvh] md:max-h-full' : 'max-h-[86dvh] md:max-h-full'}
      >
        {activeDress && (
          <>
            {/* Front-only zoomable studio view blended seamlessly without white box */}
            <ZoomableFrontImage
              src={activeDress.frontImage}
              alt={activeDress.name}
              shadowFilter={isKnownTransparentCutoutUrl(activeDress.frontImage) ? DETAILS_VIEWER_SHADOW : 'none'}
              surfaceClassName="border-0 bg-transparent"
              paddingClassName={
                activeDress.id.startsWith('kd-shoe-') ||
                isFootwearKeyword(activeDress.name) ||
                isFootwearKeyword(activeDress.fabric) ||
                isBagKeyword(activeDress.name)
                  ? 'p-6 sm:p-8'
                  : 'px-4 py-4'
              }
              imgClassName="mix-blend-multiply"
              containerClassName="h-[260px] sm:h-[300px] max-w-[400px]"
            />

            {/* Price & Fabric */}
            <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[var(--border)] pb-4">
              <div className="flex items-baseline gap-3 tabular-nums">
                <span className="text-2xl font-semibold text-[var(--text)]">
                  {formatMoney(activeEffectivePrice, currency)}
                </span>
                {activeHasSale && (
                  <span className="text-sm text-[var(--text-muted)] line-through">
                    {formatMoney(activeDress.price, currency)}
                  </span>
                )}
              </div>
              {activeDress.fabric && (
                <span className="text-[11px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  {activeDress.fabric}
                </span>
              )}
            </div>

            {/* Dynamic Sizes */}
            {activeDressOptions.sizes.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="uppercase tracking-[0.14em] text-[var(--text-muted)]">
                    {activeDressOptions.isFootwearSizing ? 'Select Size (EU)' : 'Select Size'}
                    {selectedSize ? ` · ${formatShowcaseSize(selectedSize, activeDressOptions.isFootwearSizing)}` : ''}
                  </span>
                  {sizePrompt && <span className="text-[var(--text)] font-medium underline">Please select a size</span>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeDressOptions.sizes.map((size) => {
                    const active = selectedSize === size;
                    return (
                      <button
                        key={size}
                        type="button"
                        onClick={() => {
                          setSelectedSize(size);
                          setSizePrompt(false);
                        }}
                        className={`min-w-[50px] min-h-[44px] rounded-[var(--radius)] px-3.5 py-2 text-xs font-semibold uppercase tracking-wider border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'border-[var(--dark)] bg-[var(--dark)] text-[var(--white)]'
                            : sizePrompt
                            ? 'border-[var(--dark)] bg-[var(--beige)] text-[var(--text)]'
                            : 'border-[var(--border)] bg-[var(--white)] text-[var(--text)] hover:border-[var(--dark)]'
                        }`}
                      >
                        {size}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Dynamic Colors */}
            {activeDressOptions.colors.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="uppercase tracking-[0.14em] text-[var(--text-muted)]">
                    Select Color{selectedColor ? ` · ${selectedColor}` : ''}
                  </span>
                  {colorPrompt && <span className="text-[var(--text)] font-medium underline">Please select a color</span>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeDressOptions.colors.map((colorName) => {
                    const active = selectedColor === colorName;
                    const swatch = resolveColorSwatch(colorName);
                    const light = isLightSwatch(swatch);
                    return (
                      <button
                        key={colorName}
                        type="button"
                        onClick={() => {
                          setSelectedColor(colorName);
                          setColorPrompt(false);
                        }}
                        className={`min-h-[42px] rounded-[var(--radius)] px-3.5 py-2 text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-2 cursor-pointer ${
                          active
                            ? 'border-[var(--dark)] bg-[var(--dark)] text-[var(--white)]'
                            : colorPrompt
                            ? 'border-[var(--dark)] bg-[var(--beige)] text-[var(--text)]'
                            : 'border-[var(--border)] bg-[var(--white)] text-[var(--text)] hover:border-[var(--dark)]'
                        }`}
                      >
                        {swatch && (
                          <span
                            className={`h-3.5 w-3.5 rounded-full shrink-0 border ${
                              active ? 'border-white/70' : light ? 'border-[var(--border)]' : 'border-black/15'
                            }`}
                            style={{ backgroundColor: swatch }}
                            aria-hidden="true"
                          />
                        )}
                        <span>{colorName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Any Extra Product Options */}
            {activeDressOptions.extraOptions.map((opt) => {
              const selectedVal = extraSelections[opt.name] || '';
              const showExtraPrompt = Boolean(extraPrompts[opt.name]);
              return (
                <div key={opt.name} className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="uppercase tracking-[0.14em] text-[var(--text-muted)]">
                      Select {opt.name}{selectedVal ? ` · ${selectedVal}` : ''}
                    </span>
                    {showExtraPrompt && (
                      <span className="text-[var(--text)] font-medium underline">Please select {opt.name.toLowerCase()}</span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {opt.values.map((val) => {
                      const active = selectedVal === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() => {
                            setExtraSelections((prev) => ({ ...prev, [opt.name]: val }));
                            setExtraPrompts((prev) => ({ ...prev, [opt.name]: false }));
                          }}
                          className={`min-w-[50px] min-h-[42px] rounded-[var(--radius)] px-3.5 py-2 text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            active
                              ? 'border-[var(--dark)] bg-[var(--dark)] text-[var(--white)]'
                              : showExtraPrompt
                              ? 'border-[var(--dark)] bg-[var(--beige)] text-[var(--text)]'
                              : 'border-[var(--border)] bg-[var(--white)] text-[var(--text)] hover:border-[var(--dark)]'
                          }`}
                        >
                          {val}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {/* Direct Action Buttons: compact Buy Now + Add to Cart side by side, WhatsApp underneath */}
            <div className="border-t border-[var(--border)] pt-4 space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={buyAnimPhase !== 'idle'}
                  onClick={handleBuyNow}
                  className="w-full min-h-[46px] rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--dark)] px-3 py-3 text-[11px] sm:text-xs font-semibold uppercase tracking-[0.12em] text-[var(--white)] hover:bg-[#2a2a2a] hover:border-[#2a2a2a] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {buyAnimPhase !== 'idle' ? 'Packing...' : 'Buy Now'}
                </button>

                <button
                  type="button"
                  disabled={buyAnimPhase !== 'idle'}
                  onClick={async () => {
                    if (!validateDressOptions()) return;
                    const d = activeDress;
                    const chosenSize = selectedSize;
                    const chosenColor = selectedColor;
                    const chosenExtras = { ...extraSelections };
                    const summary = buildVariantSummary(
                      chosenSize,
                      chosenColor,
                      chosenExtras,
                      activeDressOptions.isFootwearSizing
                    );
                    await commitDressToCartRef.current(d, chosenSize, chosenColor, chosenExtras);
                    const sid = guestSessionId || `guest_${Date.now()}`;
                    const effectivePrice =
                      d.salePrice != null && d.salePrice > 0 && d.salePrice < d.price ? Number(d.salePrice) : Number(d.price);
                    apiFetch('/api/cart/sync', {
                      method: 'POST',
                      body: JSON.stringify({
                        session_id: sid,
                        subtotal: effectivePrice,
                        items: [{ title: d.name, variant_title: summary, price: effectivePrice, quantity: 1, image: d.frontImage }],
                      }),
                    }).catch(() => {});
                    showToast(`${d.name}${summary !== 'Standard' ? ` (${summary})` : ''} added to cart`, 'success');
                    setDetailsOpen(false);
                  }}
                  className="w-full min-h-[46px] rounded-[var(--radius)] inline-flex items-center justify-center gap-1.5 border border-[var(--dark)] bg-transparent px-3 py-3 text-[11px] sm:text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text)] hover:bg-[var(--off-white)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                  <span>Add to Cart</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (!validateDressOptions()) return;
                  openWhatsappTab(buildWhatsappUrl(activeDress, selectedSize, selectedColor, extraSelections));
                }}
                className="w-full min-h-[46px] rounded-[var(--radius)] inline-flex items-center justify-center gap-2 border border-[var(--dark)] bg-transparent px-6 py-3 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text)] hover:bg-[var(--off-white)] transition-colors cursor-pointer"
              >
                <MessageCircle className="h-4 w-4 text-[var(--dark)]" />
                <span>Order on WhatsApp</span>
              </button>
            </div>

            {/* Description (below action buttons) */}
            {activeDress.description && activeDress.description.trim() && (
              <p className="border-t border-[var(--border)] pt-4 text-xs leading-relaxed text-[var(--text-muted)]">
                {activeDress.description}
              </p>
            )}
          </>
        )}
      </DetailDrawerShell>

      {/* Dynamic Matte-Black Shopping Bag Animation Overlay (appears ONLY on Buy, rises from bottom-right) */}
      {buySnapshot && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[70]">
          {/* Soft realistic matte-black bag ground shadow extending slightly right */}
          <div
            ref={bagShadowRef}
            style={{
              position: 'absolute',
              zIndex: 0,
              opacity: 0,
              borderRadius: '9999px',
              background:
                'radial-gradient(ellipse 68% 90% at 38% 50%, rgba(0, 0, 0, 0.34) 0%, rgba(0, 0, 0, 0.14) 55%, transparent 82%)',
              filter: 'blur(6px)',
            }}
          />

          {/* Bag Back Panel + Dark Interior Cavity + Rear Rope Handle */}
          <div
            ref={boxBackRef}
            style={{
              position: 'absolute',
              width: `${BAG_DIMS[buySnapshot.tier].boxWidth}px`,
              height: `${BAG_DIMS[buySnapshot.tier].boxHeight + BAG_DIMS[buySnapshot.tier].mouthHeight}px`,
              zIndex: 1,
              opacity: 0,
              transformOrigin: 'bottom center',
            }}
          >
            {/* Curved Black Rope Handles (matching reference bag) */}
            <svg
              ref={handleRef}
              viewBox="0 0 120 56"
              style={{
                position: 'absolute',
                left: '50%',
                top: `-${Math.round(BAG_DIMS[buySnapshot.tier].boxHeight * 0.34)}px`,
                width: `${Math.round(BAG_DIMS[buySnapshot.tier].boxWidth * 0.56)}px`,
                height: `${Math.round(BAG_DIMS[buySnapshot.tier].boxHeight * 0.48)}px`,
                marginLeft: `-${Math.round(BAG_DIMS[buySnapshot.tier].boxWidth * 0.28)}px`,
                transformOrigin: 'bottom center',
              }}
              fill="none"
            >
              {/* Back handle loop */}
              <path
                d="M27 52 C29 6, 97 6, 99 52"
                stroke="#0F1012"
                strokeWidth="3.6"
                strokeLinecap="round"
              />
              {/* Front handle loop */}
              <path
                d="M21 54 C24 8, 92 8, 95 54"
                stroke="#1E1F23"
                strokeWidth="3.8"
                strokeLinecap="round"
              />
            </svg>

            {/* Top inner right gusset edge */}
            <div
              style={{
                position: 'absolute',
                top: '2px',
                left: `${BAG_DIMS[buySnapshot.tier].boxWidth - 1}px`,
                width: `${BAG_DIMS[buySnapshot.tier].sideWidth}px`,
                height: `${BAG_DIMS[buySnapshot.tier].mouthHeight + 2}px`,
                background: 'linear-gradient(180deg, #1E1F22 0%, #0D0E10 100%)',
                transformOrigin: 'bottom left',
                transform: 'skewY(-12deg)',
              }}
            />

            {/* Back dark matte interior cavity */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'linear-gradient(180deg, #101114 0%, #070709 100%)',
                border: '1px solid #2A2B30',
                borderRadius: '2px 2px 1px 1px',
              }}
            />
          </div>

          {/* Flying Unfolded Garment Layer — strictly between bag back & front panels (hanger/hook clipped off) */}
          <div ref={clipPocketRef} style={{ position: 'absolute', zIndex: 2 }}>
            <div ref={animItemRef} style={{ position: 'absolute', transformOrigin: '50% 24%', opacity: 0 }}>
              <div className="h-full w-full" style={{ filter: buySnapshot.tier === 'mobile' ? DRESS_DROP_SHADOW_MOBILE : DRESS_DROP_SHADOW }}>
                <img
                  src={buySnapshot.dress.frontImage}
                  alt=""
                  width={cardWidth}
                  height={cardHeight}
                  loading="lazy"
                  decoding="async"
                  draggable={false}
                  style={{ clipPath: 'inset(13.15% 0 0 0)' }}
                  className="h-full w-full object-contain select-none"
                />
              </div>
            </div>
          </div>

          {/* Bag Front Panel + 3D Side Gusset + Rope Grommets + KD Branding */}
          <div
            ref={boxFrontRef}
            style={{
              position: 'absolute',
              width: `${BAG_DIMS[buySnapshot.tier].boxWidth}px`,
              height: `${BAG_DIMS[buySnapshot.tier].boxHeight}px`,
              zIndex: 3,
              opacity: 0,
              transformOrigin: 'bottom center',
              background: 'linear-gradient(168deg, #35363B 0%, #232428 54%, #17181B 100%)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderTopColor: 'rgba(255, 255, 255, 0.14)',
              borderRadius: '2px 2px 1px 1px',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08)',
            }}
          >
            {/* 3D Side Gusset (matching reference matte-black bag) */}
            <div
              style={{
                position: 'absolute',
                top: '-1px',
                bottom: '-1px',
                left: '100%',
                width: `${BAG_DIMS[buySnapshot.tier].sideWidth}px`,
                background: 'linear-gradient(90deg, #1B1C20 0%, #0E0F11 48%, #25262B 100%)',
                borderTop: '1px solid rgba(255,255,255,0.08)',
                borderRight: '1px solid rgba(0,0,0,0.45)',
                borderBottom: '1px solid #0A0A0C',
                transformOrigin: 'bottom left',
                transform: 'skewY(-12deg)',
                borderRadius: '0 2px 1px 0',
              }}
            >
              {/* Subtle vertical gusset fold crease */}
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: '48%',
                  width: '1px',
                  backgroundColor: 'rgba(0, 0, 0, 0.65)',
                }}
              />
            </div>

            {/* Front rope attachment grommets */}
            <div
              style={{
                position: 'absolute',
                top: '10px',
                left: '26%',
                width: '6px',
                height: '6px',
                borderRadius: '9999px',
                backgroundColor: '#0A0A0C',
                boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.12)',
              }}
            />
            <div
              style={{
                position: 'absolute',
                top: '10px',
                right: '26%',
                width: '6px',
                height: '6px',
                borderRadius: '9999px',
                backgroundColor: '#0A0A0C',
                boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.12)',
              }}
            />

            {/* Clean minimal brand mark on the matte-black bag */}
            <div className="h-full w-full flex flex-col items-center justify-center px-3 text-center select-none pt-1">
              <span
                style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}
                className="text-[22px] sm:text-[26px] font-normal tracking-[0.12em] text-white/95 leading-none"
              >
                KD
              </span>
              <span className="mt-1.5 text-[7px] sm:text-[8px] font-medium uppercase tracking-[0.24em] text-white/65">
                Outfits By KD
              </span>
            </div>
          </div>
        </div>
      )}

      {/* In-Page Shopify-Style Checkout & Billing Dashboard */}
      <ShopifyCheckoutModal
        open={Boolean(checkoutItem)}
        item={checkoutItem}
        onClose={() => setCheckoutItem(null)}
      />
    </section>
  );
}
