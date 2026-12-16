import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, MessageCircle, Package, RotateCcw, RotateCw, ShoppingBag, Truck } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatMoney } from '../../utils/format';
import { DetailDrawerShell } from '../showcase/DetailDrawerShell';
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
type DetailsView = 'side' | 'front' | 'back';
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

const DRESS_DROP_SHADOW = 'drop-shadow(0 16px 22px rgba(0,0,0,0.58))';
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
const GRAIN_SVG_URI = `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='1'/%3E%3C/svg%3E")`;

const BAG_DIMS = {
  mobile: { boxWidth: 116, boxHeight: 82, sideWidth: 15, mouthHeight: 14 },
  tablet: { boxWidth: 148, boxHeight: 102, sideWidth: 20, mouthHeight: 18 },
  desktop: { boxWidth: 148, boxHeight: 102, sideWidth: 20, mouthHeight: 18 },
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
  return s;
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
  dress: ShowcaseDress;
  size: string;
  waUrl: string;
  tier: ViewportTier;
  startRect: { left: number; top: number; width: number; height: number };
  reducedMotion: boolean;
}

const SHOWCASE_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedShowcasePayload: { dresses: ShowcaseDress[]; defaultCenterIndex?: number; fetchedAt: number } | null = null;

export function CollectionShowcase({
  dresses: dressesProp,
  defaultCenterIndex,
  embedded = false,
  previewMode = false,
}: CollectionShowcaseProps) {
  const { settings, currency, addToCart, cartCount } = useStore();

  const [liveDresses, setLiveDresses] = useState<ShowcaseDress[]>(
    () => dressesProp || cachedShowcasePayload?.dresses || []
  );
  const [loading, setLoading] = useState<boolean>(
    () => dressesProp === undefined && !cachedShowcasePayload
  );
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

  // Track which front images are permitted to load (deferred after side images or prioritized on hover)
  const [readyFrontIds, setReadyFrontIds] = useState<Record<string, boolean>>({});
  const sideLoadedCountRef = useRef(0);
  const frontQueueStartedRef = useRef(false);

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
  const [detailsView, setDetailsView] = useState<DetailsView>('front');
  const [viewerFailed, setViewerFailed] = useState(false);
  const [selectedSize, setSelectedSize] = useState('');
  const [sizePrompt, setSizePrompt] = useState(false);
  const [buyAnimPhase, setBuyAnimPhase] = useState<BuyAnimPhase>('idle');
  const [bagConfirmText, setBagConfirmText] = useState('');
  const [pendingWaUrl, setPendingWaUrl] = useState('');
  const [buyingDressId, setBuyingDressId] = useState<string | null>(null);
  const [buyingSlotKey, setBuyingSlotKey] = useState<string | null>(null);
  const [removedFromHanger, setRemovedFromHanger] = useState(false);
  const [buySnapshot, setBuySnapshot] = useState<BuySnapshot | null>(null);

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
    } else {
      setLoading(true);
      setLoadError(false);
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
          setLiveDresses(list);
          if (centerIdx !== undefined) {
            setSelectedIndex(Math.max(0, Math.min(centerIdx, list.length - 1)));
          }
        } else {
          const seedList = SEED_SHOWCASE_DRESSES.slice(0, 7);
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

  // Sequenced preload: side images load first; front/back images load 2 at a time after idle
  const startFrontQueue = useCallback(() => {
    if (typeof window === 'undefined' || frontQueueStartedRef.current || dresses.length === 0) return;
    if ((navigator as any)?.connection?.saveData) return;
    frontQueueStartedRef.current = true;

    const ordered = [...dresses].sort(
      (a, b) =>
        Math.abs(dresses.indexOf(a) - computedInitialIdx) -
        Math.abs(dresses.indexOf(b) - computedInitialIdx)
    );

    let idx = 0;
    const loadNextBatch = () => {
      if (idx >= ordered.length) {
        // Finally warm the empty hanger asset
        const emptyImg = new Image();
        emptyImg.decoding = 'async';
        emptyImg.src = EMPTY_HANGER_URL;
        return;
      }
      const batch = ordered.slice(idx, idx + 2);
      idx += 2;
      let pending = batch.length;
      const done = () => {
        pending -= 1;
        if (pending <= 0) {
          const w = window as any;
          if (typeof w.requestIdleCallback === 'function') {
            w.requestIdleCallback(loadNextBatch, { timeout: 1200 });
          } else {
            window.setTimeout(loadNextBatch, 250);
          }
        }
      };

      batch.forEach((d) => {
        const src = d.frontImage;
        if (!src) {
          done();
          return;
        }
        const img = new Image();
        img.referrerPolicy = 'no-referrer';
        img.decoding = 'async';
        img.onload = () => {
          setReadyFrontIds((prev) => (prev[d.id] ? prev : { ...prev, [d.id]: true }));
          done();
        };
        img.onerror = done;
        img.src = src;
      });
    };

    const w = window as any;
    if (typeof w.requestIdleCallback === 'function') {
      w.requestIdleCallback(loadNextBatch, { timeout: 1000 });
    } else {
      window.setTimeout(loadNextBatch, 300);
    }
  }, [dresses, computedInitialIdx]);

  // Fallback timer so front images still queue even if side images are cached or slow
  useEffect(() => {
    if (typeof window === 'undefined' || dresses.length === 0) return;
    sideLoadedCountRef.current = 0;
    frontQueueStartedRef.current = false;
    const w = window as any;
    let timer = 0;
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(() => startFrontQueue(), { timeout: 1500 });
      return () => w.cancelIdleCallback?.(id);
    }
    timer = window.setTimeout(() => startFrontQueue(), 600);
    return () => window.clearTimeout(timer);
  }, [dresses, startFrontQueue]);

  // Immediately prioritize front image when a dress is hovered or selected on touch
  useEffect(() => {
    if (hoveredDressIdx === null) return;
    const d = dresses[hoveredDressIdx];
    if (!d) return;
    setReadyFrontIds((prev) => (prev[d.id] ? prev : { ...prev, [d.id]: true }));
  }, [hoveredDressIdx, dresses]);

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
          if (!cancelled) colorCacheRef.current.set(d.id, hex);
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
  const stageRef = useRef<HTMLDivElement | null>(null);
  const slotRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const outerRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const innerRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const sideFaceRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const frontFaceRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const bagAnchorRef = useRef<HTMLDivElement | null>(null);

  const turnStatesRef = useRef<Record<string, TurnState>>({});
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

  const renderFrame = useCallback((now: number): boolean => {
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

      const scaleFactor = 1 + (HOVER_SCALE - 1) * e;
      const tiltDeg = slopeDeg * (1 - 0.65 * e);

      const slotEl = slotRefs.current[key];
      if (slotEl) {
        const tx = centerX - cw / 2;
        const ty = ropeY - hOffY;
        slotEl.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${scaleFactor.toFixed(4)}) rotate(${tiltDeg.toFixed(2)}deg)`;

        const isBuyingSlot = phase !== 'idle' && (buySlotKey ? key === buySlotKey : slot.dress.id === buyId);
        const isTop = isBuyingSlot || key === activeTurnKey || (st?.p ?? 0) > 0.05;
        slotEl.style.zIndex = isBuyingSlot ? '55' : isTop ? '40' : '10';
      }

      const innerEl = innerRefs.current[key];
      const sideFaceEl = sideFaceRefs.current[key];
      const frontFaceEl = frontFaceRefs.current[key];
      if (innerEl && sideFaceEl && frontFaceEl) {
        const p = st?.p ?? 0;
        if (reduced) {
          innerEl.style.transform = 'rotateY(0deg)';
          sideFaceEl.style.visibility = p < 0.5 ? 'visible' : 'hidden';
          frontFaceEl.style.visibility = p < 0.5 ? 'hidden' : 'visible';
        } else if (p < 0.5) {
          const deg = p * 180;
          innerEl.style.transform = `rotateY(${deg.toFixed(3)}deg)`;
          sideFaceEl.style.visibility = 'visible';
          frontFaceEl.style.visibility = 'hidden';
        } else {
          const deg = -(1 - p) * 180;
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

      const keepTurning = renderFrame(now);
      if (p.mode !== 'idle' || keepTurning) {
        p.rafId = window.requestAnimationFrame(tick);
      } else {
        p.rafId = null;
      }
    };

    sp.rafId = window.requestAnimationFrame(tick);
  }, [renderFrame]);

  useEffect(() => {
    return () => {
      if (physRef.current.rafId !== null) {
        window.cancelAnimationFrame(physRef.current.rafId);
        physRef.current.rafId = null;
      }
    };
  }, []);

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
    setDetailsView('front');
    setViewerFailed(false);
    setDetailsOpen(true);
  };

  const activeDress = useMemo(() => dresses[selectedIndex] || dresses[0] || null, [dresses, selectedIndex]);

  // Details panel drag rotation
  const detailsRotatorRef = useRef<HTMLDivElement | null>(null);
  const detailsDragRef = useRef({
    active: false,
    dragging: false,
    pointerId: null as number | null,
    startX: 0,
    startAngle: 0,
    currentAngle: 0,
  });

  useEffect(() => {
    if (!detailsOpen) return;
    const angle = detailsView === 'back' ? 180 : detailsView === 'side' ? -18 : 0;
    detailsDragRef.current.currentAngle = angle;
    const el = detailsRotatorRef.current;
    if (el) {
      el.style.transition = prefersReducedMotion
        ? 'none'
        : 'transform 550ms cubic-bezier(0.42, 0, 0.58, 1)';
      el.style.transform = `rotateY(${angle}deg)`;
    }
  }, [detailsOpen, detailsView, activeDress?.id, prefersReducedMotion]);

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

  // Buy-to-bag animation refs
  const bagShadowRef = useRef<HTMLDivElement | null>(null);
  const itemShadowRef = useRef<HTMLDivElement | null>(null);
  const boxBackRef = useRef<HTMLDivElement | null>(null);
  const boxFrontRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<SVGSVGElement | null>(null);
  const clipPocketRef = useRef<HTMLDivElement | null>(null);
  const animItemRef = useRef<HTMLDivElement | null>(null);
  const foldHalfYRef = useRef<HTMLDivElement | null>(null);
  const foldQuarterXRef = useRef<HTMLDivElement | null>(null);
  const backFlapRef = useRef<HTMLDivElement | null>(null);
  const frontFlapRef = useRef<HTMLDivElement | null>(null);
  const tapeRef = useRef<HTMLDivElement | null>(null);
  const packedBadgeRef = useRef<HTMLDivElement | null>(null);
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

    const bagAnchor = bagAnchorRef.current;
    const bagShadow = bagShadowRef.current;
    const itemShadow = itemShadowRef.current;
    const boxBack = boxBackRef.current;
    const boxFront = boxFrontRef.current;
    const handleEl = handleRef.current;
    const clipPocket = clipPocketRef.current;
    const itemEl = animItemRef.current;
    const foldHalfY = foldHalfYRef.current;
    const foldQuarterX = foldQuarterXRef.current;
    const backFlap = backFlapRef.current;
    const frontFlap = frontFlapRef.current;
    const tape = tapeRef.current;
    const packedBadge = packedBadgeRef.current;

    if (
      !bagAnchor ||
      !bagShadow ||
      !itemShadow ||
      !boxBack ||
      !boxFront ||
      !handleEl ||
      !clipPocket ||
      !itemEl ||
      !foldHalfY ||
      !foldQuarterX ||
      !backFlap ||
      !frontFlap ||
      !tape ||
      !packedBadge
    ) {
      return;
    }

    const bagDims = BAG_DIMS[buySnapshot.tier];
    const track = (a: Animation) => {
      buyAnimsRef.current.push(a);
      return a;
    };

    const rafId = window.requestAnimationFrame(() => {
      const bagRect = bagAnchor.getBoundingClientRect();
      const bagLeft = bagRect.left;
      const bagTop = bagRect.top;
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
      clipPocket.style.height = `${Math.round(bagTop + bagDims.boxHeight - 2)}px`;
      clipPocket.style.overflow = 'hidden';

      bagShadow.style.left = `${bagLeft - 8}px`;
      bagShadow.style.top = `${bagTop + bagDims.boxHeight - 9}px`;
      bagShadow.style.width = `${bagDims.boxWidth + 26}px`;
      bagShadow.style.height = '18px';

      const shadowW = Math.round(bagDims.boxWidth * 0.85);
      const shadowBaseX = startCenterX - shadowW / 2;
      const shadowBaseY = startTop + startH - 8;
      itemShadow.style.left = `${shadowBaseX}px`;
      itemShadow.style.top = `${shadowBaseY}px`;
      itemShadow.style.width = `${shadowW}px`;
      itemShadow.style.height = '14px';

      itemEl.style.left = `${startLeft}px`;
      itemEl.style.top = `${startTop}px`;
      itemEl.style.width = `${startW}px`;
      itemEl.style.height = `${startH}px`;
      itemEl.style.visibility = 'visible';
      itemEl.style.opacity = '0';
      itemEl.style.transform = 'translate3d(0px, 0px, 0) scale(1, 1)';

      foldHalfY.style.transform = 'scaleY(1)';
      foldQuarterX.style.transform = 'scaleX(1)';

      packedBadge.style.left = `${Math.max(8, bagCenterX - 58)}px`;
      packedBadge.style.top = `${Math.max(8, bagTop - bagDims.mouthHeight - 44)}px`;
      packedBadge.style.opacity = '0';
      packedBadge.style.transform = 'translate3d(0, 8px, 0) scale(0.85)';

      const completeCleanup = () => {
        resetBuyState();
        isAnimatingRef.current = false;
        hasCommittedCartRef.current = false;
        setBuySnapshot(null);
        setBuyingDressId(null);
        setBuyingSlotKey(null);
        setRemovedFromHanger(false);
        setBuyAnimPhase('idle');
        setBagConfirmText('');
        setPendingWaUrl('');
      };

      const commitOnce = () => {
        if (hasCommittedCartRef.current) return;
        hasCommittedCartRef.current = true;
        commitDressToCartRef.current(buySnapshot.dress, buySnapshot.size);
      };

      if (buySnapshot.reducedMotion) {
        setRemovedFromHanger(true);
        boxBack.style.opacity = '1';
        boxBack.style.transform = 'translate3d(0, 0px, 0)';
        boxFront.style.opacity = '1';
        boxFront.style.transform = 'translate3d(0, 0px, 0)';
        bagShadow.style.opacity = '0.85';
        itemShadow.style.opacity = '0';
        backFlap.style.transform = 'scaleY(1)';
        frontFlap.style.transform = 'scaleY(1)';
        tape.style.opacity = '1';
        itemEl.style.opacity = '1';
        track(itemEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-out', fill: 'forwards' }));

        const tHide = window.setTimeout(() => {
          itemEl.style.visibility = 'hidden';
          itemEl.style.opacity = '0';
          setBuyAnimPhase('packed');
          commitOnce();
          track(
            packedBadge.animate(
              [
                { opacity: 0, transform: 'translate3d(0, 6px, 0) scale(0.95)' },
                { opacity: 1, transform: 'translate3d(0, 0px, 0) scale(1)' },
              ],
              { duration: 240, easing: 'ease-out', fill: 'forwards' }
            )
          );
        }, 320);

        const tWa = window.setTimeout(() => openWhatsappTab(buySnapshot.waUrl), 900);
        const tReset = window.setTimeout(completeCleanup, 3200);
        buyTimersRef.current = [tHide, tWa, tReset];
        return;
      }

      // Direct one-piece motion: garment stays on its hanger at full size (NO shrink, NO fold)
      // and travels smoothly straight into the bag opening, disappearing inside before flaps close.
      const targetBagX = bagCenterX - startCenterX;
      const entryCenterY = bagTop - bagDims.mouthHeight - startH * 0.12;
      const entryTranslateY = entryCenterY - startCenterY;
      const dropCenterY = bagTop + bagDims.boxHeight * 0.78;
      const dropTranslateY = dropCenterY - startCenterY;
      const arcPeakX = targetBagX * 0.52;
      const arcPeakY = Math.min(-48, entryTranslateY * 0.35 - 40);

      boxBack.style.opacity = '1';
      boxBack.style.transform = 'translate3d(0px, 0px, 0)';
      boxFront.style.opacity = '1';
      boxFront.style.transform = 'translate3d(0px, 0px, 0)';
      bagShadow.style.opacity = '0.82';
      itemShadow.style.opacity = '0';
      backFlap.style.transform = 'scaleY(0)';
      frontFlap.style.transform = 'scaleY(0)';
      tape.style.opacity = '0';
      handleEl.style.transform = 'rotate(0deg)';
      itemEl.style.transformOrigin = '50% 8%';
      itemEl.style.willChange = 'transform, opacity';

      const tLeaveHanger = window.setTimeout(() => {
        setRemovedFromHanger(true);
        itemEl.style.opacity = '1';
      }, 40);

      // Single smooth continuous arc straight from rope directly into the bag opening
      const mainFlightAnim = track(
        itemEl.animate(
          [
            { offset: 0, opacity: 1, transform: 'translate3d(0px, 0px, 0)', easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
            { offset: 0.42, opacity: 1, transform: `translate3d(${Math.round(arcPeakX)}px, ${Math.round(arcPeakY)}px, 0)`, easing: 'ease-in-out' },
            { offset: 0.72, opacity: 1, transform: `translate3d(${Math.round(targetBagX)}px, ${Math.round(entryTranslateY)}px, 0)`, easing: 'cubic-bezier(0.32, 0, 0.67, 0)' },
            { offset: 0.92, opacity: 0.92, transform: `translate3d(${Math.round(targetBagX)}px, ${Math.round(dropTranslateY)}px, 0)`, easing: 'ease-in' },
            { offset: 1, opacity: 0, transform: `translate3d(${Math.round(targetBagX)}px, ${Math.round(dropTranslateY + 24)}px, 0)` },
          ],
          { delay: 40, duration: 1180, fill: 'forwards' }
        )
      );

      track(
        itemShadow.animate(
          [
            { offset: 0, opacity: 0.22, transform: 'translate3d(0px, 0px, 0)' },
            { offset: 0.55, opacity: 0.12, transform: `translate3d(${Math.round(arcPeakX)}px, ${Math.round((bagTop + bagDims.boxHeight - shadowBaseY) * 0.5)}px, 0)` },
            { offset: 0.85, opacity: 0.18, transform: `translate3d(${Math.round(targetBagX)}px, ${Math.round(bagTop + bagDims.boxHeight - shadowBaseY)}px, 0)` },
            { offset: 1, opacity: 0, transform: `translate3d(${Math.round(targetBagX)}px, ${Math.round(bagTop + bagDims.boxHeight - shadowBaseY)}px, 0)` },
          ],
          { delay: 40, duration: 1180, easing: 'ease-out', fill: 'forwards' }
        )
      );

      mainFlightAnim.onfinish = () => {
        itemEl.style.opacity = '0';
        itemEl.style.visibility = 'hidden';
        itemEl.style.willChange = '';
      };

      // Close flaps & seal once garment is inside
      track(backFlap.animate([{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], { delay: 1180, duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }));
      track(frontFlap.animate([{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], { delay: 1180, duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }));
      track(tape.animate([{ opacity: 0 }, { opacity: 1 }], { delay: 1400, duration: 180, easing: 'ease-out', fill: 'forwards' }));

      // Single satisfying bag bounce
      const bounceKeyframes: Keyframe[] = [
        { offset: 0, transform: 'translate3d(0, 0px, 0) scale(1, 1)', easing: 'ease-out' },
        { offset: 0.38, transform: 'translate3d(0, -7px, 0) scale(0.98, 1.03)', easing: 'ease-in' },
        { offset: 0.72, transform: 'translate3d(0, 2px, 0) scale(1.02, 0.98)', easing: 'ease-out' },
        { offset: 1, transform: 'translate3d(0, 0px, 0) scale(1, 1)' },
      ];
      track(boxBack.animate(bounceKeyframes, { delay: 1320, duration: 380, fill: 'forwards' }));
      track(boxFront.animate(bounceKeyframes, { delay: 1320, duration: 380, fill: 'forwards' }));
      track(
        handleEl.animate(
          [
            { offset: 0, transform: 'rotate(0deg)', easing: 'ease-out' },
            { offset: 0.35, transform: 'rotate(-5deg)', easing: 'ease-in-out' },
            { offset: 0.7, transform: 'rotate(3deg)', easing: 'ease-in-out' },
            { offset: 1, transform: 'rotate(0deg)' },
          ],
          { delay: 1320, duration: 420, fill: 'forwards' }
        )
      );
      track(
        bagShadow.animate(
          [
            { offset: 0, opacity: 0.82, transform: 'scale(1)' },
            { offset: 0.4, opacity: 0.55, transform: 'scale(0.9)' },
            { offset: 1, opacity: 0.82, transform: 'scale(1)' },
          ],
          { delay: 1320, duration: 380, easing: 'ease-out', fill: 'forwards' }
        )
      );

      const tPacked = window.setTimeout(() => {
        setBuyAnimPhase('packed');
        commitOnce();
        track(
          packedBadge.animate(
            [
              { offset: 0, opacity: 0, transform: 'translate3d(0, 8px, 0) scale(0.85)', easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
              { offset: 1, opacity: 1, transform: 'translate3d(0, 0px, 0) scale(1)' },
            ],
            { duration: 260, fill: 'forwards' }
          )
        );
      }, 1580);

      const tWa = window.setTimeout(() => openWhatsappTab(buySnapshot.waUrl), 2100);
      const tReset = window.setTimeout(completeCleanup, 4200);
      buyTimersRef.current = [tLeaveHanger, tPacked, tWa, tReset];
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      resetBuyState();
      isAnimatingRef.current = false;
    };
  }, [buySnapshot, resetBuyState]);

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
    setSizePrompt(false);
    setHasInteracted(true);
    setBuyingDressId(activeDress.id);
    setBuyingSlotKey(slotKey);
    setRemovedFromHanger(false);
    setPendingWaUrl(waUrl);
    setBagConfirmText(`${activeDress.name} (${selectedSize}) packed`);
    setBuyAnimPhase('playing');
    setBuySnapshot({
      runId: Date.now(),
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
    ? 'relative w-full text-white select-none overflow-x-clip'
    : 'relative w-full text-white select-none overflow-x-clip min-h-[calc(100svh-112px)] flex flex-col justify-between';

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
        backgroundColor: '#0a0a0c',
        backgroundImage:
          'radial-gradient(ellipse 64% 58% at 50% 48%, rgba(194, 24, 91, 0.22) 0%, rgba(194, 24, 91, 0.06) 45%, transparent 74%), radial-gradient(ellipse 46% 42% at 8% 18%, rgba(255, 77, 141, 0.14) 0%, transparent 70%), radial-gradient(ellipse 48% 44% at 92% 82%, rgba(194, 24, 91, 0.16) 0%, transparent 72%)',
      }}
    >
      {/* Subtle dark vignette keeping edges deep obsidian */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          background:
            'radial-gradient(ellipse 92% 88% at 50% 50%, transparent 46%, rgba(4, 4, 6, 0.72) 100%)',
        }}
      />

      {/* Cross-fading color-reactive room glow layers (Layer 0 & Layer 1) */}
      {[0, 1].map((layerIdx) => {
        const color = glowLayers.colors[layerIdx as 0 | 1];
        const isOn = glowLayers.visible && glowLayers.activeSlot === layerIdx;
        return (
          <div
            key={layerIdx}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 will-change-[opacity]"
            style={{
              opacity: isOn ? 1 : 0,
              transition: glowTransitionStyle,
            }}
          >
            {/* Full-section gentle room wash */}
            <div
              className="absolute inset-0"
              style={{
                background: `radial-gradient(ellipse 85% 75% at 50% 52%, ${color}42 0%, ${color}1A 44%, transparent 76%)`,
              }}
            />
            {/* Large blurred radial light behind the center garment */}
            <div
              className="absolute left-1/2 top-[48%] -translate-x-1/2 -translate-y-1/2 h-[340px] w-[520px] max-w-[92vw] rounded-full blur-[78px]"
              style={{
                backgroundColor: color,
                opacity: 0.3,
              }}
            />
            {/* Soft colored floor reflection under the garments */}
            <div
              className="absolute inset-x-0 bottom-[6%] mx-auto h-[84px] w-[72%] max-w-[680px] rounded-full blur-[34px]"
              style={{
                background: `radial-gradient(ellipse at center, ${color}88 0%, ${color}24 55%, transparent 80%)`,
                opacity: 0.55,
              }}
            />
          </div>
        );
      })}

      {/* Fine film-grain texture at very low opacity */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1] opacity-[0.045] mix-blend-overlay"
        style={{ backgroundImage: GRAIN_SVG_URI, backgroundRepeat: 'repeat' }}
      />

      <div className="relative z-10 mx-auto w-full max-w-[1440px] px-4 md:px-[24px] pt-10 md:pt-12 pb-2 text-center">
        <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-white/60">
          Outfits By KD · Atelier Lineup
        </p>
        <h2 className="mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight text-white">
          Collection Showcase
        </h2>
        <p
          className={`mt-2 text-xs text-white/65 transition-opacity duration-500 ${
            hasInteracted ? 'opacity-65' : 'opacity-100'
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
            stroke="rgba(0, 0, 0, 0.45)"
            strokeWidth={4}
            transform="translate(0, 3)"
            strokeLinecap="round"
          />
          <path
            d={ropeSvgPath}
            fill="none"
            stroke="rgba(255, 255, 255, 0.45)"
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
                className="showcase-outer-3d relative h-full w-full cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70"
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
                          eager={Math.abs(dressIdx - computedInitialIdx) <= 1}
                          dropShadow={DRESS_DROP_SHADOW}
                          onImageLoad={() => {
                            sideLoadedCountRef.current += 1;
                            if (sideLoadedCountRef.current >= Math.min(3, dresses.length)) {
                              startFrontQueue();
                            }
                          }}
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
                          eager={hoveredDressIdx === dressIdx || touchActiveKey === slotKey}
                          shouldLoad={
                            Boolean(readyFrontIds[dress.id]) ||
                            hoveredDressIdx === dressIdx ||
                            touchActiveKey === slotKey
                          }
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

      {/* Active Dress Price */}
      {activeDress && (
        <div className="relative z-10 mx-auto w-full max-w-[1440px] px-4 md:px-[24px] pt-5 sm:pt-7 pb-10 sm:pb-12 flex justify-center pointer-events-none select-none">
          <div className="inline-flex items-baseline gap-2 tabular-nums">
            <span className="text-base sm:text-lg font-semibold text-white">
              {formatMoney(activeEffectivePrice, currency)}
            </span>
            {activeHasSale && (
              <span className="text-xs sm:text-sm text-white/55 line-through">
                {formatMoney(activeDress.price, currency)}
              </span>
            )}
          </div>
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
            {/* Interactive Side / Front / Back Viewer */}
              <div className="space-y-3">
                <div
                  className="showcase-outer-3d relative mx-auto w-full h-[230px] sm:h-[260px] max-w-[230px] cursor-grab active:cursor-grabbing select-none rounded-xl border border-[#F0F1F3] bg-[#FAFAF9] px-4 py-3"
                  style={{ touchAction: 'pan-y' }}
                  onPointerDown={(e) => {
                    detailsDragRef.current = {
                      active: true,
                      dragging: false,
                      pointerId: e.pointerId,
                      startX: e.clientX,
                      startAngle: detailsDragRef.current.currentAngle,
                      currentAngle: detailsDragRef.current.currentAngle,
                    };
                    if (detailsRotatorRef.current) detailsRotatorRef.current.style.transition = 'none';
                    try {
                      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                  }}
                  onPointerMove={(e) => {
                    const dd = detailsDragRef.current;
                    if (!dd.active || dd.pointerId !== e.pointerId) return;
                    const dx = e.clientX - dd.startX;
                    if (!dd.dragging && Math.abs(dx) < 4) return;
                    dd.dragging = true;
                    const nextAngle = dd.startAngle + dx * 0.9;
                    dd.currentAngle = nextAngle;
                    if (detailsRotatorRef.current) {
                      detailsRotatorRef.current.style.transform = `rotateY(${nextAngle.toFixed(2)}deg)`;
                    }
                  }}
                  onPointerUp={(e) => {
                    const dd = detailsDragRef.current;
                    if (!dd.active || dd.pointerId !== e.pointerId) return;
                    dd.active = false;
                    try {
                      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                    if (!dd.dragging) {
                      setDetailsView((v) => (v === 'side' ? 'front' : v === 'front' ? 'back' : 'side'));
                      return;
                    }
                    dd.dragging = false;
                    const normalized = ((dd.currentAngle % 360) + 360) % 360;
                    const showBack = normalized > 90 && normalized < 270;
                    const snapAngle = showBack ? 180 : detailsView === 'side' ? -18 : 0;
                    dd.currentAngle = snapAngle;
                    if (detailsRotatorRef.current) {
                      detailsRotatorRef.current.style.transition = prefersReducedMotion
                        ? 'none'
                        : 'transform 500ms cubic-bezier(0.42, 0, 0.58, 1)';
                      detailsRotatorRef.current.style.transform = `rotateY(${snapAngle}deg)`;
                    }
                    setDetailsView(showBack ? 'back' : detailsView === 'side' ? 'side' : 'front');
                  }}
                >
                  {viewerFailed ? (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-center">
                      <Package className="h-7 w-7 text-[#9CA3AF]" strokeWidth={1.5} />
                      <span className="text-xs text-[#6B7280]">{activeDress.name}</span>
                    </div>
                  ) : (
                    <div ref={detailsRotatorRef} className="showcase-details-inner-3d relative h-full w-full">
                      <div className="showcase-face showcase-face-front flex items-center justify-center">
                        <img
                          src={
                            detailsView === 'side'
                              ? activeDress.sideImage || activeDress.frontImage
                              : activeDress.frontImage
                          }
                          alt={`${activeDress.name} ${detailsView}`}
                          draggable={false}
                          referrerPolicy="no-referrer"
                          onError={() => setViewerFailed(true)}
                          style={{ filter: DETAILS_VIEWER_SHADOW }}
                          className="h-full w-full object-contain select-none pointer-events-none"
                        />
                      </div>
                      <div className="showcase-face showcase-face-back flex items-center justify-center">
                        <img
                          src={activeDress.backImage || activeDress.frontImage}
                          alt={`${activeDress.name} back`}
                          draggable={false}
                          referrerPolicy="no-referrer"
                          style={{ filter: DETAILS_VIEWER_SHADOW }}
                          className="h-full w-full object-contain select-none pointer-events-none"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-center gap-2">
                  {(['side', 'front', 'back'] as DetailsView[]).map((view) => (
                    <button
                      key={view}
                      type="button"
                      onClick={() => {
                        setViewerFailed(false);
                        setDetailsView(view);
                      }}
                      className={`min-h-[44px] rounded-lg px-4 py-2 text-xs font-semibold uppercase tracking-[0.12em] border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        detailsView === view
                          ? 'border-[#1F2937] bg-[#1F2937] text-white'
                          : 'border-[#E8E8E8] bg-white text-[#1F2937] hover:border-[#1F2937]'
                      }`}
                    >
                      {view}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setDetailsView((v) => (v === 'side' ? 'front' : v === 'front' ? 'back' : 'side'))}
                    aria-label="Cycle garment angle"
                    className="min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center border border-[#E8E8E8] bg-white text-[#1F2937] hover:border-[#1F2937] transition-colors cursor-pointer"
                  >
                    <RotateCw className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Price & Fabric */}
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
                {activeDress.fabric && <span className="text-xs text-[#6B7280]">{activeDress.fabric}</span>}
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

              <p className="text-sm leading-relaxed text-[#4B5563]">{activeDress.description}</p>

              {/* Delivery & Return Notes */}
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E8E8E8] bg-[#FAFAF8] px-4 py-3 text-xs">
                <div className="flex items-start gap-2">
                  <Truck className="h-4 w-4 shrink-0 text-[#1F2937] mt-0.5" strokeWidth={1.6} />
                  <div>
                    <p className="font-semibold text-[#1F2937]">Delivery</p>
                    <p className="text-[#6B7280]">3-5 working days</p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <RotateCcw className="h-4 w-4 shrink-0 text-[#1F2937] mt-0.5" strokeWidth={1.6} />
                  <div>
                    <p className="font-semibold text-[#1F2937]">Returns</p>
                    <p className="text-[#6B7280]">7 days</p>
                  </div>
                </div>
              </div>

              {/* Kraft Bag Preview + Buy & WhatsApp */}
              <div className="border-t border-[#E8E8E8] pt-4 space-y-4">
                <div className="flex items-center justify-between gap-4 rounded-xl border border-[#E8E8E8] bg-[#FAFAF8] px-4 py-4">
                  <div className="relative flex items-end pl-1 pt-5 pb-1">
                    <div
                      ref={bagAnchorRef}
                      style={{ width: `${bagDims.boxWidth}px`, height: `${bagDims.boxHeight}px` }}
                      className="relative shrink-0"
                    >
                      <div
                        className="absolute inset-0 transition-opacity duration-150"
                        style={{ opacity: buyAnimPhase === 'playing' || buyAnimPhase === 'packed' ? 0 : 1 }}
                      >
                        <div
                          style={{
                            position: 'absolute',
                            left: 0,
                            top: `-${bagDims.mouthHeight}px`,
                            width: `${bagDims.boxWidth}px`,
                            height: `${bagDims.boxHeight + bagDims.mouthHeight}px`,
                            background: 'linear-gradient(180deg, #A48E6F 0%, #BFA988 38%, #CEBA9B 100%)',
                            border: '1.5px solid #A89373',
                            borderRadius: '3px',
                          }}
                        >
                          <svg
                            viewBox="0 0 100 40"
                            style={{
                              position: 'absolute',
                              left: '50%',
                              top: '-22px',
                              width: `${Math.round(bagDims.boxWidth * 0.56)}px`,
                              height: '30px',
                              marginLeft: `-${Math.round(bagDims.boxWidth * 0.28)}px`,
                            }}
                            fill="none"
                          >
                            <path d="M16 36 C18 7, 82 7, 84 36" stroke="#6B5A45" strokeWidth="4" strokeLinecap="round" />
                            <circle cx="16" cy="35" r="2.8" fill="#4B3E2F" />
                            <circle cx="84" cy="35" r="2.8" fill="#4B3E2F" />
                          </svg>
                          <div
                            style={{
                              position: 'absolute',
                              left: '4px',
                              right: '4px',
                              top: '2px',
                              height: `${bagDims.mouthHeight - 2}px`,
                              borderRadius: '50%',
                              background: 'linear-gradient(180deg, #8F7A5D 0%, #AD9777 100%)',
                              opacity: 0.72,
                            }}
                          />
                        </div>

                        <div
                          style={{
                            position: 'absolute',
                            inset: 0,
                            backgroundColor: '#F4EDE0',
                            backgroundImage: 'linear-gradient(165deg, #FAF6EE 0%, #F2E9D8 56%, #E8DCC6 100%)',
                            border: '1.5px solid #C2B092',
                            borderRadius: '3px',
                          }}
                        >
                          <div
                            style={{
                              position: 'absolute',
                              top: '-1.5px',
                              bottom: '-1.5px',
                              left: '100%',
                              width: `${bagDims.sideWidth}px`,
                              backgroundColor: '#D6C6AC',
                              backgroundImage: 'linear-gradient(180deg, #E2D4BC 0%, #CFC0A4 100%)',
                              border: '1.5px solid #B39E7C',
                              borderLeftWidth: '1px',
                              borderRadius: '0 3px 3px 0',
                              transformOrigin: 'bottom left',
                              transform: 'skewY(-18deg)',
                            }}
                          />
                          <div className="h-full w-full flex flex-col items-center justify-center px-2 text-center select-none">
                            <span
                              style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}
                              className="text-[24px] sm:text-[28px] font-normal tracking-[0.06em] text-[#1F2937] leading-none"
                            >
                              KD
                            </span>
                            <span className="mt-1 text-[8px] font-medium uppercase tracking-[0.2em] text-[#4B5563]">
                              Outfits By KD
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 min-w-0 space-y-1.5 text-right">
                    <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1F2937]">
                      <ShoppingBag className="h-4 w-4 text-[#1F2937]" />
                      <span className="tabular-nums">Bag ({cartCount})</span>
                    </div>
                    {buyAnimPhase === 'packed' && bagConfirmText ? (
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-[#15803D] inline-flex items-center justify-end gap-1">
                          <Check className="h-3.5 w-3.5 shrink-0" />
                          <span>{bagConfirmText}</span>
                        </p>
                        {pendingWaUrl && (
                          <div>
                            <a
                              href={pendingWaUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#15803D] hover:underline"
                            >
                              Continue on WhatsApp →
                            </a>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-[11px] text-[#6B7280] leading-snug">
                        {buyAnimPhase === 'playing'
                          ? 'Folding & packing your outfit...'
                          : 'Ready to pack into your boutique bag.'}
                      </p>
                    )}
                  </div>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={buyAnimPhase !== 'idle'}
                    onClick={handleBuyNow}
                    className="w-full min-h-[48px] rounded-lg border border-[#1F2937] bg-[#1F2937] px-6 py-3.5 text-xs font-semibold uppercase tracking-[0.16em] text-white hover:bg-[#374151] hover:border-[#374151] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    {buyAnimPhase !== 'idle' ? 'Packing...' : 'Buy Now'}
                  </button>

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
              </div>
          </>
        )}
      </DetailDrawerShell>

      {/* Flying Buy-to-Bag Overlay */}
      {buySnapshot && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[70]">
          <div
            ref={bagShadowRef}
            style={{ position: 'absolute', zIndex: 0, opacity: 0, borderRadius: '9999px', backgroundColor: 'rgba(31, 41, 55, 0.16)' }}
          />
          <div
            ref={itemShadowRef}
            style={{ position: 'absolute', zIndex: 0, opacity: 0, borderRadius: '9999px', backgroundColor: 'rgba(31, 41, 55, 0.14)' }}
          />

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
            <svg
              ref={handleRef}
              viewBox="0 0 100 40"
              style={{
                position: 'absolute',
                left: '50%',
                top: '-22px',
                width: `${Math.round(BAG_DIMS[buySnapshot.tier].boxWidth * 0.56)}px`,
                height: '30px',
                marginLeft: `-${Math.round(BAG_DIMS[buySnapshot.tier].boxWidth * 0.28)}px`,
                transformOrigin: 'bottom center',
              }}
              fill="none"
            >
              <path d="M16 36 C18 7, 82 7, 84 36" stroke="#6B5A45" strokeWidth="4" strokeLinecap="round" />
              <path d="M16 36 C18 7, 82 7, 84 36" stroke="#9E896D" strokeWidth="1.4" strokeDasharray="3 4" strokeLinecap="round" />
              <circle cx="16" cy="35" r="2.8" fill="#4B3E2F" />
              <circle cx="84" cy="35" r="2.8" fill="#4B3E2F" />
            </svg>
            <div
              style={{
                position: 'absolute',
                top: `${Math.round(BAG_DIMS[buySnapshot.tier].mouthHeight * 0.18)}px`,
                left: `${BAG_DIMS[buySnapshot.tier].boxWidth - 1}px`,
                width: `${BAG_DIMS[buySnapshot.tier].sideWidth}px`,
                height: `${BAG_DIMS[buySnapshot.tier].mouthHeight}px`,
                background: 'linear-gradient(180deg, #A99374 0%, #BEA887 100%)',
                borderTop: '1px solid #968061',
                borderRight: '1px solid #968061',
                transformOrigin: 'bottom left',
                transform: 'skewY(-18deg)',
                borderRadius: '0 3px 0 0',
              }}
            />
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'linear-gradient(180deg, #A48E6F 0%, #BFA988 38%, #CEBA9B 100%)',
                border: '1.5px solid #A89373',
                borderRadius: '3px',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: '4px',
                  right: '4px',
                  top: '2px',
                  height: `${BAG_DIMS[buySnapshot.tier].mouthHeight - 2}px`,
                  borderRadius: '50%',
                  background: 'linear-gradient(180deg, #8F7A5D 0%, #AD9777 100%)',
                  opacity: 0.72,
                }}
              />
            </div>
            <div
              ref={backFlapRef}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: `${Math.ceil(BAG_DIMS[buySnapshot.tier].mouthHeight / 2) + 1}px`,
                background: 'linear-gradient(180deg, #E8DEC9 0%, #DFD2B8 100%)',
                border: '1.5px solid #B39E7C',
                transformOrigin: 'top center',
                transform: 'scaleY(0)',
              }}
            />
          </div>

          <div ref={clipPocketRef} style={{ position: 'absolute', zIndex: 2 }}>
            <div ref={animItemRef} style={{ position: 'absolute', transformOrigin: 'center center', opacity: 0 }}>
              <div ref={foldHalfYRef} style={{ position: 'relative', width: '100%', height: '100%', transformOrigin: 'center center' }}>
                <div ref={foldQuarterXRef} style={{ position: 'relative', width: '100%', height: '100%', transformOrigin: 'center center' }}>
                  <img
                    src={buySnapshot.dress.frontImage}
                    alt=""
                    draggable={false}
                    style={{ filter: DRESS_DROP_SHADOW }}
                    className="h-full w-full object-contain select-none"
                  />
                </div>
              </div>
            </div>
          </div>

          <div
            ref={boxFrontRef}
            style={{
              position: 'absolute',
              width: `${BAG_DIMS[buySnapshot.tier].boxWidth}px`,
              height: `${BAG_DIMS[buySnapshot.tier].boxHeight}px`,
              zIndex: 3,
              opacity: 0,
              transformOrigin: 'bottom center',
              backgroundColor: '#F4EDE0',
              backgroundImage: 'linear-gradient(165deg, #FAF6EE 0%, #F2E9D8 56%, #E8DCC6 100%)',
              border: '1.5px solid #C2B092',
              borderRadius: '3px',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: '-1.5px',
                bottom: '-1.5px',
                left: '100%',
                width: `${BAG_DIMS[buySnapshot.tier].sideWidth}px`,
                backgroundColor: '#D6C6AC',
                backgroundImage: 'linear-gradient(180deg, #E2D4BC 0%, #CFC0A4 100%)',
                border: '1.5px solid #B39E7C',
                borderLeftWidth: '1px',
                borderRadius: '0 3px 3px 0',
                transformOrigin: 'bottom left',
                transform: 'skewY(-18deg)',
              }}
            />
            <div
              ref={frontFlapRef}
              style={{
                position: 'absolute',
                left: '-1.5px',
                right: '-1.5px',
                top: `-${Math.ceil(BAG_DIMS[buySnapshot.tier].mouthHeight / 2) + 1}px`,
                height: `${Math.ceil(BAG_DIMS[buySnapshot.tier].mouthHeight / 2) + 1}px`,
                background: 'linear-gradient(180deg, #F3EBDC 0%, #E9DEC9 100%)',
                border: '1.5px solid #C2B092',
                transformOrigin: 'bottom center',
                transform: 'scaleY(0)',
              }}
            />
            <div
              ref={tapeRef}
              style={{
                position: 'absolute',
                left: '22%',
                right: '22%',
                top: `-${Math.ceil(BAG_DIMS[buySnapshot.tier].mouthHeight / 2) + 4}px`,
                height: '6px',
                backgroundColor: '#DDD0B5',
                border: '1px solid #BFA988',
                opacity: 0,
              }}
            />
            <div className="h-full w-full flex flex-col items-center justify-center px-3 text-center select-none">
              <span
                style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}
                className="text-[24px] sm:text-[28px] font-normal tracking-[0.06em] text-[#1F2937] leading-none"
              >
                KD
              </span>
              <span className="mt-1 text-[8px] font-medium uppercase tracking-[0.2em] text-[#4B5563]">
                Outfits By KD
              </span>
            </div>
          </div>

          <div
            ref={packedBadgeRef}
            style={{ position: 'absolute', zIndex: 4, opacity: 0 }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#15803D] bg-white px-3 py-1.5 text-xs font-semibold text-[#15803D] shadow-sm"
          >
            <Check className="h-3.5 w-3.5" />
            <span>Packed</span>
          </div>
        </div>
      )}
    </section>
  );
}
