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
import type { Product, ProductVariant, ShowcaseDress } from '../../types/store';

interface CollectionShowcaseProps {
  dresses?: ShowcaseDress[];
  defaultCenterIndex?: number;
  embedded?: boolean;
  previewMode?: boolean;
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

const CARD_WIDTH: Record<ViewportTier, number> = { mobile: 152, tablet: 176, desktop: 196 };
const STEP_X: Record<ViewportTier, number> = { mobile: 120, tablet: 136, desktop: 150 };
const PARTING_PX: Record<ViewportTier, number> = { mobile: 15, tablet: 16, desktop: 17 };

const ROPE_Y_EDGE = 16;
const ROPE_SAG_PX = 34;
const HOOK_TOP_RATIO = 14 / 800;
const HOVER_SCALE = 1.13;
const TURN_DURATION_MS = 580;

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
  waUrl: string;
  tier: ViewportTier;
  startRect: { left: number; top: number; width: number; height: number };
  reducedMotion: boolean;
}

const SHOWCASE_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedShowcasePayload: { dresses: ShowcaseDress[]; defaultCenterIndex?: number; fetchedAt: number } | null = null;

const INITIAL_SEED_DRESSES = SEED_SHOWCASE_DRESSES.slice(0, 7);

export function CollectionShowcase({
  dresses: dressesProp,
  defaultCenterIndex,
  embedded = false,
  previewMode = false,
}: CollectionShowcaseProps) {
  const { settings, currency, addToCart, showToast, guestSessionId } = useStore();

  const [liveDresses, setLiveDresses] = useState<ShowcaseDress[]>(
    () => dressesProp || cachedShowcasePayload?.dresses || INITIAL_SEED_DRESSES
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState(false);

  const dresses = useMemo<ShowcaseDress[]>(() => {
    const rawList = dressesProp !== undefined ? dressesProp : liveDresses;
    return rawList.map((d) => {
      const front = resolveAssetUrl(d.frontImage);
      const back = resolveAssetUrl(d.backImage, front);
      const side = resolveAssetUrl(d.sideImage, front);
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
        sizes: Array.isArray(d.sizes) && d.sizes.length > 0 ? d.sizes : ['S', 'M', 'L'],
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
  const [sizePrompt, setSizePrompt] = useState(false);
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

  // Load dresses from prefetch / cache / API when uncontrolled
  useEffect(() => {
    if (dressesProp !== undefined) {
      setLoading(false);
      setLoadError(false);
      return;
    }
    let cancelled = false;
    const isCacheFresh =
      cachedShowcasePayload &&
      cachedShowcasePayload.dresses.length > 0 &&
      Date.now() - cachedShowcasePayload.fetchedAt < SHOWCASE_CACHE_TTL_MS;

    if (cachedShowcasePayload && cachedShowcasePayload.dresses.length > 0) {
      setLiveDresses(cachedShowcasePayload.dresses);
      if (typeof cachedShowcasePayload.defaultCenterIndex === 'number') {
        setSelectedIndex(
          Math.max(0, Math.min(cachedShowcasePayload.defaultCenterIndex, cachedShowcasePayload.dresses.length - 1))
        );
      }
      setLoading(false);
      setLoadError(false);
      if (isCacheFresh) return;
    }

    (async () => {
      try {
        let data: any = null;
        const win = window as any;
        if (win.__OBKD_PREFETCH__?.showcase) {
          const p = win.__OBKD_PREFETCH__.showcase;
          win.__OBKD_PREFETCH__.showcase = null;
          data = await p;
        }
        if (!data) {
          const res = await fetch('/api/showcase');
          if (!res.ok) throw new Error('Failed to load showcase');
          data = await res.json();
        }
        if (cancelled) return;
        const list = Array.isArray(data?.dresses) ? data.dresses.slice(0, 7) : [];
        if (list.length > 0) {
          const centerIdx = typeof data?.defaultCenterIndex === 'number' ? data.defaultCenterIndex : undefined;
          cachedShowcasePayload = { dresses: list, defaultCenterIndex: centerIdx, fetchedAt: Date.now() };
          setLiveDresses((prev) => {
            const same =
              prev.length === list.length &&
              prev.every(
                (item, idx) =>
                  item.id === list[idx]?.id &&
                  resolveAssetUrl(item.sideImage, item.frontImage) ===
                    resolveAssetUrl(list[idx]?.sideImage, list[idx]?.frontImage) &&
                  resolveAssetUrl(item.frontImage) === resolveAssetUrl(list[idx]?.frontImage) &&
                  item.price === list[idx]?.price &&
                  item.salePrice === list[idx]?.salePrice
              );
            return same ? prev : list;
          });
          if (centerIdx !== undefined) {
            setSelectedIndex(Math.max(0, Math.min(centerIdx, list.length - 1)));
          }
        } else {
          const seedList = INITIAL_SEED_DRESSES;
          const seedCenter = seedList.findIndex((d) => d.isDefaultCenter);
          const idx = seedCenter >= 0 ? seedCenter : Math.min(3, Math.max(0, seedList.length - 1));
          cachedShowcasePayload = { dresses: seedList, defaultCenterIndex: idx, fetchedAt: Date.now() };
          setLiveDresses(seedList);
          setSelectedIndex(idx);
        }
      } catch {
        if (!cancelled) {
          const seedCenter = SEED_SHOWCASE_DRESSES.findIndex((d) => d.isDefaultCenter);
          const idx = seedCenter >= 0 ? seedCenter : Math.min(3, Math.max(0, SEED_SHOWCASE_DRESSES.length - 1));
          setLiveDresses(SEED_SHOWCASE_DRESSES);
          setSelectedIndex(idx);
          setLoadError(false);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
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
  const stepX = STEP_X[viewportTier];
  const hookOffsetY = Math.round(cardHeight * HOOK_TOP_RATIO);
  const stageHeight = cardHeight + 115;

  const isScrollable = total >= 2;
  const repeatCount = useMemo(() => {
    if (total < 2) return 1;
    const minLoopWidth = Math.max(stageWidth + cardWidth * 2, total * stepX);
    return Math.max(1, Math.ceil(minLoopWidth / Math.max(1, total * stepX)));
  }, [total, stageWidth, cardWidth, stepX]);

  const wheelSlots = useMemo(() => {
    if (total === 0) return [];
    const slots: Array<{ slotKey: string; dress: ShowcaseDress; dressIdx: number; slotIdx: number }> = [];
    for (let c = 0; c < repeatCount; c++) {
      for (let d = 0; d < total; d++) {
        const dress = dresses[d];
        const slotIdx = c * total + d;
        slots.push({ slotKey: `${dress.id}__s${slotIdx}`, dress, dressIdx: d, slotIdx });
      }
    }
    return slots;
  }, [dresses, total, repeatCount]);

  // Refs for direct 180-FPS DOM transforms (no React state per pointer move / frame)
  const showcaseRootRef = useRef<HTMLElement | null>(null);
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
    rackVelX: number;
    mode: 'idle' | 'drag' | 'inertia' | 'target';
    rafId: number | null;
    lastTime: number;
    initialized: boolean;
    samples: Array<{ t: number; x: number }>;
  }>({
    x: 0,
    targetX: 0,
    vel: 0,
    rackVelX: 0,
    mode: 'idle',
    rafId: null,
    lastTime: 0,
    initialized: false,
    samples: [],
  });

  const dragRef = useRef<{
    active: boolean;
    dragging: boolean;
    pointerId: number | null;
    startClientX: number;
    startClientY: number;
    startScrollX: number;
    captured: boolean;
  }>({
    active: false,
    dragging: false,
    pointerId: null,
    startClientX: 0,
    startClientY: 0,
    startScrollX: 0,
    captured: false,
  });

  const renderStateRef = useRef({
    wheelSlots,
    total,
    stageWidth,
    cardWidth,
    stepX,
    hookOffsetY,
    viewportTier,
    prefersReducedMotion,
    supportsHover,
    touchActiveKey,
    buyAnimPhase,
    buyingDressId,
    buyingSlotKey,
    isScrollable,
  });
  renderStateRef.current = {
    wheelSlots,
    total,
    stageWidth,
    cardWidth,
    stepX,
    hookOffsetY,
    viewportTier,
    prefersReducedMotion,
    supportsHover,
    touchActiveKey,
    buyAnimPhase,
    buyingDressId,
    buyingSlotKey,
    isScrollable,
  };

  const renderFrame = useCallback((now: number, dt = 0): boolean => {
    const {
      wheelSlots: slots,
      stageWidth: W,
      cardWidth: cw,
      stepX: sx,
      hookOffsetY: hOffY,
      viewportTier: tier,
      prefersReducedMotion: reduced,
      supportsHover: canHover,
      touchActiveKey: tKey,
      buyAnimPhase: phase,
      buyingDressId: buyId,
      buyingSlotKey: buySlotKey,
      isScrollable: scrollable,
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

    const activeTurnKey = canHover ? activeHoveredSlotRef.current : tKey;
    const activeTurnBoost = activeTurnKey ? easeInOutCubic(turnStatesRef.current[activeTurnKey]?.p ?? 0) : 0;

    const partPx = PARTING_PX[tier];
    const scrollX = physRef.current.x;
    const circumference = count * sx;

    let activeWrappedRel = 0;
    const wrappedRels = new Array<number>(count);
    let nearestDist = Infinity;
    let nearestDressIdx = 0;

    for (let i = 0; i < count; i++) {
      const slot = slots[i];
      let rel = 0;
      if (scrollable) {
        const rawRel = slot.slotIdx * sx + sx / 2 - scrollX - W / 2;
        rel = ((((rawRel % circumference) + circumference + circumference / 2) % circumference) - circumference / 2);
      }
      wrappedRels[i] = rel;
      if (slot.slotKey === activeTurnKey) {
        activeWrappedRel = rel;
      }
      const absDist = Math.abs(rel);
      if (absDist < nearestDist) {
        nearestDist = absDist;
        nearestDressIdx = slot.dressIdx;
      }
    }

    const tSec = now * 0.001;
    const rackVelX = physRef.current.rackVelX;

    for (let i = 0; i < count; i++) {
      const slot = slots[i];
      const key = slot.slotKey;
      const st = turnStatesRef.current[key];
      const e = easeInOutCubic(st?.p ?? 0);
      const wrappedRel = wrappedRels[i];

      let nudgeX = 0;
      if (activeTurnKey && key !== activeTurnKey && activeTurnBoost > 0.001) {
        const diff = wrappedRel - activeWrappedRel;
        if (Math.abs(diff) < W) {
          nudgeX = (diff < 0 ? -1 : 1) * partPx * activeTurnBoost;
        }
      }

      const centerX = W / 2 + wrappedRel + nudgeX;
      const u = Math.max(0, Math.min(1, centerX / W));
      const ropeY = ROPE_Y_EDGE + 4 * ROPE_SAG_PX * u * (1 - u);
      const slopeRad = Math.atan(((4 * ROPE_SAG_PX) / W) * (1 - 2 * u));
      const slopeDeg = slopeRad * (180 / Math.PI);

      // Speed-responsive sharp pendulum bend from the hook pivot with smooth damped recovery
      if (!swingStatesRef.current[key]) {
        swingStatesRef.current[key] = { angle: 0, vel: 0 };
      }
      const sw = swingStatesRef.current[key];
      if (reduced) {
        sw.angle = 0;
        sw.vel = 0;
      } else if (dt > 0) {
        const weightVar = 0.9 + (slot.dressIdx % 4) * 0.065;
        const targetBendDeg = Math.max(-30, Math.min(30, rackVelX * 0.026 * weightVar));
        const k = 128 * (0.92 + (slot.dressIdx % 3) * 0.08);
        const c = 13.2;
        const accel = (targetBendDeg - sw.angle) * k - sw.vel * c;
        sw.vel += accel * dt;
        sw.angle += sw.vel * dt;
        if (Math.abs(sw.angle) < 0.01 && Math.abs(sw.vel) < 0.04 && Math.abs(targetBendDeg) < 0.01) {
          sw.angle = 0;
          sw.vel = 0;
        } else {
          anyTurning = true;
        }
      }

      // Realistic sharp empty-hanger recoil when the garment lifts off
      const recoil = hangerRecoilRef.current;
      const isRecoiling = !reduced && recoil !== null && recoil.slotKey === key;
      let recoilSwingDeg = 0;
      let recoilHopY = 0;
      let recoilYawDeg = 0;
      if (isRecoiling && recoil) {
        const recoilT = Math.max(0, (now - recoil.startTime) * 0.001);
        if (recoilT < 2.35) {
          // Sharp initial whip + brisk multi-swing damped oscillation (light empty wood hanger)
          recoilSwingDeg = -28 * Math.exp(-2.15 * recoilT) * Math.sin(18.5 * recoilT);
          // Crisp upward pop as garment weight unloads from the wire hook
          recoilHopY = -7.5 * Math.exp(-7.2 * recoilT) * Math.cos(25 * recoilT);
          // Light organic Y-axis flutter around the chrome hook pivot
          recoilYawDeg = 18 * Math.exp(-2.3 * recoilT) * Math.sin(13.5 * recoilT);
          anyTurning = true;
        } else {
          hangerRecoilRef.current = null;
        }
      }

      // Soft, slow organic sway around each garment's hanging hook axis
      const swayPhase = slot.dressIdx * 1.17 + slot.slotIdx * 0.43;
      const idleSwingDeg = reduced || isRecoiling
        ? 0
        : (Math.sin(tSec * 0.78 + swayPhase) * 1.15 + Math.sin(tSec * 0.36 + swayPhase * 1.6) * 0.45) *
          (1 - 0.55 * e);
      const idleYawDeg = reduced
        ? 0
        : (Math.sin(tSec * 0.62 + swayPhase * 1.3) * 2.4 + Math.sin(tSec * 0.29 + swayPhase * 2.1) * 0.9) *
          (1 - e);
      const bendYawDeg = reduced ? 0 : sw.angle * 0.28 * (1 - e);

      const scaleFactor = 1 + (HOVER_SCALE - 1) * e;
      const tiltDeg = slopeDeg * (1 - 0.65 * e) + idleSwingDeg + sw.angle + recoilSwingDeg;

      const slotEl = slotRefs.current[key];
      if (slotEl) {
        const tx = centerX - cw / 2;
        const ty = ropeY - hOffY + recoilHopY;
        slotEl.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${scaleFactor.toFixed(4)}) rotate(${tiltDeg.toFixed(2)}deg)`;

        const isBuyingSlot = phase !== 'idle' && (buySlotKey ? key === buySlotKey : slot.dress.id === buyId);
        const isTop = isBuyingSlot || key === activeTurnKey || (st?.p ?? 0) > 0.05;
        slotEl.style.zIndex = isBuyingSlot ? '55' : isTop ? '40' : '10';
      }

      const innerEl = innerRefs.current[key];
      const sideFaceEl = sideFaceRefs.current[key];
      const frontFaceEl = frontFaceRefs.current[key];
      if (isRecoiling && innerEl) {
        innerEl.style.transform = `rotateY(${recoilYawDeg.toFixed(2)}deg)`;
      } else if (innerEl && sideFaceEl && frontFaceEl) {
        const p = st?.p ?? 0;
        if (reduced) {
          innerEl.style.transform = 'rotateY(0deg)';
          sideFaceEl.style.visibility = p < 0.5 ? 'visible' : 'hidden';
          frontFaceEl.style.visibility = p < 0.5 ? 'hidden' : 'visible';
        } else if (p < 0.5) {
          const deg = p * 180 + idleYawDeg + bendYawDeg;
          innerEl.style.transform = `rotateY(${deg.toFixed(3)}deg)`;
          sideFaceEl.style.visibility = 'visible';
          frontFaceEl.style.visibility = 'hidden';
        } else {
          const deg = -(1 - p) * 180 + idleYawDeg + bendYawDeg;
          innerEl.style.transform = `rotateY(${deg.toFixed(3)}deg)`;
          sideFaceEl.style.visibility = 'hidden';
          frontFaceEl.style.visibility = 'visible';
        }
      }
    }

    if (nearestDressIdx !== centerIdxRef.current) {
      centerIdxRef.current = nearestDressIdx;
      if (!activeHoveredSlotRef.current && !detailsOpenRef.current) {
        setSelectedIndex(nearestDressIdx);
      }
    }

    return anyTurning;
  }, []);

  const wakeRaf = useCallback(() => {
    const sp = physRef.current;
    if (sp.rafId !== null) return;
    sp.lastTime = performance.now();

    const tick = (now: number) => {
      const p = physRef.current;
      const { stepX: sx, stageWidth: W, prefersReducedMotion: reduced } = renderStateRef.current;
      const dt = Math.min(0.05, Math.max(0.001, (now - p.lastTime) / 1000));
      p.lastTime = now;

      const prevX = p.x;

      if (p.mode === 'drag') {
        const follow = reduced ? 1 : 1 - Math.exp(-52 * dt);
        p.x += (p.targetX - p.x) * follow;
      } else if (p.mode === 'inertia') {
        p.x += p.vel * dt;
        p.vel *= Math.exp(-2.35 * dt);
        if (Math.abs(p.vel) < 38) {
          const nearestStep = Math.round((p.x + W / 2 - sx / 2) / sx);
          p.targetX = nearestStep * sx + sx / 2 - W / 2;
          p.mode = 'target';
        }
      } else if (p.mode === 'target') {
        if (reduced) {
          p.x = p.targetX;
          p.vel = 0;
          p.mode = 'idle';
        } else {
          const diff = p.targetX - p.x;
          const accel = diff * 165 - p.vel * 25;
          p.vel += accel * dt;
          p.x += p.vel * dt;
          if (Math.abs(p.targetX - p.x) < 0.35 && Math.abs(p.vel) < 4) {
            p.x = p.targetX;
            p.vel = 0;
            p.mode = 'idle';
          }
        }
      }

      const rawRackVel = reduced ? 0 : Math.max(-2000, Math.min(2000, -(p.x - prevX) / dt));
      const velLerp = rawRackVel === 0 ? 1 - Math.exp(-22 * dt) : 1 - Math.exp(-34 * dt);
      p.rackVelX += (rawRackVel - p.rackVelX) * velLerp;
      if (Math.abs(p.rackVelX) < 0.5 && Math.abs(rawRackVel) < 0.5) p.rackVelX = 0;

      const keepTurning = renderFrame(now, dt);
      const keepSwaying = !reduced && inViewRef.current && !document.hidden;
      if (p.mode !== 'idle' || keepTurning || keepSwaying || p.rackVelX !== 0) {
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

  // Center initial dress cleanly
  const initialCenteredRef = useRef(false);
  useEffect(() => {
    if (total === 0 || stageWidth <= 0) return;
    if (!initialCenteredRef.current) {
      initialCenteredRef.current = true;
      const sp = physRef.current;
      const focusCenter = computedInitialIdx * stepX + stepX / 2;
      const initX = focusCenter - stageWidth / 2;
      sp.x = initX;
      sp.targetX = initX;
      sp.initialized = true;
    }
    renderFrame(performance.now());
  }, [total, stageWidth, stepX, computedInitialIdx, renderFrame, removedFromHanger, buyAnimPhase, repeatCount]);

  const slideByStep = useCallback(
    (steps: number) => {
      if (!isScrollable || buyAnimPhase !== 'idle' || total === 0) return;
      activeHoveredSlotRef.current = null;
      if (touchActiveKeyRef.current) {
        setItemTurnTarget(touchActiveKeyRef.current, 0);
        setTouchActiveKey(null);
      }
      const sp = physRef.current;
      const W = renderStateRef.current.stageWidth;
      const baseTarget = sp.mode === 'target' ? sp.targetX : sp.x;
      const currentStepIdx = Math.round((baseTarget + W / 2 - stepX / 2) / stepX);
      const nextStepIdx = currentStepIdx + steps;
      sp.targetX = nextStepIdx * stepX + stepX / 2 - W / 2;
      sp.mode = 'target';
      const nextDressIdx = ((nextStepIdx % total) + total) % total;
      centerIdxRef.current = nextDressIdx;
      setSelectedIndex(nextDressIdx);
      wakeRaf();
    },
    [isScrollable, buyAnimPhase, total, stepX, setItemTurnTarget, wakeRaf]
  );

  const goToDressIndex = useCallback(
    (targetIdx: number) => {
      if (!isScrollable || buyAnimPhase !== 'idle' || total === 0) return;
      const sp = physRef.current;
      const W = renderStateRef.current.stageWidth;
      const baseTarget = sp.mode === 'target' ? sp.targetX : sp.x;
      const currentStepIdx = Math.round((baseTarget + W / 2 - stepX / 2) / stepX);
      const currentDressIdx = ((currentStepIdx % total) + total) % total;
      let delta = targetIdx - currentDressIdx;
      if (delta > total / 2) delta -= total;
      if (delta < -total / 2) delta += total;
      if (delta === 0) {
        centerIdxRef.current = targetIdx;
        setSelectedIndex(targetIdx);
        return;
      }
      setHasInteracted(true);
      slideByStep(delta);
    },
    [isScrollable, buyAnimPhase, total, stepX, slideByStep]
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

  // Pointer drag + horizontal wheel handlers (infinite circular wheel)
  const handleWheel = (e: React.WheelEvent) => {
    if (!isScrollable || buyAnimPhase !== 'idle') return;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 2) {
      setHasInteracted(true);
      activeHoveredSlotRef.current = null;
      const sp = physRef.current;
      sp.x += e.deltaX;
      sp.targetX = sp.x;
      sp.mode = 'idle';
      wakeRaf();
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (buyAnimPhase !== 'idle' || !isScrollable) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-no-drag="true"]')) return;

    dragRef.current = {
      active: true,
      dragging: false,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startScrollX: physRef.current.x,
      captured: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;

    if (!drag.dragging) {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx) * 1.1) {
        drag.active = false;
        return;
      }
      if (Math.abs(dx) < 6) return;

      drag.dragging = true;
      didDragRef.current = true;
      setHasInteracted(true);
      activeHoveredSlotRef.current = null;
      if (touchActiveKeyRef.current) {
        setItemTurnTarget(touchActiveKeyRef.current, 0);
        setTouchActiveKey(null);
      }
      stageRef.current?.classList.add('is-dragging');
      if (!drag.captured) {
        try {
          stageRef.current?.setPointerCapture(e.pointerId);
          drag.captured = true;
        } catch {
          // ignore
        }
      }
      physRef.current.mode = 'drag';
      physRef.current.vel = 0;
      physRef.current.samples = [{ t: performance.now(), x: physRef.current.x }];
    }

    const nextX = drag.startScrollX - dx;
    const now = performance.now();
    const sp = physRef.current;
    sp.targetX = nextX;
    sp.samples.push({ t: now, x: nextX });
    while (sp.samples.length > 2 && now - sp.samples[0].t > 100) {
      sp.samples.shift();
    }
    wakeRaf();
  };

  const finishDrag = (e: React.PointerEvent, cancelled = false) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;
    drag.active = false;

    if (drag.captured) {
      try {
        stageRef.current?.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      drag.captured = false;
    }
    stageRef.current?.classList.remove('is-dragging');

    if (!drag.dragging) return;
    drag.dragging = false;

    const sp = physRef.current;
    const now = performance.now();
    const recent = sp.samples.filter((s) => now - s.t <= 100);
    let vel = 0;
    if (!cancelled && recent.length >= 2) {
      const first = recent[0];
      const last = recent[recent.length - 1];
      const dtSec = (last.t - first.t) / 1000;
      if (dtSec > 0.004) {
        vel = Math.max(-6500, Math.min(6500, (last.x - first.x) / dtSec));
      }
    }
    sp.samples = [];
    sp.vel = vel;

    if (prefersReducedMotion) {
      const nearestStep = Math.round((sp.x + stageWidth / 2 - stepX / 2) / stepX);
      const target = nearestStep * stepX + stepX / 2 - stageWidth / 2;
      sp.x = target;
      sp.targetX = target;
      sp.vel = 0;
      sp.mode = 'idle';
      renderFrame(now);
    } else if (!cancelled && Math.abs(vel) >= 55) {
      sp.mode = 'inertia';
      wakeRaf();
    } else {
      const nearestStep = Math.round((sp.x + stageWidth / 2 - stepX / 2) / stepX);
      sp.targetX = nearestStep * stepX + stepX / 2 - stageWidth / 2;
      sp.mode = 'target';
      wakeRaf();
    }

    window.setTimeout(() => {
      didDragRef.current = false;
    }, 60);
  };

  const handleOuterEnter = (slotKey: string, dressIdx: number, e: React.PointerEvent) => {
    if (!supportsHover || e.pointerType !== 'mouse' || buyAnimPhase !== 'idle') return;
    if (dragRef.current.dragging || physRef.current.mode === 'inertia') return;

    setHasInteracted(true);
    const prevKey = activeHoveredSlotRef.current;
    if (prevKey && prevKey !== slotKey) {
      setItemTurnTarget(prevKey, 0);
    }
    activeHoveredSlotRef.current = slotKey;
    setHoveredDressIdx(dressIdx);
    setSelectedIndex(dressIdx);
    setItemTurnTarget(slotKey, 1);
  };

  const handleOuterLeave = (slotKey: string, e: React.PointerEvent) => {
    if (!supportsHover || e.pointerType !== 'mouse') return;
    if (activeHoveredSlotRef.current === slotKey) {
      activeHoveredSlotRef.current = null;
      setHoveredDressIdx(null);
    }
    setItemTurnTarget(slotKey, 0);
  };

  const handleItemClick = (slotKey: string, dressIdx: number) => {
    if (buyAnimPhase !== 'idle') return;
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    setHasInteracted(true);

    if (!supportsHover && touchActiveKey !== slotKey) {
      if (touchActiveKey) setItemTurnTarget(touchActiveKey, 0);
      setTouchActiveKey(slotKey);
      setSelectedIndex(dressIdx);
      setItemTurnTarget(slotKey, 1);
      return;
    }

    setSelectedIndex(dressIdx);
    setSelectedSize('');
    setSizePrompt(false);
    setDetailsOpen(true);
  };

  const activeDress = useMemo(() => dresses[selectedIndex] || dresses[0] || null, [dresses, selectedIndex]);

  // WhatsApp & Cart helpers
  const whatsappNumber =
    (settings?.whatsapp_number || '923709317114').replace(/[^0-9]/g, '') || '923709317114';

  const buildWhatsappUrl = (dress: ShowcaseDress, sizeLabel: string) => {
    const activePrice = dress.salePrice ?? dress.price;
    const msg = `Assalam-o-Alaikum Outfits By KD, I would like to order "${dress.name}" (Size: ${sizeLabel}) — ${formatMoney(activePrice, currency)}.`;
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
    async (dress: ShowcaseDress, sizeLabel: string) => {
      try {
        let storeProducts = catalogCacheRef.current;
        if (!storeProducts && !previewMode) {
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

        if (matchedProduct && matchedProduct.variants.length > 0) {
          const matchedVariant =
            matchedProduct.variants.find(
              (v) =>
                (v.option1 && v.option1.toLowerCase() === sizeLabel.toLowerCase()) ||
                (v.option2 && v.option2.toLowerCase() === sizeLabel.toLowerCase())
            ) || matchedProduct.variants[0];
          await addToCart(matchedProduct, matchedVariant, 1, false);
          return;
        }

        const syntheticId = -hashDressKey(`${dress.id}-${sizeLabel}`);
        const activePrice = dress.salePrice ?? dress.price;
        const syntheticProduct: Product = {
          id: syntheticId,
          title: dress.name,
          slug: dress.id,
          description: dress.description,
          vendor: 'Outfits By KD',
          product_type: 'Showcase',
          tags: ['showcase'],
          status: 'active',
          is_featured: 1,
          is_new: 0,
          fabric: dress.fabric || '',
          back_image: dress.backImage,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          images: [{ id: syntheticId, product_id: syntheticId, url: dress.frontImage, alt_text: dress.name, position: 0 }],
          options: [{ id: syntheticId, product_id: syntheticId, name: 'Size', position: 0, values: dress.sizes }],
          variants: [],
        };
        const syntheticVariant: ProductVariant = {
          id: syntheticId,
          product_id: syntheticId,
          sku: `KD-${Math.abs(syntheticId)}`,
          price: activePrice,
          compare_at_price: dress.salePrice != null && dress.salePrice < dress.price ? dress.price : null,
          stock_quantity: 12,
          weight: 0.6,
          option1: sizeLabel,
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
        commitDressToCartRef.current(buySnapshot.dress, buySnapshot.size);
      };

      const buildExpressItem = (): ExpressCheckoutItem => {
        const d = buySnapshot.dress;
        const syntheticId = -hashDressKey(`${d.id}-${buySnapshot.size}`);
        const effectivePrice =
          d.salePrice != null && d.salePrice > 0 && d.salePrice < d.price ? Number(d.salePrice) : Number(d.price);
        return {
          product_id: syntheticId,
          variant_id: syntheticId,
          title: d.name,
          variant_title: `Size: ${buySnapshot.size}`,
          sku: `KD-${Math.abs(syntheticId)}`,
          price: effectivePrice,
          quantity: 1,
          image: d.frontImage,
          weight: 0.6,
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
    if (!selectedSize) {
      setSizePrompt(true);
      return;
    }

    const sp = physRef.current;
    const circumference = wheelSlots.length * stepX;
    let bestSlot = wheelSlots.find((s) => s.dress.id === activeDress.id) || wheelSlots[0];
    if (bestSlot && isScrollable && circumference > 0) {
      let bestAbs = Infinity;
      let bestRel = 0;
      for (const s of wheelSlots) {
        if (s.dress.id !== activeDress.id) continue;
        const rawRel = s.slotIdx * stepX + stepX / 2 - sp.x - stageWidth / 2;
        const rel = ((((rawRel % circumference) + circumference + circumference / 2) % circumference) - circumference / 2);
        if (Math.abs(rel) < bestAbs) {
          bestAbs = Math.abs(rel);
          bestRel = rel;
          bestSlot = s;
        }
      }
      sp.x = sp.x + bestRel;
      sp.targetX = sp.x;
      sp.vel = 0;
      sp.mode = 'idle';
    }

    const slotKey = bestSlot ? bestSlot.slotKey : activeDress.id;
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

    const waUrl = buildWhatsappUrl(activeDress, selectedSize);

    // Immediately close the details dashboard before the hanger/bag animation runs!
    setDetailsOpen(false);
    setSizePrompt(false);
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
      waUrl,
      tier: viewportTier,
      startRect,
      reducedMotion: prefersReducedMotion,
    });
  };

  const ropeSvgPath = useMemo(() => {
    const w = Math.max(320, stageWidth);
    const ctrlY = ROPE_Y_EDGE + 2 * ROPE_SAG_PX;
    return `M -24 ${ROPE_Y_EDGE} Q ${w / 2} ${ctrlY} ${w + 24} ${ROPE_Y_EDGE}`;
  }, [stageWidth]);

  if (loading) {
    return (
      <section
        aria-label="Collection Showcase loading"
        className="w-full bg-white text-[#1F2937] border-b border-[#E8E8E8] py-10 md:py-12"
      >
        <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] flex flex-col items-center gap-2 mb-6">
          <div className="h-3 w-36 rounded bg-[#F3F4F6] animate-pulse" />
          <div className="h-7 w-56 rounded bg-[#F3F4F6] animate-pulse" />
        </div>
        <div
          style={{ height: `${stageHeight}px` }}
          className="mx-auto max-w-[1440px] px-6 flex items-center justify-center gap-4 overflow-hidden"
        >
          {[0, 1, 2, 3, 4].map((sk) => (
            <div
              key={sk}
              style={{ width: `${Math.round(cardWidth * 0.78)}px`, height: `${Math.round(cardHeight * 0.72)}px` }}
              className="shrink-0 rounded-2xl bg-[#F3F4F6] animate-pulse"
            />
          ))}
        </div>
      </section>
    );
  }

  if (loadError || total === 0) {
    if (previewMode) {
      return (
        <div className="py-12 text-center text-xs text-[#6B7280] bg-white">
          Enable at least one active dress to preview the showcase.
        </div>
      );
    }
    return null;
  }

  const outerSectionClass = embedded
    ? 'relative w-full bg-white text-[#1F2937] border-b border-[#E8E8E8] select-none overflow-x-clip'
    : 'relative w-full bg-white text-[#1F2937] border-b border-[#E8E8E8] select-none overflow-x-clip min-h-[calc(100svh-112px)] flex flex-col justify-between';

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
      className={outerSectionClass}
      style={{
        backgroundColor: '#FFFFFF',
      }}
    >

      <div className="relative z-10 mx-auto w-full max-w-[1440px] px-4 md:px-[24px] pt-8 md:pt-10 pb-2 text-center">
        <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-[#6B7280]">
          Outfits By KD · Atelier Lineup
        </p>
        <h2 className="mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight text-[#1F2937]">
          Collection Showcase
        </h2>
        <p
          className={`mt-2 text-xs text-[#6B7280] transition-opacity duration-500 ${
            hasInteracted ? 'opacity-80' : 'opacity-100'
          }`}
        >
          {supportsHover
            ? 'Hover any piece to turn front · Click to view details'
            : 'Tap once to preview front · Tap again for details'}
        </p>
      </div>

      {/* Hanging Garment Rope Stage */}
      <div
        ref={stageRef}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishDrag(e, false)}
        onPointerCancel={(e) => finishDrag(e, true)}
        style={{ height: `${stageHeight}px` }}
        className="showcase-rack-stage relative z-10 w-full overflow-hidden touch-pan-y select-none"
      >
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[120px] w-full overflow-visible"
        >
          <path
            d={ropeSvgPath}
            fill="none"
            stroke="rgba(0, 0, 0, 0.10)"
            strokeWidth={4}
            transform="translate(0, 3)"
            strokeLinecap="round"
          />
          <path
            d={ropeSvgPath}
            fill="none"
            stroke="rgba(31, 41, 55, 0.42)"
            strokeWidth={1.75}
            strokeLinecap="round"
          />
        </svg>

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
              className="showcase-slot absolute"
            >
              <div
                ref={(el) => {
                  outerRefs.current[slotKey] = el;
                }}
                role="button"
                tabIndex={0}
                onPointerEnter={(e) => handleOuterEnter(slotKey, dressIdx, e)}
                onPointerLeave={(e) => handleOuterLeave(slotKey, e)}
                onClick={() => handleItemClick(slotKey, dressIdx)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleItemClick(slotKey, dressIdx);
                  }
                }}
                aria-label={`${dress.name} — view outfit details`}
                className="showcase-outer-3d relative h-full w-full cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F2937]/70"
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
                        draggable={false}
                        style={{ filter: DRESS_DROP_SHADOW }}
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
                          dropShadow={DRESS_DROP_SHADOW}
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
                          dropShadow={DRESS_DROP_SHADOW}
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
            <span className="text-base sm:text-lg font-semibold text-[#1F2937]">
              {formatMoney(activeEffectivePrice, currency)}
            </span>
            {activeHasSale && (
              <span className="text-xs sm:text-sm text-[#6B7280] line-through">
                {formatMoney(activeDress.price, currency)}
              </span>
            )}
          </div>

          {total > 1 && (
            <div className="flex flex-wrap items-center justify-center gap-2 max-w-full" data-no-drag="true">
              {dresses.map((d, idx) => (
                <button
                  key={d.id}
                  type="button"
                  aria-label={`View ${d.name}`}
                  onClick={() => goToDressIndex(idx)}
                  className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                    idx === selectedIndex
                      ? 'w-7 bg-[#1F2937]'
                      : 'w-2 bg-[#D1D5DB] hover:bg-[#6B7280]'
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
        eyebrow="Atelier Piece Details"
        title={activeDress?.name || ''}
        mobileMaxHeightClass={buyAnimPhase !== 'idle' ? 'max-h-[60dvh] md:max-h-full' : 'max-h-[86dvh] md:max-h-full'}
      >
        {activeDress && (
          <>
            {/* Front-only zoomable studio view */}
            <ZoomableFrontImage
              src={activeDress.frontImage}
              alt={activeDress.name}
              shadowFilter={DETAILS_VIEWER_SHADOW}
              containerClassName="h-[260px] sm:h-[300px] max-w-[300px]"
            />

            {/* Price */}
            <div className="flex items-baseline justify-between gap-4 border-b border-[#E8E8E8] pb-4">
              <div className="flex items-baseline gap-3 tabular-nums">
                <span className="text-2xl font-semibold text-[#1F2937]">
                  {formatMoney(activeEffectivePrice, currency)}
                </span>
                {activeHasSale && (
                  <span className="text-sm text-[#6B7280] line-through">
                    {formatMoney(activeDress.price, currency)}
                  </span>
                )}
              </div>
            </div>

            {/* Sizes */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="uppercase tracking-[0.14em] text-[#6B7280]">
                  Select Size {selectedSize ? `· ${selectedSize}` : ''}
                </span>
                {sizePrompt && <span className="text-[#DC2626] font-medium">Please select a size</span>}
              </div>
              <div className="flex flex-wrap gap-2">
                {activeDress.sizes.map((size) => {
                  const active = selectedSize === size;
                  return (
                    <button
                      key={size}
                      type="button"
                      onClick={() => {
                        setSelectedSize(size);
                        setSizePrompt(false);
                      }}
                      className={`min-w-[50px] min-h-[44px] rounded-lg px-3.5 py-2 text-xs font-semibold uppercase tracking-wider border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'border-[#1F2937] bg-[#1F2937] text-white'
                          : sizePrompt
                          ? 'border-[#DC2626] bg-white text-[#1F2937]'
                          : 'border-[#E8E8E8] bg-white text-[#1F2937] hover:border-[#1F2937]'
                      }`}
                    >
                      {size}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Direct Action Buttons: compact Buy Now + Add to Cart side by side, WhatsApp underneath */}
            <div className="border-t border-[#E8E8E8] pt-4 space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={buyAnimPhase !== 'idle'}
                  onClick={handleBuyNow}
                  className="w-full min-h-[46px] rounded-lg border border-[#1F2937] bg-[#1F2937] px-3 py-3 text-[11px] sm:text-xs font-semibold uppercase tracking-[0.12em] text-white hover:bg-[#374151] hover:border-[#374151] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {buyAnimPhase !== 'idle' ? 'Packing...' : 'Buy Now'}
                </button>

                <button
                  type="button"
                  disabled={buyAnimPhase !== 'idle'}
                  onClick={async () => {
                    if (!selectedSize) {
                      setSizePrompt(true);
                      return;
                    }
                    const d = activeDress;
                    const chosenSize = selectedSize;
                    await commitDressToCartRef.current(d, chosenSize);
                    const sid = guestSessionId || `guest_${Date.now()}`;
                    const effectivePrice =
                      d.salePrice != null && d.salePrice > 0 && d.salePrice < d.price ? Number(d.salePrice) : Number(d.price);
                    apiFetch('/api/cart/sync', {
                      method: 'POST',
                      body: JSON.stringify({
                        session_id: sid,
                        subtotal: effectivePrice,
                        items: [{ title: d.name, variant_title: chosenSize, price: effectivePrice, quantity: 1, image: d.frontImage }],
                      }),
                    }).catch(() => {});
                    showToast(`${d.name} (${chosenSize}) added to cart`, 'success');
                    setDetailsOpen(false);
                  }}
                  className="w-full min-h-[46px] rounded-lg inline-flex items-center justify-center gap-1.5 border border-[#1F2937] bg-white px-3 py-3 text-[11px] sm:text-xs font-semibold uppercase tracking-[0.12em] text-[#1F2937] hover:bg-[#F7F7F8] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                  <span>Add to Cart</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (!selectedSize) {
                    setSizePrompt(true);
                    return;
                  }
                  openWhatsappTab(buildWhatsappUrl(activeDress, selectedSize));
                }}
                className="w-full min-h-[46px] rounded-lg inline-flex items-center justify-center gap-2 border border-[#E8E8E8] bg-white px-6 py-3 text-xs font-semibold uppercase tracking-[0.14em] text-[#1F2937] hover:bg-[#F7F7F8] hover:border-[#D1D5DB] transition-colors cursor-pointer"
              >
                <MessageCircle className="h-4 w-4 text-[#15803D]" />
                <span>Order on WhatsApp</span>
              </button>
            </div>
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
              <div className="h-full w-full" style={{ filter: DRESS_DROP_SHADOW }}>
                <img
                  src={buySnapshot.dress.frontImage}
                  alt=""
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
