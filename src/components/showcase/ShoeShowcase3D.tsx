import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, ShoppingBag } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { apiFetch } from '../../utils/api';
import { formatMoney } from '../../utils/format';
import type { Product, ProductVariant, ShowcaseConfig } from '../../types/store';
import { DetailDrawerShell } from './DetailDrawerShell';
import { ZoomableFrontImage } from './ZoomableFrontImage';
import { ShopifyCheckoutModal, type ExpressCheckoutItem } from './ShopifyCheckoutModal';
import {
  BagDropAnimationOverlay,
  getBagDropTier,
  prefersReducedMotionNow,
  type BagDropSnapshot,
} from './BagDropAnimationOverlay';
import { isKnownTransparentCutoutUrl } from '../ui/DesignSystem';
import { buildImageSrcSet } from '../../utils/imageOptimize';
import type { ShoeItem } from './shoesData';
import {
  buildVariantSummary,
  findMatchingVariant,
  formatShowcaseSize,
  isLightSwatch,
  normalizeStringList,
  resolveColorSwatch,
  resolveShowcaseOptions,
} from './showcaseOptions';
import { useFullSectionReveal } from './useFullSectionReveal';
import {
  fetchShowcasePayload,
  getCachedShowcasePayload,
  invalidateShowcaseCache,
} from '../../utils/showcaseData';

type ViewportTier = 'mobile' | 'tablet' | 'desktop';

export interface ShoeShowcase3DProps {
  /** Array of showcase items with transparent PNG `image` URLs. When omitted, loads live items from /api/showcase. */
  shoes?: ShoeItem[];
  /** Eyebrow label above the heading. */
  eyebrow?: string;
  /** Section heading displayed above the floating showcase. */
  heading?: string;
  /** Optional subtitle line under the heading. */
  subtitle?: string;
  /** CSS background value. */
  background?: string;
  /** Show soft color-matched center glow pool under the active item. */
  showCenterGlow?: boolean;
  /** Render empty-state helper instead of null when inside admin preview. */
  previewMode?: boolean;
  /** Optional callback invoked when an item is added to cart. */
  onAddToCart?: (shoe: ShoeItem, size: string | number, color?: string) => void;
  /** Optional callback invoked when clicking View Details. */
  onViewDetails?: (shoe: ShoeItem) => void;
}

const DEFAULT_STUDIO_BG = '#FFFFFF';

const BASE_SHOE_SIZE: Record<ViewportTier, { w: number; h: number; spacing: number }> = {
  mobile: { w: 340, h: 296, spacing: 300 },
  tablet: { w: 420, h: 356, spacing: 325 },
  desktop: { w: 500, h: 420, spacing: 375 },
};

function getViewportTier(width: number): ViewportTier {
  if (width < 640) return 'mobile';
  if (width < 1024) return 'tablet';
  return 'desktop';
}

function hashShoeId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.max(1, Math.abs(h) % 900000);
}

function wrappedDelta(index: number, position: number, total: number): number {
  if (total <= 1) return 0;
  let d = (index - position) % total;
  if (d > total / 2) d -= total;
  if (d < -total / 2) d += total;
  return d;
}

const SHOE_DROP_SHADOW = [
  'drop-shadow(8px 16px 20px rgba(0, 0, 0, 0.16))',
  'drop-shadow(3px 7px 9px rgba(0, 0, 0, 0.10))',
  'drop-shadow(1px 2px 3px rgba(0, 0, 0, 0.06))',
].join(' ');
const SHOE_DROP_SHADOW_MOBILE = 'drop-shadow(0 8px 12px rgba(0, 0, 0, 0.14))';

const DEFAULT_SHOE_EYEBROW = 'Outfits By KD · Footwear Studio';
const DEFAULT_SHOE_HEADING = 'Footwear Collection';
const DEFAULT_SHOE_SUBTITLE = 'Drag, swipe or hover to inspect · Click the front pair for details';

function mapApiShoeToItem(row: any): ShoeItem {
  const options = Array.isArray(row.options) ? row.options : [];
  const variants = Array.isArray(row.variants) ? row.variants : [];
  const colors = normalizeStringList(row.colors);
  const rawSizes = normalizeStringList(row.sizes);
  const regularPrice = Number(row.price || 0);
  const rawSale =
    row.salePrice !== null && row.salePrice !== undefined && Number(row.salePrice) > 0 && Number(row.salePrice) < regularPrice
      ? Number(row.salePrice)
      : null;
  const rawFinish = String(row.fabric || '').toLowerCase();
  const materialFinish: ShoeItem['materialFinish'] = rawFinish.includes('suede')
    ? 'suede'
    : rawFinish.includes('knit') || rawFinish.includes('mesh')
      ? 'knit'
      : 'leather';
  return {
    id: String(row.id || ''),
    productId: row.productId ? Number(row.productId) : null,
    productType: String(row.productType || ''),
    name: String(row.name || row.title || 'Showcase Item'),
    tagline: String(row.fabric || ''),
    fabric: String(row.fabric || ''),
    description: String(row.description || ''),
    price: regularPrice,
    salePrice: rawSale,
    modelUrl: '',
    color: '#1F2937',
    image: String(row.frontImage || row.image || ''),
    sizes: rawSizes,
    colors,
    options,
    variants,
    accentColor: '#1F2937',
    materialFinish,
  };
}

export function ShoeShowcase3D({
  shoes: shoesProp,
  eyebrow,
  heading,
  subtitle,
  background = DEFAULT_STUDIO_BG,
  showCenterGlow = true,
  previewMode = false,
  onAddToCart,
  onViewDetails,
}: ShoeShowcase3DProps) {
  const { addToCart, currency, settings, showToast, guestSessionId } = useStore();
  const initialShared = shoesProp === undefined ? getCachedShowcasePayload() : null;
  const [liveShoes, setLiveShoes] = useState<ShoeItem[]>(() =>
    initialShared ? initialShared.shoes.map(mapApiShoeToItem) : []
  );
  const [liveConfig, setLiveConfig] = useState<Partial<ShowcaseConfig>>(
    () => initialShared?.config ?? {}
  );
  const [loaded, setLoaded] = useState<boolean>(shoesProp !== undefined || initialShared !== null);

  useEffect(() => {
    if (shoesProp !== undefined) {
      setLoaded(true);
      return;
    }
    let cancelled = false;
    const loadShoes = async (forceFresh: boolean) => {
      try {
        const data = await fetchShowcasePayload({ forceFresh, usePrefetch: !forceFresh });
        if (cancelled) return;
        if (data) {
          setLiveShoes(data.shoes.map(mapApiShoeToItem));
          setLiveConfig(data.config || {});
        }
      } catch {
        if (!cancelled && !getCachedShowcasePayload()) setLiveShoes([]);
      } finally {
        if (!cancelled) setLoaded(true);
      }
    };
    loadShoes(false);
    const onUpdated = () => {
      invalidateShowcaseCache();
      loadShoes(true);
    };
    window.addEventListener('obkd:showcase-updated', onUpdated);
    window.addEventListener('obkd:catalog-updated', onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener('obkd:showcase-updated', onUpdated);
      window.removeEventListener('obkd:catalog-updated', onUpdated);
    };
  }, [shoesProp]);

  const shoes = shoesProp !== undefined ? shoesProp : liveShoes;
  const total = shoes.length;
  const resolvedEyebrow = eyebrow !== undefined ? eyebrow : (liveConfig.shoeEyebrow || DEFAULT_SHOE_EYEBROW);
  const resolvedHeading = (heading !== undefined ? heading : liveConfig.shoeHeading) || DEFAULT_SHOE_HEADING;
  const resolvedSubtitle = subtitle !== undefined ? subtitle : (liveConfig.shoeSubtitle || DEFAULT_SHOE_SUBTITLE);

  const [tier, setTier] = useState<ViewportTier>(() =>
    typeof window === 'undefined' ? 'desktop' : getViewportTier(window.innerWidth)
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedSize, setSelectedSize] = useState<string>('');
  const [selectedColor, setSelectedColor] = useState<string>('');
  const [extraSelections, setExtraSelections] = useState<Record<string, string>>({});
  const [sizePrompt, setSizePrompt] = useState(false);
  const [colorPrompt, setColorPrompt] = useState(false);
  const [extraPrompts, setExtraPrompts] = useState<Record<string, boolean>>({});
  const [buyingShoeId, setBuyingShoeId] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [checkoutItem, setCheckoutItem] = useState<ExpressCheckoutItem | null>(null);
  const [bagSnapshot, setBagSnapshot] = useState<BagDropSnapshot | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window === 'undefined' ? false : window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  // Refs for smooth 60fps continuous carousel & 2.5D floating transforms
  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);
  const floatRefs = useRef<Array<HTMLDivElement | null>>([]);
  const shadowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const tiltRefs = useRef<Array<HTMLDivElement | null>>([]);
  const glowRef = useRef<HTMLDivElement | null>(null);

  const inViewRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);
  const wakeRafRef = useRef<() => void>(() => {});
  const itemStyleCacheRef = useRef<Array<{ vis: string; z: string; pe: string; filter: string }>>([]);
  const hasEnteredRef = useRef<boolean>(Boolean(previewMode));
  const entranceStartAtRef = useRef<number | null>(null);
  const entranceSettledAtRef = useRef<number | null>(null);
  const entranceSettledRef = useRef<boolean>(Boolean(previewMode));
  const renderNowRef = useRef<() => void>(() => {});
  const positionRef = useRef(0);
  const targetRef = useRef(0);
  const velocityRef = useRef(0);
  const activeIdxRef = useRef(0);
  const modeRef = useRef<'idle' | 'drag' | 'inertia' | 'settle'>('idle');
  const didDragRef = useRef(false);
  const hoveredIdxRef = useRef<number | null>(null);
  const hoverTiltRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{
    active: boolean;
    dragging: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    startPos: number;
    lastX: number;
    lastTime: number;
    captured: boolean;
  }>({
    active: false,
    dragging: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    startPos: 0,
    lastX: 0,
    lastTime: 0,
    captured: false,
  });

  const activeShoe = shoes[activeIndex] || shoes[0];

  const [stageWidth, setStageWidth] = useState<number>(() =>
    typeof window === 'undefined' ? 1280 : window.innerWidth
  );
  const {
    hasEntered,
    settled: entranceSettled,
    enterCycle,
    forceSettle: forceRevealSettle,
  } = useFullSectionReveal(sectionRef, {
    immediate: previewMode,
    disabled: prefersReducedMotion,
    settleMs: 2500,
    readyKey: `${loaded}-${total}`,
    replay: true,
    fullRatio: 0.35,
    fullCoverage: 0.45,
    useFallback: true,
    startDelayMs: 0,
    resetWhenOutOfUnobstructedView: true,
    resetRatio: 0.06,
  });

  const forceSettle = useCallback(() => {
    forceRevealSettle();
    hasEnteredRef.current = true;
    entranceStartAtRef.current = null;
    if (!entranceSettledRef.current) {
      entranceSettledRef.current = true;
      entranceSettledAtRef.current = performance.now();
    }
    renderNowRef.current();
    wakeRafRef.current();
  }, [forceRevealSettle]);

  useEffect(() => {
    hasEnteredRef.current = hasEntered;
    if (hasEntered && !entranceSettled) {
      entranceSettledRef.current = false;
      entranceSettledAtRef.current = null;
      entranceStartAtRef.current = performance.now();
      itemStyleCacheRef.current = [];
      renderNowRef.current();
      wakeRafRef.current();
    } else if (!hasEntered) {
      entranceStartAtRef.current = null;
      entranceSettledRef.current = false;
      entranceSettledAtRef.current = null;
      itemStyleCacheRef.current = [];
      renderNowRef.current();
    }
  }, [hasEntered, entranceSettled, enterCycle]);

  useEffect(() => {
    entranceSettledRef.current = entranceSettled;
    if (entranceSettled) {
      entranceStartAtRef.current = null;
      if (entranceSettledAtRef.current === null) {
        entranceSettledAtRef.current = performance.now();
      }
      renderNowRef.current();
      wakeRafRef.current();
    } else {
      entranceSettledAtRef.current = null;
    }
  }, [entranceSettled]);

  // Measure actual stage width so outer images never clip left or right
  useEffect(() => {
    const el = stageRef.current;
    const measure = () => {
      const nextW = el?.clientWidth || window.innerWidth;
      if (nextW > 0) setStageWidth(nextW);
    };
    measure();
    if (el && typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure, { passive: true });
    return () => window.removeEventListener('resize', measure);
  }, [loaded, total]);

  useEffect(() => {
    const onResize = () => setTier(getViewportTier(window.innerWidth));
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onReduced = () => setPrefersReducedMotion(mq.matches);
    window.addEventListener('resize', onResize, { passive: true });
    mq.addEventListener?.('change', onReduced);
    return () => {
      window.removeEventListener('resize', onResize);
      mq.removeEventListener?.('change', onReduced);
    };
  }, []);

  // Preload all shoe cutouts immediately so the carousel opens with zero delay
  useEffect(() => {
    if (typeof window === 'undefined' || shoes.length === 0) return;
    const imgs: HTMLImageElement[] = [];
    shoes.forEach((s) => {
      if (!s.image) return;
      const img = new Image();
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.src = s.image;
      imgs.push(img);
    });
    return () => {
      imgs.length = 0;
    };
  }, [shoes]);

  const activeOptions = useMemo(
    () =>
      activeShoe
        ? resolveShowcaseOptions({
            sizes: activeShoe.sizes,
            colors: activeShoe.colors,
            options: activeShoe.options,
            productType: activeShoe.productType,
            name: activeShoe.name,
            fabric: activeShoe.fabric || activeShoe.tagline,
          })
        : { sizes: [], colors: [], extraOptions: [], isFootwearSizing: false },
    [activeShoe]
  );

  // Reset selections when switching items so customers explicitly pick their size, color & options
  useEffect(() => {
    setSelectedSize('');
    setSelectedColor('');
    setExtraSelections({});
    setSizePrompt(false);
    setColorPrompt(false);
    setExtraPrompts({});
  }, [activeShoe?.id]);

  const validateShoeOptions = () => {
    const needSize = activeOptions.sizes.length > 0 && !selectedSize;
    const needColor = activeOptions.colors.length > 0 && !selectedColor;
    const missingExtras: Record<string, boolean> = {};
    let hasMissingExtra = false;
    for (const opt of activeOptions.extraOptions) {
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
      for (const opt of activeOptions.extraOptions) {
        if (missingExtras[opt.name]) missing.push(opt.name.toLowerCase());
      }
      showToast(`Please select ${missing.join(' and ')} first`, 'error');
      return false;
    }
    return true;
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

  // Track viewport visibility to pause/resume rAF loop cleanly offscreen
  useEffect(() => {
    const el = sectionRef.current;
    const onVisibility = () => {
      if (!document.hidden && inViewRef.current) {
        wakeRafRef.current();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    if (!el || typeof IntersectionObserver === 'undefined') {
      inViewRef.current = true;
      wakeRafRef.current();
      return () => document.removeEventListener('visibilitychange', onVisibility);
    }
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((e) => e.isIntersecting);
        inViewRef.current = visible;
        if (visible && !document.hidden) {
          wakeRafRef.current();
        }
      },
      { rootMargin: '120px 0px' }
    );
    io.observe(el);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      io.disconnect();
    };
  }, []);

  // Responsive carousel geometry: mathematically guarantees visible outer images never clip left or right
  const layout = useMemo(() => {
    const W = Math.max(300, stageWidth || (typeof window === 'undefined' ? 1280 : window.innerWidth));
    const base = BASE_SHOE_SIZE[tier];
    const aspect = base.h / base.w;
    if (tier === 'mobile') {
      const w = Math.min(base.w, Math.max(200, W - 40));
      const h = Math.round(w * aspect);
      return {
        shoeW: w,
        shoeH: h,
        spacing: Math.max(W + 40, w + 60),
        maxVisibleSide: 0,
      };
    }
    const maxVisibleSide = W >= 900 ? 2 : 1;
    const outerScale = maxVisibleSide === 2 ? 0.56 : 0.72;
    const sidePad = 24;
    const maxAllowedW = Math.floor((W - sidePad * 2) / (outerScale + (maxVisibleSide === 2 ? 1.35 : 0.95)));
    const w = Math.min(base.w, Math.max(260, maxAllowedW));
    const h = Math.round(w * aspect);
    const outerHalf = (w * outerScale) / 2;
    const maxSafeSpacing = (W / 2 - sidePad - outerHalf) / maxVisibleSide;
    const spacing = Math.min(base.spacing, Math.max(120, maxSafeSpacing));
    return {
      shoeW: w,
      shoeH: h,
      spacing,
      maxVisibleSide,
    };
  }, [stageWidth, tier]);

  // Wakeable 60fps rAF loop for carousel arc, sine levitation, contact shadow & glow
  useEffect(() => {
    if (total === 0) return;
    let lastNow = performance.now();
    const { spacing, maxVisibleSide } = layout;

    const renderOnce = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      if (modeRef.current === 'inertia') {
        positionRef.current += velocityRef.current * dt;
        velocityRef.current *= Math.exp(-5.8 * dt);
        if (Math.abs(velocityRef.current) < 0.18) {
          targetRef.current = Math.round(positionRef.current);
          modeRef.current = 'settle';
        }
      } else if (modeRef.current === 'settle') {
        const diff = targetRef.current - positionRef.current;
        const step = prefersReducedMotion ? 1 : 1 - Math.exp(-5.5 * dt);
        positionRef.current += diff * step;
        if (Math.abs(diff) < 0.002) {
          positionRef.current = targetRef.current;
          modeRef.current = 'idle';
        }
      }

      const pos = positionRef.current;
      const normalizedNearest = ((Math.round(pos) % total) + total) % total;
      if (normalizedNearest !== activeIdxRef.current) {
        activeIdxRef.current = normalizedNearest;
        setActiveIndex(normalizedNearest);
      }

      const tSec = now * 0.001;

      // Keep items completely steady (zero dip/bounce) until the rise entrance finishes, and skip continuous idle bob on mobile
      const bobRamp =
        tier === 'mobile' ||
        prefersReducedMotion ||
        !entranceSettledRef.current ||
        entranceSettledAtRef.current === null
          ? 0
          : Math.min(1, Math.max(0, (now - entranceSettledAtRef.current) / 900));

      for (let i = 0; i < total; i++) {
        const itemEl = itemRefs.current[i];
        if (!itemEl) continue;

        const rel = wrappedDelta(i, pos, total);
        const absRel = Math.abs(rel);

        const targetX = rel * spacing;
        const targetArcY = Math.pow(Math.min(absRel, 2.5), 1.38) * (tier === 'mobile' ? 14 : 22);
        const targetScale =
          tier === 'mobile'
            ? Math.max(0.72, 1 - absRel * 0.24)
            : Math.max(0.56, 1 - absRel * 0.22);
        const targetOpacity =
          maxVisibleSide === 0
            ? absRel <= 0.15
              ? 1
              : Math.max(0, 1 - (absRel - 0.15) / 0.55)
            : maxVisibleSide === 1
              ? absRel <= 1
                ? 1 - absRel * 0.16
                : Math.max(0, 0.84 * (1 - (absRel - 1) / 0.4))
              : absRel <= 2
                ? 1 - absRel * 0.16
                : Math.max(0, 0.68 * (1 - (absRel - 2) / 0.38));
        const targetRotY = Math.max(-24, Math.min(24, -rel * 11));

        const nextVis = targetOpacity <= 0.01 ? 'hidden' : 'visible';
        const nextZ = String(Math.round(50 - absRel * 12));
        const nextPe = targetOpacity > 0.25 ? 'auto' : 'none';
        const isFrontSharp = absRel < 0.22;
        const blurPx = isFrontSharp || tier === 'mobile' ? 0 : Math.min(0.32, Math.max(0, absRel - 0.22) * 0.18);
        const satPct = isFrontSharp ? 1 : Math.max(0.94, 1 - absRel * 0.03);
        const nextFilter =
          isFrontSharp || tier === 'mobile'
            ? 'none'
            : `blur(${blurPx.toFixed(2)}px) saturate(${satPct.toFixed(2)})`;

        itemEl.style.transform =
          isFrontSharp && Math.abs(targetArcY) < 0.35 && Math.abs(targetX) < 0.35 && Math.abs(targetScale - 1) < 0.002
            ? 'none'
            : `translate3d(${targetX.toFixed(2)}px, ${targetArcY.toFixed(2)}px, 0) scale(${targetScale.toFixed(4)})`;
        itemEl.style.opacity = targetOpacity.toFixed(3);
        const cached =
          itemStyleCacheRef.current[i] ||
          (itemStyleCacheRef.current[i] = { vis: '', z: '', pe: '', filter: '' });
        if (cached.vis !== nextVis) {
          cached.vis = nextVis;
          itemEl.style.visibility = nextVis;
        }
        if (cached.z !== nextZ) {
          cached.z = nextZ;
          itemEl.style.zIndex = nextZ;
        }
        if (cached.pe !== nextPe) {
          cached.pe = nextPe;
          itemEl.style.pointerEvents = nextPe;
        }
        if (cached.filter !== nextFilter) {
          cached.filter = nextFilter;
          itemEl.style.filter = nextFilter;
        }

        // Sine-wave floating levitation (ramps in gently AFTER entrance completes)
        const bob =
          bobRamp === 0
            ? 0
            : Math.sin(tSec * 1.05 + i * 1.35) * (absRel < 0.5 ? 4 : 2.5) * bobRamp;
        const floatEl = floatRefs.current[i];
        if (floatEl) {
          floatEl.style.transform = bob === 0 ? 'none' : `translate3d(0, ${bob.toFixed(2)}px, 0)`;
        }

        // Contact shadow follows floating height cleanly (fades/rises inside the slot reveal wrapper)
        const shadowEl = shadowRefs.current[i];
        if (shadowEl) {
          const heightFactor = 1 - bob / 28;
          const sScale = Math.max(0.45, Math.min(1.12, 0.94 * heightFactor));
          const sOpacity = Math.max(0, Math.min(0.66, 0.5 * heightFactor));
          shadowEl.style.transform = `scale(${sScale.toFixed(3)}, 1)`;
          shadowEl.style.opacity = (sOpacity * (absRel > 1.8 ? 0.55 : 1)).toFixed(3);
        }

        // Keep center front image razor-sharp (no unnecessary perspective layer when unhovered)
        const tiltEl = tiltRefs.current[i];
        if (tiltEl) {
          const isHovered = hoveredIdxRef.current === i && absRel < 0.45 && modeRef.current !== 'drag' && entranceSettledRef.current;
          const rx = isHovered ? hoverTiltRef.current.y * 8 : 0;
          const ry = targetRotY + (isHovered ? hoverTiltRef.current.x * 12 : 0);
          if (isFrontSharp && !isHovered && Math.abs(ry) < 0.35 && Math.abs(rx) < 0.35) {
            tiltEl.style.transform = 'none';
          } else {
            tiltEl.style.transform = `perspective(1000px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
          }
        }
      }
    };

    const frame = (now: number) => {
      if (document.hidden) {
        rafIdRef.current = null;
        return;
      }
      const entranceRunning =
        !prefersReducedMotion &&
        hasEnteredRef.current &&
        !entranceSettledRef.current;
      if (!inViewRef.current && modeRef.current === 'idle' && !entranceRunning) {
        rafIdRef.current = null;
        return;
      }
      renderOnce(now);
      const keepAnimating =
        modeRef.current !== 'idle' ||
        entranceRunning ||
        (tier !== 'mobile' && !prefersReducedMotion && inViewRef.current);
      if (keepAnimating && !document.hidden) {
        rafIdRef.current = window.requestAnimationFrame(frame);
      } else {
        rafIdRef.current = null;
      }
    };

    const wake = () => {
      if (rafIdRef.current !== null || document.hidden) return;
      lastNow = performance.now();
      rafIdRef.current = window.requestAnimationFrame(frame);
    };
    wakeRafRef.current = wake;
    renderNowRef.current = () => renderOnce(performance.now());

    // Position shoes accurately once on mount
    renderOnce(performance.now());
    if ((inViewRef.current || (hasEnteredRef.current && !entranceSettledRef.current)) && !document.hidden) {
      wake();
    }

    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [total, tier, layout, prefersReducedMotion]);

  const goToIndex = useCallback(
    (idx: number) => {
      if (total === 0) return;
      forceSettle();
      const cur = positionRef.current;
      const delta = wrappedDelta(idx, cur, total);
      targetRef.current = cur + delta;
      velocityRef.current = 0;
      modeRef.current = 'settle';
      activeIdxRef.current = ((idx % total) + total) % total;
      setActiveIndex(activeIdxRef.current);
      wakeRafRef.current();
    },
    [total, forceSettle]
  );

  // Pointer drag handlers with setPointerCapture
  const handlePointerDown = (e: React.PointerEvent) => {
    if (total <= 1) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-no-drag="true"]')) return;
    forceSettle();

    dragRef.current = {
      active: true,
      dragging: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startPos: positionRef.current,
      lastX: e.clientX,
      lastTime: performance.now(),
      captured: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.dragging) {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx) * 1.1) {
        drag.active = false;
        return;
      }
      if (Math.abs(dx) < 5) return;
      drag.dragging = true;
      didDragRef.current = true;
      modeRef.current = 'drag';
      wakeRafRef.current();
      try {
        stageRef.current?.setPointerCapture(e.pointerId);
        drag.captured = true;
      } catch {
        // ignore
      }
    }

    const dragDivisor = tier === 'mobile' ? Math.max(220, Math.round(layout.shoeW * 0.95)) : Math.max(200, Math.round(layout.spacing * 1.1));
    const now = performance.now();
    const dt = Math.max(0.004, (now - drag.lastTime) / 1000);
    const stepDelta = -(e.clientX - drag.lastX) / dragDivisor;
    velocityRef.current = Math.max(-3.6, Math.min(3.6, stepDelta / dt));
    drag.lastX = e.clientX;
    drag.lastTime = now;
    positionRef.current = drag.startPos - dx / dragDivisor;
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
    if (!drag.dragging) return;
    drag.dragging = false;

    if (cancelled || prefersReducedMotion || Math.abs(velocityRef.current) < 0.4) {
      targetRef.current = Math.round(positionRef.current);
      modeRef.current = 'settle';
    } else {
      modeRef.current = 'inertia';
    }
    wakeRafRef.current();

    window.setTimeout(() => {
      didDragRef.current = false;
    }, 60);
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (total <= 1) return;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 4) {
      positionRef.current += e.deltaX / Math.max(320, Math.round(BASE_SHOE_SIZE[tier].spacing * 1.2));
      targetRef.current = Math.round(positionRef.current);
      modeRef.current = 'settle';
      wakeRafRef.current();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (total <= 1) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      goToIndex(activeIdxRef.current + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goToIndex(activeIdxRef.current - 1);
    }
  };

  const handleShoeCardClick = (idx: number) => {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    const rel = Math.abs(wrappedDelta(idx, positionRef.current, total));
    if (rel > 0.45) {
      goToIndex(idx);
      return;
    }
    const shoe = shoes[idx];
    if (!shoe) return;
    setActiveIndex(idx);
    setSelectedSize('');
    setSelectedColor('');
    setExtraSelections({});
    setSizePrompt(false);
    setColorPrompt(false);
    setExtraPrompts({});
    if (onViewDetails) onViewDetails(shoe);
    setDetailsOpen(true);
  };

  const matchedVariant = useMemo(
    () =>
      activeShoe
        ? findMatchingVariant(activeShoe.variants, selectedSize, selectedColor, extraSelections)
        : undefined,
    [activeShoe, selectedSize, selectedColor, extraSelections]
  );

  const activeRegularPrice = useMemo(() => {
    if (!activeShoe) return 0;
    if (matchedVariant?.compare_at_price && Number(matchedVariant.compare_at_price) > Number(matchedVariant.price)) {
      return Number(matchedVariant.compare_at_price);
    }
    return Number(activeShoe.price || matchedVariant?.price || 0);
  }, [activeShoe, matchedVariant]);

  const activeEffectivePrice = useMemo(() => {
    if (!activeShoe) return 0;
    if (matchedVariant && Number(matchedVariant.price) > 0) {
      return Number(matchedVariant.price);
    }
    if (activeShoe.salePrice !== null && activeShoe.salePrice !== undefined && Number(activeShoe.salePrice) > 0 && Number(activeShoe.salePrice) < activeRegularPrice) {
      return Number(activeShoe.salePrice);
    }
    return activeRegularPrice;
  }, [activeShoe, activeRegularPrice, matchedVariant]);

  const activeHasSale = activeEffectivePrice > 0 && activeRegularPrice > activeEffectivePrice;
  const activeVariantLabel = useMemo(
    () => buildVariantSummary(selectedSize, selectedColor, extraSelections, activeOptions.isFootwearSizing),
    [selectedSize, selectedColor, extraSelections, activeOptions.isFootwearSizing]
  );

  const handleAddToCart = async () => {
    if (!activeShoe) return;
    if (!validateShoeOptions()) return;
    if (onAddToCart) onAddToCart(activeShoe, selectedSize, selectedColor || undefined);

    const hasRealVariant = Boolean(activeShoe.productId && matchedVariant && matchedVariant.id > 0);
    const productId = hasRealVariant ? Number(activeShoe.productId) : -hashShoeId(`${activeShoe.id}-${activeVariantLabel}`);
    const variantId = hasRealVariant ? Number(matchedVariant!.id) : productId;

    const productOptions = [
      ...(activeOptions.sizes.length > 0 ? [{ id: productId, product_id: productId, name: 'Size', position: 0, values: activeOptions.sizes }] : []),
      ...(activeOptions.colors.length > 0 ? [{ id: productId - 1, product_id: productId, name: 'Color', position: 1, values: activeOptions.colors }] : []),
      ...activeOptions.extraOptions.map((op, i) => ({
        id: productId - 2 - i,
        product_id: productId,
        name: op.name,
        position: 2 + i,
        values: op.values,
      })),
    ];

    const syntheticProduct: Product = {
      id: productId,
      title: activeShoe.name,
      slug: activeShoe.id,
      description: activeShoe.description || activeShoe.tagline,
      vendor: 'Outfits By KD',
      product_type: activeShoe.productType || 'Showcase',
      tags: ['showcase'],
      status: 'active',
      is_featured: 1,
      is_new: 1,
      fabric: activeShoe.fabric || activeShoe.tagline || '',
      colors: activeOptions.colors,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      images: activeShoe.image
        ? [{ id: productId, product_id: productId, url: activeShoe.image, alt_text: activeShoe.name, position: 0 }]
        : [],
      options: activeShoe.options?.length ? activeShoe.options : productOptions,
      variants: activeShoe.variants || [],
    };
    const resolvedVariant: ProductVariant = hasRealVariant && matchedVariant
      ? matchedVariant
      : {
          id: variantId,
          product_id: productId,
          sku: `KD-SC-${Math.abs(variantId)}`,
          price: activeEffectivePrice,
          compare_at_price: activeHasSale ? activeRegularPrice : null,
          stock_quantity: 12,
          weight: activeOptions.isFootwearSizing ? 0.9 : 0.6,
          option1: selectedSize || activeVariantLabel,
          option2: selectedColor || null,
          allow_backorder: 1,
          track_inventory: 0,
        };

    try {
      await addToCart(syntheticProduct, resolvedVariant, 1, false);
    } catch {
      // non-blocking
    }
    apiFetch('/api/cart/sync', {
      method: 'POST',
      body: JSON.stringify({
        session_id: guestSessionId || `guest_${Date.now()}`,
        subtotal: activeEffectivePrice,
        items: [{ title: activeShoe.name, variant_title: activeVariantLabel, price: activeEffectivePrice, quantity: 1, image: activeShoe.image }],
      }),
    }).catch(() => {});
    showToast(`${activeShoe.name}${activeVariantLabel !== 'Standard' ? ` (${activeVariantLabel})` : ''} added to cart`, 'success');
    setDetailsOpen(false);
  };

  const handleBuyNow = () => {
    if (!activeShoe || bagSnapshot) return;
    if (!validateShoeOptions()) return;
    const hasRealVariant = Boolean(activeShoe.productId && matchedVariant && matchedVariant.id > 0);
    const productId = hasRealVariant ? Number(activeShoe.productId) : -hashShoeId(`${activeShoe.id}-${activeVariantLabel}`);
    const variantId = hasRealVariant ? Number(matchedVariant!.id) : productId;
    const expressItem: ExpressCheckoutItem = {
      product_id: productId,
      variant_id: variantId,
      title: activeShoe.name,
      variant_title: activeVariantLabel,
      sku: (hasRealVariant && matchedVariant?.sku) || `KD-SC-${Math.abs(variantId)}`,
      price: activeEffectivePrice,
      quantity: 1,
      image: activeShoe.image,
      weight: matchedVariant?.weight || (activeOptions.isFootwearSizing ? 0.9 : 0.6),
    };

    const centerEl = floatRefs.current[activeIndex] || itemRefs.current[activeIndex];
    const rect = centerEl?.getBoundingClientRect();
    const startRect = rect && rect.width > 0 && rect.height > 0
      ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
      : { left: window.innerWidth / 2 - layout.shoeW / 2, top: 180, width: layout.shoeW, height: layout.shoeH };

    const shoeSnap = activeShoe;
    const sz = selectedSize;
    const col = selectedColor;
    const varLabel = activeVariantLabel;
    const effPrice = activeEffectivePrice;
    const regPrice = activeRegularPrice;
    const hasSaleSnap = activeHasSale;
    const isFoot = activeOptions.isFootwearSizing;
    const sizesList = activeOptions.sizes;
    const colorsList = activeOptions.colors;
    const extrasList = activeOptions.extraOptions;

    setDetailsOpen(false);
    setBuyingShoeId(shoeSnap.id);
    setBagSnapshot({
      runId: Date.now(),
      imageUrl: shoeSnap.image,
      startRect,
      tier: getBagDropTier(),
      reducedMotion: prefersReducedMotion || prefersReducedMotionNow(),
      dropShadow: isKnownTransparentCutoutUrl(shoeSnap.image)
        ? tier === 'mobile'
          ? SHOE_DROP_SHADOW_MOBILE
          : SHOE_DROP_SHADOW
        : undefined,
      imgFitClass: 'object-contain',
      imgExtraClass: 'mix-blend-multiply',
      onCommit: () => {
        if (onAddToCart) onAddToCart(shoeSnap, sz, col || undefined);
        const syntheticProduct: Product = {
          id: productId,
          title: shoeSnap.name,
          slug: shoeSnap.id,
          description: shoeSnap.description || shoeSnap.tagline,
          vendor: 'Outfits By KD',
          product_type: shoeSnap.productType || 'Showcase',
          tags: ['showcase'],
          status: 'active',
          is_featured: 1,
          is_new: 1,
          fabric: shoeSnap.fabric || shoeSnap.tagline || '',
          colors: colorsList,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          images: shoeSnap.image
            ? [{ id: productId, product_id: productId, url: shoeSnap.image, alt_text: shoeSnap.name, position: 0 }]
            : [],
          options: shoeSnap.options?.length
            ? shoeSnap.options
            : [
                ...(sizesList.length > 0 ? [{ id: productId, product_id: productId, name: 'Size', position: 0, values: sizesList }] : []),
                ...(colorsList.length > 0 ? [{ id: productId - 1, product_id: productId, name: 'Color', position: 1, values: colorsList }] : []),
                ...extrasList.map((op, i) => ({ id: productId - 2 - i, product_id: productId, name: op.name, position: 2 + i, values: op.values })),
              ],
          variants: shoeSnap.variants || [],
        };
        const resolvedVariant: ProductVariant =
          hasRealVariant && matchedVariant
            ? matchedVariant
            : {
                id: variantId,
                product_id: productId,
                sku: `KD-SC-${Math.abs(variantId)}`,
                price: effPrice,
                compare_at_price: hasSaleSnap ? regPrice : null,
                stock_quantity: 12,
                weight: isFoot ? 0.9 : 0.6,
                option1: sz || varLabel,
                option2: col || null,
                allow_backorder: 1,
                track_inventory: 0,
              };
        Promise.resolve(addToCart(syntheticProduct, resolvedVariant, 1, false)).catch(() => {});
      },
      onComplete: () => {
        setBuyingShoeId(null);
        setBagSnapshot(null);
        setCheckoutItem(expressItem);
      },
    });
  };

  const whatsappNumber =
    (settings?.whatsapp_number || '923709317114').replace(/[^0-9]/g, '') || '923709317114';

  const whatsappUrl = useMemo(() => {
    if (!activeShoe) return '#';
    const detailPart = activeVariantLabel !== 'Standard' ? ` (${activeVariantLabel})` : '';
    const msg = `Assalam-o-Alaikum Outfits By KD, I would like to order "${activeShoe.name}"${detailPart} — ${formatMoney(activeEffectivePrice, currency)}.`;
    return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(msg)}`;
  }, [activeShoe, activeVariantLabel, activeEffectivePrice, currency, whatsappNumber]);

  const { shoeW, shoeH } = layout;
  const stageHeight = tier === 'mobile' ? Math.max(336, shoeH + 74) : tier === 'tablet' ? Math.max(410, shoeH + 92) : Math.max(496, shoeH + 104);
  const accentColor = activeShoe?.accentColor || 'var(--dark)';

  if (!loaded) return null;
  if (!previewMode && liveConfig.showShoeShowcase === false) return null;
  if (total === 0) {
    if (previewMode) {
      return (
        <div className="py-10 text-center text-xs text-[var(--text-muted)] bg-[var(--white)]">
          Add at least one active footwear item to preview the Shoes Showcase.
        </div>
      );
    }
    return null;
  }

  return (
    <section
      ref={sectionRef}
      aria-label={resolvedHeading}
      data-reveal-cycle={enterCycle}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      style={{ background }}
      className="relative w-full overflow-x-clip text-[var(--text)] store-section select-none focus:outline-none"
    >
      {/* Section Heading — crisp, poised editorial reveal */}
      <div className="relative z-10 mx-auto w-full max-w-[1440px] px-4 md:px-[24px] text-center mb-6 md:mb-8">
        <p
          style={{
            opacity: hasEntered ? 1 : 0,
            transform: hasEntered ? 'translate3d(0, 0, 0)' : 'translate3d(0, 14px, 0)',
            transition: hasEntered
              ? 'opacity 680ms cubic-bezier(0.22, 1, 0.36, 1), transform 980ms cubic-bezier(0.22, 1, 0.36, 1)'
              : 'none',
          }}
          className="font-subheading text-[11px] font-medium uppercase tracking-[0.22em] text-[var(--text-muted)]"
        >
          {resolvedEyebrow}
        </p>
        <h2
          style={{
            opacity: hasEntered ? 1 : 0,
            transform: hasEntered ? 'translate3d(0, 0, 0)' : 'translate3d(0, 18px, 0)',
            transition: hasEntered
              ? 'opacity 760ms cubic-bezier(0.22, 1, 0.36, 1) 80ms, transform 1100ms cubic-bezier(0.22, 1, 0.36, 1) 80ms'
              : 'none',
          }}
          className="mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--text)]"
        >
          {resolvedHeading}
        </h2>
        <span
          aria-hidden="true"
          style={{
            opacity: hasEntered ? 1 : 0,
            transform: hasEntered ? 'scaleX(1)' : 'scaleX(0)',
            transition: hasEntered
              ? 'transform 1050ms cubic-bezier(0.22, 1, 0.36, 1) 180ms, opacity 520ms ease-out 180ms'
              : 'none',
          }}
          className="mx-auto mt-2.5 block h-px w-10 origin-center bg-[var(--border)]"
        />
        <p
          style={{
            opacity: hasEntered ? 1 : 0,
            transform: hasEntered ? 'translate3d(0, 0, 0)' : 'translate3d(0, 12px, 0)',
            transition: hasEntered
              ? 'opacity 740ms cubic-bezier(0.22, 1, 0.36, 1) 240ms, transform 1020ms cubic-bezier(0.22, 1, 0.36, 1) 240ms'
              : 'none',
          }}
          className="mt-2 text-xs text-[var(--text-muted)]"
        >
          {resolvedSubtitle}
        </p>
      </div>

      {/* 2.5D Floating Arc Carousel Stage — staggered center-out luxury runway reveal */}
      <div
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishDrag(e, false)}
        onPointerCancel={(e) => finishDrag(e, true)}
        onWheel={handleWheel}
        style={{ height: `${stageHeight}px`, touchAction: 'pan-y' }}
        className="relative z-10 w-full cursor-grab active:cursor-grabbing overflow-hidden bg-transparent"
      >
        <div className="relative h-full w-full flex items-center justify-center">
        {shoes.map((shoe, idx) => {
          const isCenter = idx === activeIndex;
          const absDelta = Math.abs(wrappedDelta(idx, activeIndex, total));
          const isNearby = absDelta <= 1.5;
          const failed = failedImages[shoe.id] || !shoe.image;

          const depthRank = Math.min(2, Math.round(absDelta));
          const riseY = (tier === 'mobile' ? 62 : 76) + depthRank * 16;
          const riseScale = depthRank === 0 ? 0.96 : depthRank === 1 ? 0.93 : 0.9;
          const riseDelay = depthRank * 260;
          const riseDuration = 1450 + depthRank * 150;
          const isEntranceActive = !prefersReducedMotion && hasEntered && !entranceSettled;

          const revealStyle: React.CSSProperties & Record<string, string | number> =
            prefersReducedMotion || entranceSettled
              ? {
                  opacity: 1,
                  transform: 'none',
                  animation: 'none',
                }
              : !hasEntered
                ? {
                    opacity: 0,
                    transform: `translate3d(0px, ${riseY}px, 0px) scale(${riseScale})`,
                    animation: 'none',
                    '--femme-rise-y': `${riseY}px`,
                    '--femme-rise-s': riseScale,
                  }
                : {
                    animation: `femmeSlotRise ${riseDuration}ms cubic-bezier(0.22, 1, 0.36, 1) ${riseDelay}ms both`,
                    willChange: 'transform, opacity',
                    '--femme-rise-y': `${riseY}px`,
                    '--femme-rise-s': riseScale,
                  };

          const isBuyingThis = buyingShoeId === shoe.id;

          return (
            <div
              key={shoe.id}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              style={{
                width: `${shoeW}px`,
                height: `${shoeH + 34}px`,
              }}
              className="absolute flex flex-col items-center justify-end cursor-pointer"
              onClick={() => handleShoeCardClick(idx)}
              onPointerMove={(e) => {
                if (e.pointerType !== 'mouse') return;
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                hoverTiltRef.current = {
                  x: ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2,
                  y: ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * -2,
                };
                hoveredIdxRef.current = idx;
              }}
              onPointerLeave={() => {
                if (hoveredIdxRef.current === idx) {
                  hoveredIdxRef.current = null;
                  hoverTiltRef.current = { x: 0, y: 0 };
                }
              }}
            >
              <div
                style={
                  isBuyingThis
                    ? { ...revealStyle, opacity: 0, visibility: 'hidden', pointerEvents: 'none', transition: 'none' }
                    : revealStyle
                }
                className={`flex h-full w-full flex-col items-center justify-end ${isEntranceActive ? 'femme-slot-rise' : ''}`}
              >
                <div
                  ref={(el) => {
                    floatRefs.current[idx] = el;
                  }}
                  style={{ width: `${shoeW}px`, height: `${shoeH}px` }}
                  className="flex items-center justify-center"
                >
                  <div
                    ref={(el) => {
                      tiltRefs.current[idx] = el;
                    }}
                    className="h-full w-full flex items-center justify-center"
                  >
                    {failed ? (
                      <div className="flex h-full w-full items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] text-xs text-[var(--text-muted)]">
                        {shoe.name}
                      </div>
                    ) : (
                      <img
                        src={shoe.image}
                        srcSet={buildImageSrcSet(shoe.image)}
                        sizes="(max-width: 639px) 360px, (max-width: 1023px) 440px, 560px"
                        alt={shoe.name}
                        width={shoeW}
                        height={shoeH}
                        draggable={false}
                        loading={isCenter || isNearby ? 'eager' : 'lazy'}
                        decoding={isCenter ? 'sync' : 'async'}
                        fetchPriority={isCenter ? 'high' : 'auto'}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [shoe.id]: true }))
                        }
                        style={
                          isKnownTransparentCutoutUrl(shoe.image)
                            ? { filter: tier === 'mobile' ? SHOE_DROP_SHADOW_MOBILE : SHOE_DROP_SHADOW }
                            : undefined
                        }
                        className="h-full w-full max-h-full max-w-full object-contain mix-blend-multiply select-none pointer-events-none"
                      />
                    )}
                  </div>
                </div>

                {/* Realistic dull black studio floor shadow reacting to floating height */}
                <div
                  ref={(el) => {
                    shadowRefs.current[idx] = el;
                  }}
                  aria-hidden="true"
                  className="mt-2 h-4 w-[70%] rounded-full"
                  style={{
                    background:
                      'radial-gradient(ellipse at center, rgba(0, 0, 0, 0.22) 0%, rgba(0, 0, 0, 0.09) 42%, rgba(0, 0, 0, 0.02) 68%, transparent 80%)',
                  }}
                />
              </div>
            </div>
          );
        })}
        </div>

      {/* Soft bottom white overlay veil dissolving cleanly as outfits rise out of the studio floor */}
        {!entranceSettled && (
          <div
            key={`veil-${enterCycle}`}
            aria-hidden="true"
            style={{
              background:
                'linear-gradient(to top, #FFFFFF 0%, rgba(255, 255, 255, 0.94) 30%, rgba(255, 255, 255, 0.42) 62%, rgba(255, 255, 255, 0) 100%)',
              opacity: hasEntered ? 0 : 1,
              transition: hasEntered ? 'opacity 1.65s cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
            }}
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[44%] z-[60]"
          />
        )}
      </div>

      {/* Price Below Carousel + Dots */}
      {activeShoe && (
        <div
          style={{
            opacity: hasEntered ? 1 : 0,
            transform: hasEntered ? 'translate3d(0, 0, 0)' : 'translate3d(0, 16px, 0)',
            transition: hasEntered
              ? 'opacity 760ms cubic-bezier(0.22, 1, 0.36, 1) 480ms, transform 1080ms cubic-bezier(0.22, 1, 0.36, 1) 480ms'
              : 'none',
          }}
          className="relative z-10 mx-auto w-full max-w-[1440px] px-4 md:px-[24px] mt-4 flex flex-col items-center gap-4"
        >
          <div className="flex items-baseline gap-2.5 tabular-nums">
            <p className="text-lg sm:text-xl font-semibold text-[var(--text)]">
              {formatMoney(activeEffectivePrice, currency)}
            </p>
            {activeHasSale && (
              <p className="text-sm text-[var(--text-muted)] line-through">
                {formatMoney(activeRegularPrice, currency)}
              </p>
            )}
          </div>

          {total > 1 && (
            <div className="flex items-center justify-center gap-2" data-no-drag="true">
              {shoes.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`View ${s.name}`}
                  onClick={() => goToIndex(idx)}
                  className={`h-1.5 rounded-full transition-[transform,opacity,background-color] duration-300 cursor-pointer ${
                    idx === activeIndex
                      ? 'w-7 bg-[var(--dark)]'
                      : 'w-2 bg-[var(--border)] hover:bg-[var(--text-muted)]'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Dynamic Product Details Slide-In Drawer */}
      <DetailDrawerShell
        open={Boolean(detailsOpen && activeShoe)}
        onClose={() => setDetailsOpen(false)}
        eyebrow={activeShoe?.productType ? `${activeShoe.productType} Details` : 'Showcase Details'}
        title={activeShoe?.name || ''}
      >
        {activeShoe && (
          <>
            {/* Front-only zoomable studio view blended seamlessly without white box */}
            <ZoomableFrontImage
              src={failedImages[activeShoe.id] ? '' : activeShoe.image}
              alt={activeShoe.name}
              shadowFilter={isKnownTransparentCutoutUrl(activeShoe.image) ? SHOE_DROP_SHADOW : 'none'}
              surfaceClassName="border-0 bg-transparent"
              paddingClassName="p-6 sm:p-8"
              imgClassName="mix-blend-multiply"
              containerClassName="h-[240px] sm:h-[270px] max-w-[400px]"
            />

            {/* Price & Fabric/Material */}
            <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[var(--border)] pb-4">
              <div className="flex items-baseline gap-3 tabular-nums">
                <span className="text-2xl font-semibold text-[var(--text)]">
                  {formatMoney(activeEffectivePrice, currency)}
                </span>
                {activeHasSale && (
                  <span className="text-sm text-[var(--text-muted)] line-through">
                    {formatMoney(activeRegularPrice, currency)}
                  </span>
                )}
              </div>
              {(activeShoe.fabric || activeShoe.tagline) && (
                <span className="text-[11px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  {activeShoe.fabric || activeShoe.tagline}
                </span>
              )}
            </div>

            {/* Dynamic Sizes (shoes OR clothes OR custom) */}
            {activeOptions.sizes.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="uppercase tracking-[0.14em] text-[var(--text-muted)]">
                    {activeOptions.isFootwearSizing ? 'Select Size (EU)' : 'Select Size'}
                    {selectedSize ? ` · ${formatShowcaseSize(selectedSize, activeOptions.isFootwearSizing)}` : ''}
                  </span>
                  {sizePrompt && <span className="text-[var(--text)] font-medium underline">Please select a size</span>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeOptions.sizes.map((size) => {
                    const active = selectedSize === size;
                    return (
                      <button
                        key={size}
                        type="button"
                        onClick={() => {
                          setSelectedSize(size);
                          setSizePrompt(false);
                        }}
                        className={`min-w-[50px] min-h-[44px] rounded-[var(--radius)] px-3.5 py-2 text-xs font-semibold tabular-nums border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
            {activeOptions.colors.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="uppercase tracking-[0.14em] text-[var(--text-muted)]">
                    Select Color{selectedColor ? ` · ${selectedColor}` : ''}
                  </span>
                  {colorPrompt && <span className="text-[var(--text)] font-medium underline">Please select a color</span>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeOptions.colors.map((colorName) => {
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
            {activeOptions.extraOptions.map((opt) => {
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

            {/* Action Buttons: compact Buy Now + Add to Cart side by side, WhatsApp underneath */}
            <div className="border-t border-[var(--border)] pt-4 space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={Boolean(bagSnapshot)}
                  onClick={handleBuyNow}
                  className="w-full min-h-[46px] rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--dark)] px-3 py-3 text-[11px] sm:text-xs font-semibold uppercase tracking-[0.12em] text-[var(--white)] hover:bg-[#2a2a2a] hover:border-[#2a2a2a] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {bagSnapshot ? 'Packing...' : 'Buy Now'}
                </button>

                <button
                  type="button"
                  disabled={Boolean(bagSnapshot)}
                  onClick={handleAddToCart}
                  className="w-full min-h-[46px] rounded-[var(--radius)] border border-[var(--dark)] bg-transparent px-3 py-3 text-[11px] sm:text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text)] hover:bg-[var(--off-white)] inline-flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                  <span>Add to Cart</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (!validateShoeOptions()) return;
                  openWhatsappTab(whatsappUrl);
                }}
                className="w-full min-h-[46px] rounded-[var(--radius)] inline-flex items-center justify-center gap-2 border border-[var(--dark)] bg-transparent px-6 py-3 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text)] hover:bg-[var(--off-white)] transition-colors cursor-pointer"
              >
                <MessageCircle className="h-4 w-4 text-[var(--dark)]" />
                <span>Order on WhatsApp</span>
              </button>
            </div>

            {/* Description (below action buttons) */}
            {activeShoe.description && activeShoe.description.trim() && (
              <p className="border-t border-[var(--border)] pt-4 text-xs leading-relaxed text-[var(--text-muted)]">
                {activeShoe.description}
              </p>
            )}
          </>
        )}
      </DetailDrawerShell>

      <BagDropAnimationOverlay snapshot={bagSnapshot} />

      {/* In-Page Shopify-Style Checkout & Billing Dashboard */}
      <ShopifyCheckoutModal
        open={Boolean(checkoutItem)}
        item={checkoutItem}
        onClose={() => setCheckoutItem(null)}
      />
    </section>
  );
}

export default ShoeShowcase3D;
