import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MessageCircle,
  Rotate3d,
  RotateCcw,
  RotateCw,
  ShoppingBag,
  Truck,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatMoney } from '../../utils/format';
import type { Product, ProductVariant } from '../../types/store';
import { DetailDrawerShell } from './DetailDrawerShell';
import { SAMPLE_SHOES, type ShoeItem } from './shoesData';

type ShoeDetailsView = 'side' | 'front' | 'back';

export interface ShoeShowcase3DProps {
  /** Array of shoe items with transparent PNG `image` URLs. Defaults to 6 realistic studio shoes. */
  shoes?: ShoeItem[];
  /** Section heading displayed above the carousel. */
  heading?: string;
  /** Optional subtitle line under the heading. */
  subtitle?: string;
  /**
   * CSS background value for the section (color or gradient).
   * Pass "transparent" to let your page background show directly through.
   * Default is a soft dark studio gradient.
   */
  background?: string;
  /** Optional callback invoked when a shoe is added to cart. */
  onAddToCart?: (shoe: ShoeItem, size: number) => void;
  /** Optional callback invoked when clicking "View Details". */
  onViewDetails?: (shoe: ShoeItem) => void;
  /** Enable/disable the colored light pool beneath the center shoe. */
  showCenterGlow?: boolean;
}

const DEFAULT_STUDIO_BG =
  'radial-gradient(ellipse 78% 62% at 50% 42%, #24212e 0%, #141319 56%, #0c0c10 100%)';

const HERO_DEFAULT_ROT_Y = -8;
const HERO_DEFAULT_ROT_X = 4;

function hashShoeId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.max(1, Math.abs(h) % 900000);
}

/** Smooth wrapped signed distance in [-count/2, count/2) */
function wrappedDelta(index: number, focus: number, count: number): number {
  if (count <= 0) return 0;
  let d = (index - focus) % count;
  if (d > count / 2) d -= count;
  if (d < -count / 2) d += count;
  return d;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function ShoeShowcase3D({
  shoes = SAMPLE_SHOES,
  heading = 'Footwear Collection',
  subtitle = 'Drag the center shoe to tilt in 3D · Swipe sides to explore',
  background = DEFAULT_STUDIO_BG,
  onAddToCart,
  onViewDetails,
  showCenterGlow = true,
}: ShoeShowcase3DProps) {
  const { addToCart, currency, settings, showToast } = useStore();
  const count = shoes.length;

  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedSize, setSelectedSize] = useState<number>(
    () => shoes[0]?.sizes?.[2] || shoes[0]?.sizes?.[0] || 42
  );
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsView, setDetailsView] = useState<ShoeDetailsView>('side');
  const [isDragging, setIsDragging] = useState(false);
  const detailsRotatorRef = useRef<HTMLDivElement | null>(null);
  const detailsDragRef = useRef({
    active: false,
    dragging: false,
    pointerId: null as number | null,
    startX: 0,
    startAngle: -18,
    currentAngle: -18,
  });
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === 'undefined' ? 1280 : window.innerWidth
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window === 'undefined' ? false : window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  // Sync default selected size when center shoe changes
  useEffect(() => {
    const shoe = shoes[activeIndex];
    if (!shoe || !shoe.sizes.length) return;
    setSelectedSize((prev) =>
      shoe.sizes.includes(prev) ? prev : shoe.sizes[Math.floor(shoe.sizes.length / 2)] || shoe.sizes[0]
    );
  }, [activeIndex, shoes]);

  // Sync drawer 3D viewer angle with selected SIDE / FRONT / BACK tab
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
  }, [detailsOpen, detailsView, activeIndex, prefersReducedMotion]);

  // Preload & decode shoe PNGs for zero flicker (skip eager preload when Save-Data is enabled)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saveData = Boolean((navigator as any)?.connection?.saveData);
    const list = saveData ? shoes.slice(0, 1) : shoes;
    list.forEach((shoe) => {
      if (!shoe.image) return;
      const img = new Image();
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.src = shoe.image;
      img.decode?.().catch(() => {});
    });
  }, [shoes]);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMotion = () => setPrefersReducedMotion(mq.matches);
    window.addEventListener('resize', onResize, { passive: true });
    mq.addEventListener?.('change', onMotion);
    return () => {
      window.removeEventListener('resize', onResize);
      mq.removeEventListener?.('change', onMotion);
    };
  }, []);

  const isMobile = viewportWidth < 768;
  const isTablet = viewportWidth >= 768 && viewportWidth < 1024;
  const activeShoe = shoes[activeIndex] || shoes[0];

  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const innerRefs = useRef<Array<HTMLDivElement | null>>([]);
  const shadowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const glowRef = useRef<HTMLDivElement | null>(null);

  // Imperative spring-physics & floating levitation state (zero React state per frame!)
  const physRef = useRef({
    focus: 0,
    targetFocus: 0,
    velocity: 0,
    activeIndex: 0,
    isDraggingCarousel: false,
    isTiltingCenter: false,
    tiltX: HERO_DEFAULT_ROT_X,
    tiltY: HERO_DEFAULT_ROT_Y,
    targetTiltX: HERO_DEFAULT_ROT_X,
    targetTiltY: HERO_DEFAULT_ROT_Y,
    lastTiltAt: 0,
    elapsed: 0,
    isMobile,
    isTablet,
    reducedMotion: prefersReducedMotion,
    showCenterGlow,
  });
  physRef.current.isMobile = isMobile;
  physRef.current.isTablet = isTablet;
  physRef.current.reducedMotion = prefersReducedMotion;
  physRef.current.showCenterGlow = showCenterGlow;

  const dragRef = useRef({
    active: false,
    mode: 'none' as 'none' | 'carousel' | 'tilt',
    pointerId: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    velFocus: 0,
    startedOnCenter: false,
    moved: false,
  });
  const suppressClickUntilRef = useRef(0);

  const navigateStep = useCallback(
    (delta: number) => {
      if (count <= 1) return;
      const p = physRef.current;
      const nextTarget = Math.round(p.targetFocus) + delta;
      p.targetFocus = nextTarget;
      p.velocity = 0;
      const nextIdx = ((nextTarget % count) + count) % count;
      p.activeIndex = nextIdx;
      p.targetTiltX = HERO_DEFAULT_ROT_X;
      p.targetTiltY = HERO_DEFAULT_ROT_Y;
      p.lastTiltAt = 0;
      setActiveIndex(nextIdx);
    },
    [count]
  );

  const goToIndex = useCallback(
    (idx: number) => {
      if (count <= 1) return;
      const p = physRef.current;
      const d = wrappedDelta(idx, p.focus, count);
      p.targetFocus = Math.round(p.focus + d);
      p.velocity = 0;
      p.activeIndex = idx;
      p.targetTiltX = HERO_DEFAULT_ROT_X;
      p.targetTiltY = HERO_DEFAULT_ROT_Y;
      p.lastTiltAt = 0;
      setActiveIndex(idx);
    },
    [count]
  );

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key === 'Escape' && detailsOpen) {
        setDetailsOpen(false);
        return;
      }
      if (!sectionRef.current?.contains(document.activeElement) && !detailsOpen) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        navigateStep(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        navigateStep(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailsOpen, navigateStep]);

  // 60fps compositor-only animation loop (pauses when off-screen or tab is hidden)
  useEffect(() => {
    if (count === 0) return;
    let rafId = 0;
    let lastTime = performance.now();
    let inView = true;
    let tabVisible = typeof document === 'undefined' ? true : document.visibilityState === 'visible';
    let running = false;

    const tick = () => {
      if (!inView || !tabVisible) {
        running = false;
        return;
      }
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const p = physRef.current;
      p.elapsed += dt;
      const reduced = p.reducedMotion;

      // 1. Carousel spring inertia & snap-to-center
      if (!p.isDraggingCarousel) {
        if (reduced) {
          p.focus = p.targetFocus;
          p.velocity = 0;
        } else {
          const diff = p.targetFocus - p.focus;
          const accel = diff * 72 - p.velocity * 13.5;
          p.velocity += accel * dt;
          p.focus += p.velocity * dt;
          if (Math.abs(diff) < 0.0015 && Math.abs(p.velocity) < 0.01) {
            p.focus = p.targetFocus;
            p.velocity = 0;
          }
        }
      }

      const nearestIdx = ((Math.round(p.focus) % count) + count) % count;
      if (nearestIdx !== p.activeIndex) {
        p.activeIndex = nearestIdx;
        setActiveIndex(nearestIdx);
      }

      // 2. Smooth center shoe 2.5D tilt damping & gentle idle return
      if (!p.isTiltingCenter) {
        const idleMs = now - p.lastTiltAt;
        if (idleMs > 1200 && !reduced) {
          p.targetTiltY = HERO_DEFAULT_ROT_Y + Math.sin(p.elapsed * 0.72) * 8.5;
          p.targetTiltX = HERO_DEFAULT_ROT_X + Math.cos(p.elapsed * 0.55) * 3.0;
        }
        const damp = reduced ? 1 : 1 - Math.exp(-6.5 * dt);
        p.tiltX += (p.targetTiltX - p.tiltX) * damp;
        p.tiltY += (p.targetTiltY - p.tiltY) * damp;
      }

      // 3. Position every shoe card along the floating 2.5D arc
      const spacingX = p.isMobile ? Math.min(180, window.innerWidth * 0.48) : p.isTablet ? 225 : 260;
      const maxVisible = p.isMobile ? 1.55 : p.isTablet ? 2.55 : 3.25;

      for (let i = 0; i < count; i++) {
        const cardEl = cardRefs.current[i];
        const innerEl = innerRefs.current[i];
        const shadowEl = shadowRefs.current[i];
        if (!cardEl || !innerEl || !shadowEl) continue;

        const d = wrappedDelta(i, p.focus, count);
        const absD = Math.abs(d);

        if (absD > maxVisible + 0.5) {
          cardEl.style.opacity = '0';
          cardEl.style.pointerEvents = 'none';
          continue;
        }

        const centerFactor = Math.exp(-absD * absD * 1.45);
        const tx = d * spacingX * (1 - absD * 0.055);
        const arcDropY = absD * (p.isMobile ? 18 : 22) - centerFactor * 8;

        // Unique sine-wave levitation per shoe
        const phase = i * 1.18 + 0.4;
        const bobAmp = reduced ? 0 : 6 + centerFactor * 4;
        const bobY = Math.sin(p.elapsed * 1.7 + phase) * bobAmp;
        const bobRotZ = reduced ? 0 : Math.cos(p.elapsed * 1.15 + phase) * 1.6;

        const scale =
          (0.58 + centerFactor * (p.isMobile ? 0.36 : 0.42)) * Math.max(0.56, 1 - absD * 0.08);
        const opacity = clamp(0.32 + centerFactor * 0.68 + (absD < 1.2 ? 0.28 : 0), 0.22, 1);
        const blurPx = absD < 0.35 ? 0 : Math.min(2.6, (absD - 0.35) * 1.4);
        const brightness = 0.6 + centerFactor * 0.42;

        // Center shoe gets full interactive 2.5D tilt; side shoes angle inward gently
        const sideRotY = clamp(d * -24, -42, 42);
        const rotY = sideRotY * (1 - centerFactor) + p.tiltY * centerFactor;
        const rotX = 6 * (1 - centerFactor) + p.tiltX * centerFactor;
        const rotZ = d * -4.2 + bobRotZ * (1 - centerFactor * 0.45);

        cardEl.style.transform = `translate3d(${tx.toFixed(1)}px, ${(arcDropY + bobY).toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
        cardEl.style.opacity = opacity.toFixed(3);
        cardEl.style.zIndex = String(Math.round(30 - absD * 8));
        cardEl.style.pointerEvents = 'auto';

        innerEl.style.transform = `perspective(1100px) rotateY(${rotY.toFixed(2)}deg) rotateX(${rotX.toFixed(2)}deg) rotateZ(${rotZ.toFixed(2)}deg)`;
        innerEl.style.filter = `brightness(${brightness.toFixed(2)})${blurPx > 0.15 ? ` blur(${blurPx.toFixed(1)}px)` : ''} drop-shadow(0 ${Math.round(24 - bobY * 0.4)}px ${Math.round(28 - bobY * 0.3)}px rgba(0,0,0,0.62))`;

        // Dynamic contact shadow reacts inversely to floating height
        const normHeight = clamp((bobY + 12) / 24, 0, 1);
        const shScale = 0.8 + normHeight * 0.28;
        const shOpacity = (0.28 + normHeight * 0.34) * (0.45 + centerFactor * 0.55);
        shadowEl.style.transform = `translate3d(0, ${Math.round(-bobY * 0.6)}px, 0) scale(${shScale.toFixed(3)})`;
        shadowEl.style.opacity = shOpacity.toFixed(3);
      }

      if (glowRef.current && p.showCenterGlow) {
        const pulse = reduced ? 0.46 : 0.44 + Math.sin(p.elapsed * 1.4) * 0.06;
        glowRef.current.style.opacity = pulse.toFixed(3);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (running || !inView || !tabVisible) return;
      running = true;
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      running = false;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const onVisibility = () => {
      tabVisible = document.visibilityState === 'visible';
      if (tabVisible && inView) startLoop();
      else stopLoop();
    };
    document.addEventListener('visibilitychange', onVisibility);

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined' && sectionRef.current) {
      io = new IntersectionObserver(
        (entries) => {
          inView = entries.some((e) => e.isIntersecting);
          if (inView && tabVisible) startLoop();
          else stopLoop();
        },
        { rootMargin: '120px 0px' }
      );
      io.observe(sectionRef.current);
    }

    startLoop();
    return () => {
      stopLoop();
      document.removeEventListener('visibilitychange', onVisibility);
      io?.disconnect();
    };
  }, [count]);

  // Unified pointer handlers: drag center shoe to tilt in 2.5D; drag anywhere else to spin carousel
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-no-drag="true"]')) return;

    const onCenter = Boolean(target?.closest('[data-center-shoe="true"]'));
    dragRef.current = {
      active: true,
      mode: 'none',
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      lastTime: performance.now(),
      velFocus: 0,
      startedOnCenter: onCenter,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;

    const dxTotal = e.clientX - drag.startX;
    const dyTotal = e.clientY - drag.startY;
    const dx = e.clientX - drag.lastX;
    const dy = e.clientY - drag.lastY;
    const now = performance.now();
    const dtSec = Math.max(0.008, (now - drag.lastTime) / 1000);
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    drag.lastTime = now;

    if (drag.mode === 'none') {
      if (Math.abs(dyTotal) > 8 && Math.abs(dyTotal) > Math.abs(dxTotal) * 1.15 && !drag.startedOnCenter) {
        drag.active = false;
        return;
      }
      if (Math.hypot(dxTotal, dyTotal) < 6) return;
      drag.moved = true;

      if (drag.startedOnCenter && Math.abs(dyTotal) >= Math.abs(dxTotal) * 0.75) {
        drag.mode = 'tilt';
        physRef.current.isTiltingCenter = true;
      } else {
        drag.mode = 'carousel';
        physRef.current.isDraggingCarousel = true;
        setIsDragging(true);
      }
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }

    if (drag.mode === 'tilt') {
      const p = physRef.current;
      p.tiltY = clamp(p.tiltY + dx * 0.35, -36, 36);
      p.tiltX = clamp(p.tiltX - dy * 0.28, -22, 24);
      p.targetTiltY = p.tiltY;
      p.targetTiltX = p.tiltX;
      p.lastTiltAt = now;
    } else if (drag.mode === 'carousel') {
      const pxPerShoe = isMobile ? 165 : 230;
      const dFocus = -dx / pxPerShoe;
      physRef.current.focus += dFocus;
      physRef.current.targetFocus = physRef.current.focus;
      drag.velFocus = dFocus / dtSec;
    }
  };

  const endPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;
    drag.active = false;

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (drag.moved) {
      suppressClickUntilRef.current = performance.now() + 260;
    }

    if (drag.mode === 'tilt') {
      physRef.current.isTiltingCenter = false;
      physRef.current.lastTiltAt = performance.now();
    } else if (drag.mode === 'carousel') {
      const p = physRef.current;
      p.isDraggingCarousel = false;
      setIsDragging(false);
      const projected = p.focus + clamp(drag.velFocus * 0.24, -2.5, 2.5);
      p.targetFocus = Math.round(projected);
      p.velocity = drag.velFocus;
      const nextIdx = ((p.targetFocus % count) + count) % count;
      if (nextIdx !== p.activeIndex) {
        p.activeIndex = nextIdx;
        setActiveIndex(nextIdx);
      }
      p.targetTiltX = HERO_DEFAULT_ROT_X;
      p.targetTiltY = HERO_DEFAULT_ROT_Y;
      p.lastTiltAt = 0;
    }
    drag.mode = 'none';
    drag.moved = false;
  };

  // Horizontal wheel / trackpad scroll
  const wheelLockRef = useRef(0);
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 12) {
      const now = performance.now();
      if (now - wheelLockRef.current > 240) {
        wheelLockRef.current = now;
        navigateStep(e.deltaX > 0 ? 1 : -1);
      }
    }
  };

  // Subtle mouse-hover 2.5D tilt parallax on center shoe (desktop)
  const handleStageMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isMobile || physRef.current.isDraggingCarousel || physRef.current.isTiltingCenter) return;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    if (Math.abs(nx) < 0.45 && Math.abs(ny) < 0.65) {
      physRef.current.targetTiltY = clamp(HERO_DEFAULT_ROT_Y + nx * 24, -32, 24);
      physRef.current.targetTiltX = clamp(HERO_DEFAULT_ROT_X - ny * 14, -14, 18);
      physRef.current.lastTiltAt = performance.now();
    }
  };

  const handleAddToCart = useCallback(async () => {
    if (!activeShoe) return;
    if (onAddToCart) onAddToCart(activeShoe, selectedSize);

    const syntheticId = -hashShoeId(`${activeShoe.id}-${selectedSize}`);
    const syntheticProduct: Product = {
      id: syntheticId,
      title: activeShoe.name,
      slug: activeShoe.id,
      description: activeShoe.description || activeShoe.tagline,
      vendor: 'Outfits By KD',
      product_type: 'Footwear',
      tags: ['footwear', 'showcase'],
      status: 'active',
      is_featured: 1,
      is_new: 1,
      fabric: activeShoe.materialFinish || 'leather',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      images: activeShoe.image
        ? [{ id: syntheticId, product_id: syntheticId, url: activeShoe.image, alt_text: activeShoe.name, position: 0 }]
        : [],
      options: [{ id: syntheticId, product_id: syntheticId, name: 'Size', position: 0, values: activeShoe.sizes.map(String) }],
      variants: [],
    };
    const syntheticVariant: ProductVariant = {
      id: syntheticId,
      product_id: syntheticId,
      sku: `KD-SH-${Math.abs(syntheticId)}`,
      price: activeShoe.price,
      compare_at_price: null,
      stock_quantity: 12,
      weight: 0.9,
      option1: String(selectedSize),
      allow_backorder: 1,
      track_inventory: 0,
    };
    try {
      await addToCart(syntheticProduct, syntheticVariant, 1, false);
    } catch {
      // non-blocking
    }
    showToast(`${activeShoe.name} (EU ${selectedSize}) added to bag`, 'success');
  }, [activeShoe, selectedSize, addToCart, onAddToCart, showToast]);

  const handleOpenDetails = () => {
    if (!activeShoe) return;
    if (onViewDetails) onViewDetails(activeShoe);
    setDetailsView('side');
    setDetailsOpen(true);
  };

  const whatsappNumber =
    (settings?.whatsapp_number || '923709317114').replace(/[^0-9]/g, '') || '923709317114';

  const whatsappUrl = useMemo(() => {
    if (!activeShoe) return '#';
    const msg = `Assalam-o-Alaikum Outfits By KD, I would like to order "${activeShoe.name}" (Size: EU ${selectedSize}) — ${formatMoney(activeShoe.price, currency)}.`;
    return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(msg)}`;
  }, [activeShoe, selectedSize, currency, whatsappNumber]);

  const isTransparent = background === 'transparent';

  return (
    <section
      ref={sectionRef}
      aria-label={heading}
      style={{ background }}
      className={`relative w-full overflow-x-clip py-12 md:py-16 select-none ${
        isTransparent ? 'text-[#1F2937]' : 'text-white'
      } min-h-[56svh] lg:min-h-[62svh] flex flex-col justify-between gap-4`}
    >
      {/* Subtle studio vignette & soft color spotlight behind the center shoe */}
      {!isTransparent && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 68% 58% at 50% 48%, rgba(255,255,255,0.06) 0%, transparent 65%), radial-gradient(ellipse 100% 100% at 50% 50%, transparent 45%, rgba(0,0,0,0.52) 100%)',
            }}
          />
          {showCenterGlow && activeShoe && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-[14%] mx-auto h-[340px] w-[520px] max-w-[90vw] rounded-full opacity-22 blur-3xl transition-colors duration-700"
              style={{ backgroundColor: activeShoe.accentColor || activeShoe.color }}
            />
          )}
        </>
      )}

      {/* Section Heading */}
      <div className="relative z-10 mx-auto w-full max-w-[1440px] px-4 md:px-[24px] text-center">
        <p
          className={`text-[11px] font-medium uppercase tracking-[0.22em] ${
            isTransparent ? 'text-[#6B7280]' : 'text-white/55'
          }`}
        >
          Outfits By KD · Studio Footwear
        </p>
        <h2
          className={`mt-1.5 text-2xl sm:text-3xl lg:text-4xl font-semibold tracking-tight [text-wrap:balance] ${
            isTransparent ? 'text-[#1F2937]' : 'text-white'
          }`}
        >
          {heading}
        </h2>
        <p
          className={`mt-2 text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 ${
            isTransparent ? 'text-[#6B7280]' : 'text-white/60'
          }`}
        >
          <Rotate3d className="h-3.5 w-3.5 shrink-0" />
          <span>{subtitle}</span>
        </p>
      </div>

      {/* Floating 2.5D PNG Arc Carousel Stage */}
      <div
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onMouseMove={handleStageMouseMove}
        onWheel={handleWheel}
        className={`relative z-10 w-full h-[250px] sm:h-[300px] lg:h-[345px] flex items-center justify-center overflow-hidden touch-pan-y ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        {/* Colored glow platform / light pool beneath center shoe */}
        {showCenterGlow && activeShoe && (
          <div
            ref={glowRef}
            aria-hidden="true"
            className="pointer-events-none absolute bottom-[18px] sm:bottom-[24px] h-[44px] sm:h-[58px] w-[210px] sm:w-[290px] rounded-full transition-colors duration-700"
            style={{
              background: `radial-gradient(ellipse at center, ${activeShoe.accentColor || activeShoe.color} 0%, transparent 72%)`,
              filter: 'blur(14px)',
              opacity: 0.45,
            }}
          />
        )}

        {/* Shoe Cards */}
        {shoes.map((shoe, idx) => {
          const isCenter = idx === activeIndex;
          const imgFailed = failedImages[shoe.id] || !shoe.image;

          return (
            <div
              key={shoe.id}
              ref={(el) => {
                cardRefs.current[idx] = el;
              }}
              data-center-shoe={isCenter ? 'true' : undefined}
              onClick={() => {
                if (performance.now() < suppressClickUntilRef.current || isDragging) return;
                if (isCenter) {
                  handleOpenDetails();
                } else {
                  goToIndex(idx);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  if (isCenter) handleOpenDetails();
                  else goToIndex(idx);
                }
              }}
              role="button"
              tabIndex={isCenter ? 0 : -1}
              aria-label={
                isCenter
                  ? `${shoe.name} — ${formatMoney(shoe.price, currency)}. Click for details`
                  : `${shoe.name} — ${formatMoney(shoe.price, currency)}`
              }
              className={`absolute flex flex-col items-center justify-center will-change-transform cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded-2xl ${
                isCenter
                  ? 'w-[56vw] max-w-[270px] sm:max-w-[310px] lg:max-w-[340px]'
                  : 'w-[50vw] max-w-[240px] sm:max-w-[275px] lg:max-w-[300px]'
              }`}
            >
              <div
                ref={(el) => {
                  innerRefs.current[idx] = el;
                }}
                className="relative flex h-[160px] sm:h-[195px] lg:h-[225px] w-full items-center justify-center will-change-transform"
              >
                {imgFailed ? (
                  <svg
                    viewBox="0 0 240 120"
                    className="h-full w-full max-w-[260px]"
                    aria-hidden="true"
                  >
                    <path
                      d="M24 78 C20 58, 32 34, 48 34 C60 34, 72 52, 92 50 C118 46, 152 38, 198 62 C214 70, 222 82, 214 90 L28 92 C20 92, 20 84, 24 78 Z"
                      fill={shoe.color}
                    />
                    <path
                      d="M20 92 L218 90 C222 98, 214 106, 200 106 L32 106 C18 106, 14 99, 20 92 Z"
                      fill={shoe.soleColor || '#F5F4F7'}
                    />
                    <path
                      d="M52 68 Q112 58 176 74"
                      fill="none"
                      stroke={shoe.accentColor}
                      strokeWidth="6"
                      strokeLinecap="round"
                    />
                  </svg>
                ) : (
                  <img
                    src={shoe.image}
                    alt={shoe.name}
                    draggable={false}
                    loading={isCenter ? 'eager' : 'lazy'}
                    decoding="async"
                    fetchPriority={isCenter ? 'high' : 'auto'}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImages((prev) => ({ ...prev, [shoe.id]: true }))
                    }
                    className="h-full w-full object-contain select-none pointer-events-none"
                  />
                )}
              </div>

              {/* Dynamic soft contact shadow reacting to floating height */}
              <div
                ref={(el) => {
                  shadowRefs.current[idx] = el;
                }}
                aria-hidden="true"
                className="pointer-events-none mt-2 sm:mt-3 h-[18px] sm:h-[22px] w-[72%] rounded-full will-change-transform"
                style={{
                  background:
                    'radial-gradient(ellipse at center, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.35) 45%, transparent 74%)',
                }}
              />
            </div>
          );
        })}

      </div>

      {/* Center Shoe Price Only (below carousel) */}
      {activeShoe && (
        <div className="relative z-10 mx-auto w-full max-w-2xl px-4 md:px-[24px] pt-2 pb-2 text-center">
          <p
            key={activeShoe.id}
            className={`shoe-info-fade text-lg sm:text-xl font-semibold tabular-nums tracking-tight ${
              isTransparent ? 'text-[#1F2937]' : 'text-white'
            }`}
          >
            {formatMoney(activeShoe.price, currency)}
          </p>
        </div>
      )}

      {/* Slide-In Details Drawer (matches clothing detail drawer) */}
      <DetailDrawerShell
        open={Boolean(detailsOpen && activeShoe)}
        onClose={() => setDetailsOpen(false)}
        eyebrow="Footwear Collection Details"
        title={activeShoe?.name || ''}
      >
        {activeShoe && (
          <>
            {/* Interactive Side / Front / Back Light Viewer */}
            <div className="space-y-3">
              <div
                className="showcase-outer-3d relative mx-auto w-full h-[220px] sm:h-[250px] max-w-[260px] cursor-grab active:cursor-grabbing select-none rounded-xl border border-[#F0F1F3] bg-[#FAFAF9] px-4 py-3"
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
                  const nextView: ShoeDetailsView = showBack
                    ? 'back'
                    : detailsView === 'side'
                    ? 'side'
                    : 'front';
                  const snapAngle = showBack ? 180 : nextView === 'side' ? -18 : 0;
                  dd.currentAngle = snapAngle;
                  if (detailsRotatorRef.current) {
                    detailsRotatorRef.current.style.transition = prefersReducedMotion
                      ? 'none'
                      : 'transform 500ms cubic-bezier(0.42, 0, 0.58, 1)';
                    detailsRotatorRef.current.style.transform = `rotateY(${snapAngle}deg)`;
                  }
                  setDetailsView(nextView);
                }}
              >
                {activeShoe.image && !failedImages[activeShoe.id] ? (
                  <div ref={detailsRotatorRef} className="showcase-details-inner-3d relative h-full w-full">
                    <div className="showcase-face showcase-face-front flex items-center justify-center">
                      <img
                        src={activeShoe.image}
                        alt={`${activeShoe.name} ${detailsView}`}
                        draggable={false}
                        referrerPolicy="no-referrer"
                        style={{
                          filter: 'drop-shadow(6px 10px 10px rgba(0,0,0,0.14))',
                          transform: detailsView === 'front' ? 'scale(0.92)' : 'scale(1)',
                        }}
                        className="h-full w-full object-contain select-none pointer-events-none transition-transform duration-300"
                      />
                    </div>
                    <div className="showcase-face showcase-face-back flex items-center justify-center">
                      <img
                        src={activeShoe.image}
                        alt={`${activeShoe.name} back`}
                        draggable={false}
                        referrerPolicy="no-referrer"
                        style={{
                          filter: 'drop-shadow(6px 10px 10px rgba(0,0,0,0.14))',
                          transform: 'scaleX(-1)',
                        }}
                        className="h-full w-full object-contain select-none pointer-events-none"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xs text-[#6B7280]">
                    {activeShoe.name}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-center gap-2">
                {(['side', 'front', 'back'] as ShoeDetailsView[]).map((view) => (
                  <button
                    key={view}
                    type="button"
                    onClick={() => setDetailsView(view)}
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
                  aria-label="Rotate shoe angle"
                  className="min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center border border-[#E8E8E8] bg-white text-[#1F2937] hover:border-[#1F2937] transition-colors cursor-pointer"
                >
                  <RotateCw className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Price & Finish */}
            <div className="flex items-baseline justify-between gap-4 border-b border-[#E8E8E8] pb-4">
              <div className="flex items-baseline gap-3 tabular-nums">
                <span className="text-2xl font-semibold text-[#1F2937]">
                  {formatMoney(activeShoe.price, currency)}
                </span>
              </div>
              <span className="text-xs capitalize text-[#6B7280]">
                {activeShoe.materialFinish || 'leather'}
              </span>
            </div>

            {/* Sizes (EU) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="uppercase tracking-[0.14em] text-[#6B7280]">
                  Select Size (EU) · {selectedSize}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {activeShoe.sizes.map((size) => {
                  const active = selectedSize === size;
                  return (
                    <button
                      key={size}
                      type="button"
                      onClick={() => setSelectedSize(size)}
                      className={`min-w-[50px] min-h-[44px] rounded-lg px-3.5 py-2 text-xs font-semibold tabular-nums border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'border-[#1F2937] bg-[#1F2937] text-white'
                          : 'border-[#E8E8E8] bg-white text-[#1F2937] hover:border-[#1F2937]'
                      }`}
                    >
                      {size}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Description */}
            <p className="text-sm leading-relaxed text-[#4B5563]">
              {activeShoe.description || activeShoe.tagline}
            </p>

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

            {/* Action Buttons */}
            <div className="border-t border-[#E8E8E8] pt-4 space-y-2.5">
              <button
                type="button"
                onClick={handleAddToCart}
                className="w-full min-h-[48px] rounded-lg border border-[#1F2937] bg-[#1F2937] px-6 py-3.5 text-xs font-semibold uppercase tracking-[0.16em] text-white hover:bg-[#374151] hover:border-[#374151] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <ShoppingBag className="h-4 w-4" />
                <span>Add to Cart</span>
              </button>

              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[46px] rounded-lg inline-flex items-center justify-center gap-2 border border-[#E8E8E8] bg-white px-6 py-3 text-xs font-semibold uppercase tracking-[0.14em] text-[#1F2937] hover:bg-[#F7F7F8] hover:border-[#D1D5DB] transition-colors"
              >
                <MessageCircle className="h-4 w-4 text-[#15803D]" />
                <span>Order on WhatsApp</span>
              </a>
            </div>
          </>
        )}
      </DetailDrawerShell>
    </section>
  );
}

export default ShoeShowcase3D;
