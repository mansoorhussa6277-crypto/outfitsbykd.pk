import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MessageCircle,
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

type ViewportTier = 'mobile' | 'tablet' | 'desktop';
type ShoeDetailsView = 'side' | 'front' | 'back';

export interface ShoeShowcase3DProps {
  /** Array of shoe items with transparent PNG `image` URLs. Defaults to 6 realistic studio shoes. */
  shoes?: ShoeItem[];
  /** Section heading displayed above the floating showcase. */
  heading?: string;
  /** Optional subtitle line under the heading. */
  subtitle?: string;
  /** CSS background value (dark studio gradient by default). */
  background?: string;
  /** Show soft color-matched center glow pool under the active shoe. */
  showCenterGlow?: boolean;
  /** Optional callback invoked when a shoe is added to cart. */
  onAddToCart?: (shoe: ShoeItem, size: number) => void;
  /** Optional callback invoked when clicking View Details. */
  onViewDetails?: (shoe: ShoeItem) => void;
}

const DEFAULT_STUDIO_BG =
  'radial-gradient(ellipse 75% 65% at 50% 42%, #292632 0%, #17151d 55%, #0e0d12 100%)';

const BASE_SHOE_SIZE: Record<ViewportTier, { w: number; h: number; spacing: number }> = {
  mobile: { w: 230, h: 168, spacing: 215 },
  tablet: { w: 280, h: 204, spacing: 270 },
  desktop: { w: 320, h: 232, spacing: 315 },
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

export function ShoeShowcase3D({
  shoes = SAMPLE_SHOES,
  heading = 'Footwear Collection',
  subtitle = 'Drag, swipe or hover to inspect · Click the front pair for details',
  background = DEFAULT_STUDIO_BG,
  showCenterGlow = true,
  onAddToCart,
  onViewDetails,
}: ShoeShowcase3DProps) {
  const { addToCart, currency, settings, showToast } = useStore();
  const total = shoes.length;

  const [tier, setTier] = useState<ViewportTier>(() =>
    typeof window === 'undefined' ? 'desktop' : getViewportTier(window.innerWidth)
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedSize, setSelectedSize] = useState<number>(
    () => shoes[0]?.sizes?.[2] || shoes[0]?.sizes?.[0] || 42
  );
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsView, setDetailsView] = useState<ShoeDetailsView>('side');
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

  const inViewRef = useRef(true);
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

  // Details drawer interactive rotator refs
  const detailsRotatorRef = useRef<HTMLDivElement | null>(null);
  const detailsDragRef = useRef({
    active: false,
    dragging: false,
    pointerId: null as number | null,
    startX: 0,
    startAngle: -16,
    currentAngle: -16,
  });

  const activeShoe = shoes[activeIndex] || shoes[0];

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

  // Preload remaining shoe cutouts softly after idle (skip on Save-Data)
  useEffect(() => {
    if (typeof window === 'undefined' || shoes.length === 0) return;
    if ((navigator as any)?.connection?.saveData) return;
    let cancelled = false;
    const imgs: HTMLImageElement[] = [];
    const run = () => {
      if (cancelled) return;
      shoes.forEach((s, idx) => {
        if (idx === 0 || idx === 1 || idx === shoes.length - 1 || !s.image) return;
        const img = new Image();
        img.decoding = 'async';
        img.referrerPolicy = 'no-referrer';
        img.src = s.image;
        imgs.push(img);
      });
    };
    const w = window as any;
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(run, { timeout: 2000 });
      return () => {
        cancelled = true;
        w.cancelIdleCallback?.(id);
        imgs.length = 0;
      };
    }
    const timer = window.setTimeout(run, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      imgs.length = 0;
    };
  }, [shoes]);

  // Keep selected size synced with active shoe
  useEffect(() => {
    const shoe = shoes[activeIndex];
    if (!shoe || !shoe.sizes.length) return;
    setSelectedSize((prev) =>
      shoe.sizes.includes(prev) ? prev : shoe.sizes[Math.floor(shoe.sizes.length / 2)] || shoe.sizes[0]
    );
  }, [activeIndex, shoes]);

  // Sync details drawer rotator angle
  useEffect(() => {
    if (!detailsOpen) return;
    const angle = detailsView === 'back' ? 180 : detailsView === 'side' ? -16 : 0;
    detailsDragRef.current.currentAngle = angle;
    const el = detailsRotatorRef.current;
    if (el) {
      el.style.transition = prefersReducedMotion
        ? 'none'
        : 'transform 520ms cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = `rotateY(${angle}deg)`;
    }
  }, [detailsOpen, detailsView, activeIndex, prefersReducedMotion]);

  // Track viewport visibility to pause rAF loop offscreen
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        inViewRef.current = entries.some((e) => e.isIntersecting);
      },
      { rootMargin: '120px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Continuous 60fps rAF loop for carousel arc, sine levitation, contact shadow & glow
  useEffect(() => {
    if (total === 0) return;
    let rafId = 0;
    let lastNow = performance.now();
    const { spacing } = BASE_SHOE_SIZE[tier];

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      if (!document.hidden && inViewRef.current) {
        if (modeRef.current === 'inertia') {
          positionRef.current += velocityRef.current * dt;
          velocityRef.current *= Math.exp(-3.4 * dt);
          if (Math.abs(velocityRef.current) < 0.14) {
            targetRef.current = Math.round(positionRef.current);
            modeRef.current = 'settle';
          }
        } else if (modeRef.current === 'settle') {
          const diff = targetRef.current - positionRef.current;
          positionRef.current += diff * (prefersReducedMotion ? 1 : 0.11);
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
        for (let i = 0; i < total; i++) {
          const itemEl = itemRefs.current[i];
          if (!itemEl) continue;

          const rel = wrappedDelta(i, pos, total);
          const absRel = Math.abs(rel);

          const x = rel * spacing;
          const arcY = Math.pow(Math.min(absRel, 2.5), 1.45) * (tier === 'mobile' ? 22 : 28);
          const scale = Math.max(0.56, 1 - absRel * 0.22);
          const opacity = absRel > 2.15 ? 0 : Math.max(0, 1 - absRel * 0.34);
          const rotY = Math.max(-34, Math.min(34, -rel * 16));
          const zIndex = Math.round(50 - absRel * 12);

          itemEl.style.transform = `translate3d(${x.toFixed(2)}px, ${arcY.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
          itemEl.style.opacity = opacity.toFixed(3);
          itemEl.style.zIndex = String(zIndex);
          itemEl.style.pointerEvents = opacity > 0.25 ? 'auto' : 'none';

          // Sine-wave floating levitation
          const bob = prefersReducedMotion
            ? 0
            : Math.sin(tSec * 1.9 + i * 1.35) * (absRel < 0.5 ? 7.5 : 4.5);
          const floatEl = floatRefs.current[i];
          if (floatEl) {
            floatEl.style.transform = `translate3d(0, ${bob.toFixed(2)}px, 0)`;
          }

          // Contact shadow reacts smoothly to floating height
          const shadowEl = shadowRefs.current[i];
          if (shadowEl) {
            const heightFactor = 1 - bob / 28;
            const sScale = Math.max(0.66, Math.min(1.12, 0.92 * heightFactor));
            const sOpacity = Math.max(0.24, Math.min(0.68, 0.52 * heightFactor));
            shadowEl.style.transform = `scale(${sScale.toFixed(3)}, 1)`;
            shadowEl.style.opacity = (sOpacity * (absRel > 1.8 ? 0.35 : 1)).toFixed(3);
          }

          // Interactive 2.5D tilt on hovered center shoe
          const tiltEl = tiltRefs.current[i];
          if (tiltEl) {
            const isHovered = hoveredIdxRef.current === i && absRel < 0.45 && modeRef.current !== 'drag';
            const rx = isHovered ? hoverTiltRef.current.y * 8 : 0;
            const ry = rotY + (isHovered ? hoverTiltRef.current.x * 12 : 0);
            tiltEl.style.transform = `perspective(1000px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
          }
        }

        if (glowRef.current) {
          const glowBob = prefersReducedMotion ? 0 : Math.sin(tSec * 1.9 + activeIdxRef.current * 1.35) * 0.08;
          glowRef.current.style.opacity = (0.48 - glowBob).toFixed(3);
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, [total, tier, prefersReducedMotion]);

  const goToIndex = useCallback(
    (idx: number) => {
      if (total === 0) return;
      const cur = positionRef.current;
      const delta = wrappedDelta(idx, cur, total);
      targetRef.current = cur + delta;
      velocityRef.current = 0;
      modeRef.current = 'settle';
      activeIdxRef.current = ((idx % total) + total) % total;
      setActiveIndex(activeIdxRef.current);
    },
    [total]
  );

  // Pointer drag handlers with setPointerCapture
  const handlePointerDown = (e: React.PointerEvent) => {
    if (total <= 1) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-no-drag="true"]')) return;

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
      try {
        stageRef.current?.setPointerCapture(e.pointerId);
        drag.captured = true;
      } catch {
        // ignore
      }
    }

    const { spacing } = BASE_SHOE_SIZE[tier];
    const now = performance.now();
    const dt = Math.max(0.004, (now - drag.lastTime) / 1000);
    const stepDelta = -(e.clientX - drag.lastX) / Math.max(120, spacing);
    velocityRef.current = Math.max(-9, Math.min(9, stepDelta / dt));
    drag.lastX = e.clientX;
    drag.lastTime = now;
    positionRef.current = drag.startPos - dx / Math.max(120, spacing);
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

    window.setTimeout(() => {
      didDragRef.current = false;
    }, 60);
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (total <= 1) return;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 4) {
      positionRef.current += e.deltaX / Math.max(200, BASE_SHOE_SIZE[tier].spacing);
      targetRef.current = Math.round(positionRef.current);
      modeRef.current = 'settle';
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
    setDetailsView('side');
    if (onViewDetails) onViewDetails(shoe);
    setDetailsOpen(true);
  };

  const handleAddToCart = async () => {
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
  };

  const whatsappNumber =
    (settings?.whatsapp_number || '923709317114').replace(/[^0-9]/g, '') || '923709317114';

  const whatsappUrl = useMemo(() => {
    if (!activeShoe) return '#';
    const msg = `Assalam-o-Alaikum Outfits By KD, I would like to order "${activeShoe.name}" (Size: EU ${selectedSize}) — ${formatMoney(activeShoe.price, currency)}.`;
    return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(msg)}`;
  }, [activeShoe, selectedSize, currency, whatsappNumber]);

  const { w: shoeW, h: shoeH } = BASE_SHOE_SIZE[tier];
  const stageHeight = tier === 'mobile' ? 245 : tier === 'tablet' ? 290 : 325;
  const accentColor = activeShoe?.accentColor || '#FF4F87';

  return (
    <section
      ref={sectionRef}
      aria-label={heading}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      style={{ background }}
      className="relative w-full overflow-hidden text-white py-12 md:py-16 select-none focus:outline-none"
    >
      {/* Subtle dark vignette around edges */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          background:
            'radial-gradient(ellipse 90% 85% at 50% 48%, transparent 40%, rgba(7, 6, 10, 0.72) 100%)',
        }}
      />

      {/* Soft color spotlight behind active center shoe */}
      {showCenterGlow && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 transition-all duration-700"
          style={{
            background: `radial-gradient(ellipse 42% 48% at 50% 50%, ${accentColor}2E 0%, ${accentColor}0D 48%, transparent 78%)`,
          }}
        />
      )}

      {/* Section Heading */}
      <div className="relative z-10 mx-auto w-full max-w-[1440px] px-4 md:px-[24px] text-center mb-6 md:mb-8">
        <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-white/55">
          Outfits By KD · Footwear Studio
        </p>
        <h2 className="mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight text-white">
          {heading}
        </h2>
        <p className="mt-1.5 text-xs text-white/55">{subtitle}</p>
      </div>

      {/* 2.5D Floating Arc Carousel Stage (NO left/right arrow buttons) */}
      <div
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishDrag(e, false)}
        onPointerCancel={(e) => finishDrag(e, true)}
        onWheel={handleWheel}
        style={{ height: `${stageHeight}px`, touchAction: 'pan-y' }}
        className="relative z-10 w-full flex items-center justify-center cursor-grab active:cursor-grabbing overflow-hidden"
      >
        {/* Animated center glow pool beneath the front shoe */}
        {showCenterGlow && (
          <div
            ref={glowRef}
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 bottom-6 -translate-x-1/2 h-14 w-[280px] sm:w-[360px] rounded-full blur-[28px] transition-colors duration-700"
            style={{
              background: `radial-gradient(ellipse at center, ${accentColor}AA 0%, ${accentColor}22 58%, transparent 80%)`,
              opacity: 0.48,
            }}
          />
        )}

        {shoes.map((shoe, idx) => {
          const isCenter = idx === activeIndex;
          const isNearby = Math.abs(wrappedDelta(idx, activeIndex, total)) <= 1.5;
          const failed = failedImages[shoe.id] || !shoe.image;

          return (
            <div
              key={shoe.id}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              style={{
                width: `${shoeW}px`,
                height: `${shoeH + 34}px`,
                willChange: 'transform, opacity',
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
                ref={(el) => {
                  floatRefs.current[idx] = el;
                }}
                style={{ width: `${shoeW}px`, height: `${shoeH}px`, willChange: 'transform' }}
                className="flex items-center justify-center"
              >
                <div
                  ref={(el) => {
                    tiltRefs.current[idx] = el;
                  }}
                  style={{ willChange: 'transform' }}
                  className="h-full w-full flex items-center justify-center"
                >
                  {failed ? (
                    <div className="flex h-full w-full items-center justify-center rounded-xl border border-white/10 bg-white/5 text-xs text-white/60">
                      {shoe.name}
                    </div>
                  ) : (
                    <img
                      src={shoe.image}
                      alt={shoe.name}
                      width={shoeW}
                      height={shoeH}
                      draggable={false}
                      loading={isNearby ? 'eager' : 'lazy'}
                      decoding="async"
                      fetchPriority={isCenter ? 'high' : 'auto'}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedImages((prev) => ({ ...prev, [shoe.id]: true }))
                      }
                      className="h-full w-full object-contain select-none pointer-events-none drop-shadow-[0_22px_28px_rgba(0,0,0,0.6)]"
                    />
                  )}
                </div>
              </div>

              {/* Dynamic contact shadow */}
              <div
                ref={(el) => {
                  shadowRefs.current[idx] = el;
                }}
                aria-hidden="true"
                className="mt-2 h-3 w-[68%] rounded-full blur-[6px]"
                style={{
                  background:
                    'radial-gradient(ellipse at center, rgba(0,0,0,0.75) 0%, rgba(0,0,0,0.22) 55%, transparent 80%)',
                }}
              />
            </div>
          );
        })}
      </div>

      {/* Price Only Below Carousel + Dots */}
      {activeShoe && (
        <div className="relative z-10 mx-auto w-full max-w-[1440px] px-4 md:px-[24px] mt-4 flex flex-col items-center gap-4">
          <p className="text-lg sm:text-xl font-semibold tabular-nums text-white">
            {formatMoney(activeShoe.price, currency)}
          </p>

          {total > 1 && (
            <div className="flex items-center justify-center gap-2" data-no-drag="true">
              {shoes.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`View ${s.name}`}
                  onClick={() => goToIndex(idx)}
                  className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                    idx === activeIndex
                      ? 'w-7 bg-white'
                      : 'w-2 bg-white/30 hover:bg-white/60'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Shared Light Slide-In Details Drawer (matches clothing showcase drawer) */}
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
                className="showcase-outer-3d relative mx-auto w-full h-[220px] sm:h-[245px] max-w-[260px] cursor-grab active:cursor-grabbing select-none rounded-xl border border-[#F0F1F3] bg-[#FAFAF9] px-4 py-3"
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
                  const snapAngle = showBack ? 180 : nextView === 'side' ? -16 : 0;
                  dd.currentAngle = snapAngle;
                  if (detailsRotatorRef.current) {
                    detailsRotatorRef.current.style.transition = prefersReducedMotion
                      ? 'none'
                      : 'transform 500ms cubic-bezier(0.22, 1, 0.36, 1)';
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
                        style={{ transform: 'scaleX(-1)' }}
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
              <span className="text-2xl font-semibold tabular-nums text-[#1F2937]">
                {formatMoney(activeShoe.price, currency)}
              </span>
              <span className="text-xs capitalize text-[#6B7280]">
                {activeShoe.materialFinish || 'leather'}
              </span>
            </div>

            {/* Sizes (EU) */}
            <div className="space-y-2">
              <span className="block text-xs uppercase tracking-[0.14em] text-[#6B7280]">
                Select Size (EU) · {selectedSize}
              </span>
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
