import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, MessageCircle, RotateCcw, Truck } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { apiFetch } from '../utils/api';
import {
  getHeroFocalPoint,
  getHeroSlideButtons,
  normalizeHeroConfig,
  resolveHeroBannerSources,
  resolveHeroButtonColors,
} from '../utils/themeDefaults';
import { getReturnDays } from '../utils/returnPolicy';
import { buildImageSrcSet, optimizeImageUrl } from '../utils/imageOptimize';
import { Button, ProductCard, ProductCardSkeleton, ProductImage, RatingStars, Skeleton, Tabs, isBagKeyword, isFootwearImageUrl, isFootwearKeyword, resolveCleanProductImageUrl } from '../components/ui/DesignSystem';
import type { BlogPost, HeroSlide, HomepageSection, Product, Review } from '../types/store';

import { CollectionShowcase } from '../components/storefront/CollectionShowcase';

const loadShoeShowcase3D = () =>
  import('../components/showcase/ShoeShowcase3D').then((m) => ({ default: m.ShoeShowcase3D }));
const loadRotateCardsShowcase = () =>
  import('../components/showcase/RotateCardsShowcase').then((m) => ({ default: m.RotateCardsShowcase }));

const LazyShoeShowcase3D = lazy(loadShoeShowcase3D);
const LazyRotateCardsShowcase = lazy(loadRotateCardsShowcase);

function RevealSection({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={className}>{children}</div>;
}

function CountdownClock({ targetIso }: { targetIso: string }) {
  const [remaining, setRemaining] = useState({ d: 2, h: 14, m: 30, s: 0 });
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(true);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => setInView(entries.some((e) => e.isIntersecting)),
      { rootMargin: '80px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const update = () => {
      const diff = Math.max(0, new Date(targetIso).getTime() - Date.now());
      const d = Math.floor(diff / (1000 * 60 * 60 * 24));
      const h = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const m = Math.floor((diff / (1000 * 60)) % 60);
      const s = Math.floor((diff / 1000) % 60);
      setRemaining({ d, h, m, s });
    };
    update();
    if (!inView) return;
    const timer = setInterval(() => {
      if (!document.hidden) update();
    }, 1000);
    return () => clearInterval(timer);
  }, [targetIso, inView]);

  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <div ref={rootRef} className="inline-flex items-center gap-2.5 font-mono tabular-nums text-sm">
      {[
        { label: 'Days', val: pad(remaining.d) },
        { label: 'Hrs', val: pad(remaining.h) },
        { label: 'Min', val: pad(remaining.m) },
        { label: 'Sec', val: pad(remaining.s) },
      ].map((unit) => (
        <div key={unit.label} className="flex flex-col items-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-3 py-2 min-w-[54px] shadow-[var(--shadow)]">
          <span className="text-lg font-semibold text-[var(--text)]">{unit.val}</span>
          <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">{unit.label}</span>
        </div>
      ))}
    </div>
  );
}

const HEADING_SIZE_CLASS: Record<HeroSlide['fontSize'], string> = {
  sm: 'text-[clamp(1.65rem,3.3vw,2.75rem)]',
  md: 'text-[clamp(1.9rem,4.1vw,3.4rem)]',
  lg: 'text-[clamp(2.1rem,5vw,4.25rem)]',
  xl: 'text-[clamp(2.35rem,5.8vw,4.9rem)]',
};

const HERO_SLIDE_DURATION_MS = 680;

function HeroBannerSlider({ section, navigate }: { section: HomepageSection; navigate: (to: string) => void }) {
  const { slides, slider } = normalizeHeroConfig(section);
  const visibleSlides = slides.filter((s) => s.visible !== false);
  const baseSlides = visibleSlides.length > 0 ? visibleSlides : slides;
  const realImageSlides = baseSlides.filter((s) => !resolveHeroBannerSources(s).isBothEmpty);
  const activeSlides = realImageSlides.length > 0 ? realImageSlides : baseSlides;
  const [slideState, setSlideState] = useState<{
    currentIdx: number;
    prevIdx: number | null;
    direction: 'next' | 'prev';
    animKey: number;
  }>({ currentIdx: 0, prevIdx: null, direction: 'next', animKey: 0 });
  const [preloadOthers, setPreloadOthers] = useState(false);
  const [heroInView, setHeroInView] = useState(true);
  const [mobileAspectById, setMobileAspectById] = useState<Record<string, number>>({});
  const heroRef = useRef<HTMLElement | null>(null);
  const touchStartX = useRef<number | null>(null);
  const transitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const recordMobileAspect = useCallback((slideId: string, img: HTMLImageElement | null) => {
    if (!img || !img.naturalWidth || !img.naturalHeight) return;
    const rawRatio = img.naturalWidth / img.naturalHeight;
    if (!Number.isFinite(rawRatio) || rawRatio <= 0) return;
    const clampedRatio = Math.max(0.56, Math.min(1.8, rawRatio));
    setMobileAspectById((prev) =>
      prev[slideId] && Math.abs(prev[slideId] - clampedRatio) < 0.01
        ? prev
        : { ...prev, [slideId]: clampedRatio }
    );
  }, []);

  useEffect(() => {
    const el = heroRef.current;
    if (!el) return;
    const imgs = el.querySelectorAll<HTMLImageElement>('img[data-mobile-slide-id]');
    imgs.forEach((img) => {
      if (img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const sid = img.getAttribute('data-mobile-slide-id');
        if (sid) recordMobileAspect(sid, img);
      }
    });
  }, [activeSlides.length, recordMobileAspect]);

  useEffect(() => {
    const el = heroRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => setHeroInView(entries.some((e) => e.isIntersecting)),
      { threshold: 0.05 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const slideIdx = slideState.currentIdx >= activeSlides.length ? 0 : slideState.currentIdx;

  const goToSlide = useCallback(
    (targetIdx: number, direction: 'next' | 'prev') => {
      if (activeSlides.length <= 1) return;
      const safeTarget = ((targetIdx % activeSlides.length) + activeSlides.length) % activeSlides.length;
      setSlideState((prev) => {
        const cur = prev.currentIdx >= activeSlides.length ? 0 : prev.currentIdx;
        if (safeTarget === cur) return prev;
        return {
          currentIdx: safeTarget,
          prevIdx: cur,
          direction,
          animKey: prev.animKey + 1,
        };
      });
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = setTimeout(() => {
        setSlideState((prev) => (prev.prevIdx === null ? prev : { ...prev, prevIdx: null }));
      }, HERO_SLIDE_DURATION_MS + 40);
    },
    [activeSlides.length]
  );

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
    };
  }, []);

  const slidesSignature = activeSlides
    .map((s) => `${s.id}|${s.heroBannerDesktop || ''}|${s.heroBannerMobile || ''}`)
    .join(';;');

  // Preload non-active hero slides shortly after mount so transitions never blink or flash
  useEffect(() => {
    if (activeSlides.length <= 1) return;
    if (typeof navigator !== 'undefined' && (navigator as any).connection?.saveData) return;
    const timer = setTimeout(() => {
      setPreloadOthers(true);
      activeSlides.slice(1).forEach((s) => {
        const { displayDesktop, displayMobile } = resolveHeroBannerSources(s);
        if (typeof window === 'undefined') return;
        const src = window.innerWidth >= 768 ? displayDesktop : displayMobile;
        if (src) {
          const img = new Image();
          img.decoding = 'async';
          img.src = optimizeImageUrl(src, window.innerWidth >= 768 ? 1440 : 768);
        }
      });
    }, 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slidesSignature]);

  useEffect(() => {
    if (slideState.currentIdx >= activeSlides.length) {
      setSlideState({ currentIdx: 0, prevIdx: null, direction: 'next', animKey: 0 });
    }
  }, [activeSlides.length, slideState.currentIdx]);

  useEffect(() => {
    if (!slider.autoplay || activeSlides.length <= 1 || !heroInView) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      setSlideState((prev) => {
        const cur = prev.currentIdx >= activeSlides.length ? 0 : prev.currentIdx;
        const next = (cur + 1) % activeSlides.length;
        return {
          currentIdx: next,
          prevIdx: cur,
          direction: 'next',
          animKey: prev.animKey + 1,
        };
      });
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = setTimeout(() => {
        setSlideState((prev) => (prev.prevIdx === null ? prev : { ...prev, prevIdx: null }));
      }, HERO_SLIDE_DURATION_MS + 40);
    }, Math.max(2000, slider.speedMs));
    return () => clearInterval(timer);
  }, [slider.autoplay, slider.speedMs, activeSlides.length, heroInView]);

  if (activeSlides.length === 0) return null;

  const currentSlideForRatio = activeSlides[slideIdx];
  const currentMobileRatio = currentSlideForRatio ? mobileAspectById[currentSlideForRatio.id] : undefined;
  const mobileHeightCss = currentMobileRatio
    ? `${Math.round((100 / currentMobileRatio) * 10) / 10}vw`
    : undefined;

  return (
    <section
      ref={heroRef}
      style={
        {
          ['--hero-h-mobile' as any]: `${slider.heightMobileVh}svh`,
          ['--hero-h-tablet' as any]: `${slider.heightTabletVh}svh`,
          ['--hero-h-desktop' as any]: `${slider.heightDesktopVh}svh`,
          ...(mobileHeightCss ? { ['--hero-mob-h' as any]: mobileHeightCss } : {}),
        } as React.CSSProperties
      }
      className="hero-banner-stage relative w-full overflow-hidden bg-[var(--off-white)] select-none border-b border-[var(--border)]"
      onTouchStart={(e) => {
        const t = e.touches[0];
        touchStartX.current = t?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null || activeSlides.length <= 1) return;
        const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
        const delta = endX - touchStartX.current;
        touchStartX.current = null;
        if (Math.abs(delta) > 40) {
          if (delta < 0) {
            goToSlide(slideIdx + 1, 'next');
          } else {
            goToSlide(slideIdx - 1, 'prev');
          }
        }
      }}
    >
      {activeSlides.map((slide, idx) => {
        const isCurrent = idx === slideIdx;
        const isPrev = slideState.prevIdx !== null && idx === slideState.prevIdx;
        const isAnimating = slideState.prevIdx !== null && (isCurrent || isPrev);
        const { displayDesktop, displayMobile } = resolveHeroBannerSources(slide);
        const desktopFocal = getHeroFocalPoint(slide, 'desktop');
        const mobileFocal = getHeroFocalPoint(slide, 'mobile');

        const verticalClass =
          slide.verticalAlign === 'top'
            ? 'items-start pt-14 sm:pt-20 pb-10'
            : slide.verticalAlign === 'middle'
            ? 'items-center py-12'
            : 'items-end pt-12 pb-8 md:pb-[52px]';

        const rawText = (slide.textColor || '').trim().toLowerCase();
        const isDefaultOrWhite =
          !rawText ||
          rawText === '#fff' ||
          rawText === '#ffffff' ||
          rawText === '#f2efe9' ||
          rawText === '#faf9f6' ||
          rawText === '#f7f7f8' ||
          rawText === '#1f2937';
        const effectiveTextColor = isDefaultOrWhite ? '#EAE7E1' : slide.textColor;

        let slideMotionClass = 'opacity-0 pointer-events-none z-0';
        if (isCurrent) {
          slideMotionClass = isAnimating
            ? slideState.direction === 'next'
              ? 'z-[2] hero-slide-in-right'
              : 'z-[2] hero-slide-in-left'
            : 'z-[2]';
        } else if (isPrev) {
          slideMotionClass =
            slideState.direction === 'next'
              ? 'z-[1] pointer-events-none hero-slide-out-left'
              : 'z-[1] pointer-events-none hero-slide-out-right';
        }

        const shouldLoadEager = idx === 0 || isCurrent || isPrev || preloadOthers;

        return (
          <div
            key={`${slide.id}-${isCurrent || isPrev ? slideState.animKey : 'idle'}`}
            aria-hidden={!isCurrent}
            className={`absolute inset-0 flex ${verticalClass} overflow-hidden ${slideMotionClass}`}
          >
            {/* Background image layer */}
            <div className="absolute inset-0 overflow-hidden">
            {/* Desktop / PC hero image ONLY with independent PC focal point */}
            {displayDesktop ? (
              <img
                src={optimizeImageUrl(displayDesktop, 1440)}
                srcSet={buildImageSrcSet(displayDesktop, [768, 1024, 1280, 1440, 1920])}
                sizes="100vw"
                alt={slide.heading || section.title}
                width={1440}
                height={900}
                loading={shouldLoadEager ? 'eager' : 'lazy'}
                decoding={idx === 0 ? 'sync' : 'async'}
                fetchPriority={idx === 0 ? 'high' : 'auto'}
                referrerPolicy="no-referrer"
                style={
                  slide.fit === 'cover'
                    ? { objectPosition: `${desktopFocal.x}% ${desktopFocal.y}%` }
                    : undefined
                }
                className={`hidden md:block absolute inset-0 h-full w-full ${
                  isCurrent ? 'hero-slow-zoom ' : ''
                }${slide.fit === 'contain' ? 'object-contain bg-[var(--off-white)]' : 'object-cover'}`}
              />
            ) : (
              <div
                className="hidden md:block absolute inset-0 h-full w-full bg-[var(--off-white)]"
                aria-hidden="true"
              />
            )}

            {/* Mobile hero image ONLY — fills cleanly at its real aspect ratio with independent Mobile focal point */}
            {displayMobile ? (
              <img
                src={optimizeImageUrl(displayMobile, 768)}
                srcSet={buildImageSrcSet(displayMobile, [400, 640, 768, 960])}
                sizes="100vw"
                alt={slide.heading || section.title}
                width={768}
                height={960}
                loading={shouldLoadEager ? 'eager' : 'lazy'}
                decoding={idx === 0 ? 'sync' : 'async'}
                fetchPriority={idx === 0 ? 'high' : 'auto'}
                referrerPolicy="no-referrer"
                data-mobile-slide-id={slide.id}
                onLoad={(e) => recordMobileAspect(slide.id, e.currentTarget)}
                style={{ objectPosition: `${mobileFocal.x}% ${mobileFocal.y}%` }}
                className="block md:hidden absolute inset-0 h-full w-full object-cover"
              />
            ) : (
              <div
                className="block md:hidden absolute inset-0 h-full w-full bg-[var(--off-white)]"
                aria-hidden="true"
              />
            )}
            </div>

            {/* Slide Content */}
            <div className="relative z-10 mx-auto w-full max-w-[1440px] px-4 md:px-[24px] lg:px-12">
              <div
                className="flex flex-col items-start text-left gap-4 sm:gap-5 max-w-2xl mr-auto ml-0"
                style={{ color: effectiveTextColor }}
              >
                {idx === 0 ? (
                  <h1
                    className={`${HEADING_SIZE_CLASS[slide.fontSize || 'lg']} font-semibold leading-[1.08] tracking-tight [text-wrap:balance]`}
                    style={{
                      color: effectiveTextColor,
                      textShadow: isDefaultOrWhite ? '0 2px 14px rgba(0, 0, 0, 0.38)' : 'none',
                    }}
                  >
                    {slide.heading}
                  </h1>
                ) : (
                  <h2
                    className={`${HEADING_SIZE_CLASS[slide.fontSize || 'lg']} font-semibold leading-[1.08] tracking-tight [text-wrap:balance]`}
                    style={{
                      color: effectiveTextColor,
                      textShadow: isDefaultOrWhite ? '0 2px 14px rgba(0, 0, 0, 0.38)' : 'none',
                    }}
                  >
                    {slide.heading}
                  </h2>
                )}
                {(() => {
                  const slideButtons = getHeroSlideButtons(slide).filter((b) => String(b.text || '').trim().length > 0);
                  if (slideButtons.length === 0) return null;
                  return (
                    <div className="flex flex-wrap items-center justify-start gap-3 pt-1">
                      {slideButtons.map((btn) => {
                        const btnColors = resolveHeroButtonColors(btn, effectiveTextColor);
                        return (
                          <button
                            key={btn.id}
                            type="button"
                            tabIndex={isCurrent ? 0 : -1}
                            onClick={() => navigate(btn.link || '/shop')}
                            style={btnColors}
                            className="inline-flex items-center gap-2.5 rounded-[var(--radius)] border px-7 py-3.5 text-xs font-semibold uppercase tracking-[0.14em] hover:opacity-90 transition-opacity duration-200 cursor-pointer"
                          >
                            <span>{btn.text}</span>
                            {btn.showArrow !== false && <ArrowRight className="h-4 w-4" />}
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        );
      })}

      {/* Slider Arrows */}
      {slider.showArrows && activeSlides.length > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous banner slide"
            onClick={() => goToSlide(slideIdx - 1, 'prev')}
            className="keep-round hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 z-20 h-10 w-10 items-center justify-center border border-[var(--border)] bg-[var(--white)]/95 text-[var(--text)] hover:border-[var(--dark)] hover:bg-[var(--off-white)] shadow-[var(--shadow)] transition-colors cursor-pointer"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="Next banner slide"
            onClick={() => goToSlide(slideIdx + 1, 'next')}
            className="keep-round hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 h-10 w-10 items-center justify-center border border-[var(--border)] bg-[var(--white)]/95 text-[var(--text)] hover:border-[var(--dark)] hover:bg-[var(--off-white)] shadow-[var(--shadow)] transition-colors cursor-pointer"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      {/* Bar Dots */}
      {slider.showDots && activeSlides.length > 1 && (
        <div className="absolute bottom-5 inset-x-0 z-20 flex items-center justify-center gap-2">
          {activeSlides.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              aria-label={`Go to slide ${idx + 1}`}
              onClick={() => goToSlide(idx, idx > slideIdx ? 'next' : 'prev')}
              className={`h-1 w-8 rounded-full origin-center transition-[transform,opacity,background-color] duration-200 cursor-pointer ${
                idx === slideIdx ? 'scale-x-100 bg-[var(--ivory)]' : 'scale-x-[0.375] bg-[var(--ivory)]/40 hover:bg-[var(--ivory)]/75'
              }`}
            />
          ))}
        </div>
      )}
    </section>
  );
}

type HomeDataPayload = {
  featuredProducts: Product[];
  newArrivals: Product[];
  bestSellers: Product[];
  reviews: Array<Review & { product_slug?: string }>;
  blogPosts: BlogPost[];
};

const HOME_CACHE_STORAGE_KEY = 'obkd_home_cache_v1';
let cachedHomePayload: { data: HomeDataPayload; fetchedAt: number } | null = null;

function isValidRecord(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeProducts(raw: unknown): Product[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isValidRecord).map((p) => ({
    ...p,
    variants: Array.isArray(p.variants) ? p.variants : [],
    images: Array.isArray(p.images) ? p.images : [],
    options: Array.isArray(p.options) ? p.options : [],
  })) as Product[];
}

function sanitizeHomePayload(raw: unknown): HomeDataPayload | null {
  if (!isValidRecord(raw)) return null;
  const featured = sanitizeProducts(raw.featuredProducts);
  const arrivals = sanitizeProducts(raw.newArrivals);
  const best = sanitizeProducts(raw.bestSellers);
  const reviews = Array.isArray(raw.reviews) ? (raw.reviews.filter(isValidRecord) as Array<Review & { product_slug?: string }>) : [];
  const blogPosts = Array.isArray(raw.blogPosts) ? (raw.blogPosts.filter(isValidRecord) as BlogPost[]) : [];

  return {
    featuredProducts: featured,
    newArrivals: arrivals,
    bestSellers: best,
    reviews,
    blogPosts,
  };
}

function readInitialHomePayload(): { data: HomeDataPayload; fetchedAt: number } | null {
  if (cachedHomePayload) return cachedHomePayload;
  try {
    const raw = window.localStorage.getItem(HOME_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!isValidRecord(parsed) || !isValidRecord(parsed.data) || typeof parsed.fetchedAt !== 'number' || !Number.isFinite(parsed.fetchedAt)) {
      window.localStorage.removeItem(HOME_CACHE_STORAGE_KEY);
      return null;
    }
    const sanitized = sanitizeHomePayload(parsed.data);
    if (!sanitized) {
      window.localStorage.removeItem(HOME_CACHE_STORAGE_KEY);
      return null;
    }
    const entry = { data: sanitized, fetchedAt: parsed.fetchedAt };
    cachedHomePayload = entry;
    return entry;
  } catch {
    try {
      window.localStorage.removeItem(HOME_CACHE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  return null;
}

function buildEmptyHomeData(): HomeDataPayload {
  return {
    featuredProducts: [],
    newArrivals: [],
    bestSellers: [],
    reviews: [],
    blogPosts: [],
  };
}

function saveHomePayload(data: HomeDataPayload): void {
  const entry = { data, fetchedAt: Date.now() };
  cachedHomePayload = entry;
  try {
    window.localStorage.setItem(HOME_CACHE_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore quota errors
  }
}

export function HomePage() {
  const { homepageSections, loadingBootstrap, collections, settings, navigate, showToast } = useStore();
  const initialHome = typeof window !== 'undefined' ? readInitialHomePayload() : null;
  const [loading, setLoading] = useState<boolean>(false);
  const [data, setData] = useState<HomeDataPayload>(() =>
    initialHome ? initialHome.data : buildEmptyHomeData()
  );
  const [catalogTab, setCatalogTab] = useState<'new' | 'best'>('new');
  const [newsletterEmail, setNewsletterEmail] = useState('');

  useEffect(() => {
    let cancelled = false;
    const loadHome = async (usePrefetch: boolean) => {
      try {
        let res: any = null;
        if (usePrefetch && (window as any).__OBKD_PREFETCH__?.home) {
          const prefetchedPromise = (window as any).__OBKD_PREFETCH__.home;
          (window as any).__OBKD_PREFETCH__.home = null;
          res = await prefetchedPromise;
        }
        if (!res) {
          const resp = await fetch(`/api/home?_t=${Date.now()}`, { cache: 'no-store' });
          if (resp.ok) res = await resp.json();
        }
        if (!cancelled && res && typeof res === 'object') {
          if (res.degraded) return;
          const nextData = sanitizeHomePayload(res);
          if (nextData) {
            saveHomePayload(nextData);
            setData(nextData);
          }
        }
      } catch {
        // Keep currently rendered state on transient network failure
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadHome(true);
    const onCatalogUpdated = () => {
      cachedHomePayload = null;
      try {
        window.localStorage.removeItem(HOME_CACHE_STORAGE_KEY);
      } catch {
        // ignore
      }
      loadHome(false);
    };
    window.addEventListener('obkd:catalog-updated', onCatalogUpdated);
    // Preload the remaining showcase chunks right away so scrolling never stalls on blank space
    loadShoeShowcase3D().catch(() => {});
    loadRotateCardsShowcase().catch(() => {});
    return () => {
      cancelled = true;
      window.removeEventListener('obkd:catalog-updated', onCatalogUpdated);
    };
  }, []);

  const handleNewsletter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newsletterEmail) return;
    try {
      const res = await apiFetch<{ message: string }>('/api/newsletter', {
        method: 'POST',
        body: JSON.stringify({ email: newsletterEmail }),
      });
      showToast(res.message, 'success');
      setNewsletterEmail('');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  if (loading || (loadingBootstrap && homepageSections.length === 0)) {
    return (
      <div className="space-y-[40px] md:space-y-[56px] lg:space-y-[80px] pb-16">
        <Skeleton className="min-h-[70svh] lg:min-h-[86svh] w-full rounded-none bg-[var(--off-white)] border-b border-[var(--border)]" />
        <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] space-y-6">
          <div className="flex flex-col items-center gap-3">
            <Skeleton className="h-3 w-36" />
            <Skeleton className="h-8 w-64" />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-[12px] md:gap-0 border-y border-[var(--border)]">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="aspect-[3/4] w-full rounded-none border border-[var(--border)] md:border-y-0" />
            ))}
          </div>
        </div>
        <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] space-y-6">
          <Skeleton className="h-7 w-56" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-[12px] md:gap-[20px]">
            {[1, 2, 3, 4].map((i) => (
              <ProductCardSkeleton key={i} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  const returnDays = getReturnDays(settings);
  const whatsappNumber = settings?.whatsapp_number || '923709317114';

  const visibleSections = homepageSections.filter((s) => s.is_visible);
  if (visibleSections.length === 0) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] store-section">
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-10 text-center space-y-4">
          <p className="text-[11px] uppercase tracking-[0.2em] text-[var(--text-muted)]">Outfits By KD</p>
          <h1 className="text-3xl font-semibold text-[var(--text)]">Crafted for Warm Days &amp; Quiet Evenings</h1>
          <p className="text-sm text-[var(--text-muted)] max-w-lg mx-auto">
            Explore our collection of tailored cotton kurtas, linen overshirts, handwoven shawls, and artisanal leather footwear.
          </p>
          <div className="pt-2">
            <Button onClick={() => navigate('/shop')}>Browse All Pieces</Button>
          </div>
        </div>
      </div>
    );
  }

  let sectionBandCursor = 0; // tracks alternation starting immediately after RotateCardsShowcase (ivory)
  const nextBandBg = () => {
    const bg = sectionBandCursor % 2 === 0 ? 'bg-[var(--white)]' : 'bg-[var(--ivory)]';
    sectionBandCursor += 1;
    return bg;
  };

  return (
    <div className="w-full">
      {homepageSections.map((section) => {
        if (!section.is_visible) return null;

        switch (section.type) {
          case 'hero':
            return (
              <div key={section.id} className="w-full">
                <HeroBannerSlider section={section} navigate={navigate} />
                <div className="w-full border-b border-[var(--border)] bg-[var(--beige)]">
                  <div className="mx-auto max-w-[1440px] px-2.5 sm:px-[24px] py-3.5 sm:py-4 flex flex-nowrap items-center justify-between sm:justify-center gap-1.5 sm:gap-8 md:gap-14">
                    <div className="flex items-center gap-1 sm:gap-2.5 shrink-0 whitespace-nowrap">
                      <Truck className="h-3.5 w-3.5 sm:h-[18px] sm:w-[18px] shrink-0 text-[var(--text)]" strokeWidth={1.6} />
                      <span className="text-[10px] sm:text-xs font-semibold normal-case sm:uppercase tracking-tight sm:tracking-[0.12em] text-[var(--text)]">
                        Delivery All Pakistan
                      </span>
                    </div>
                    <span className="h-3.5 w-px shrink-0 bg-[var(--border)]" aria-hidden="true" />
                    <div className="flex items-center gap-1 sm:gap-2.5 shrink-0 whitespace-nowrap">
                      <RotateCcw className="h-3.5 w-3.5 sm:h-[18px] sm:w-[18px] shrink-0 text-[var(--text)]" strokeWidth={1.6} />
                      <span className="text-[10px] sm:text-xs font-semibold normal-case sm:uppercase tracking-tight sm:tracking-[0.12em] text-[var(--text)]">
                        {returnDays} Day Exchange
                      </span>
                    </div>
                    <span className="h-3.5 w-px shrink-0 bg-[var(--border)]" aria-hidden="true" />
                    <a
                      href={`https://wa.me/${whatsappNumber}?text=${encodeURIComponent('Assalam-o-Alaikum, I want to confirm my order at Outfits By KD.')}`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 sm:gap-2.5 shrink-0 whitespace-nowrap group"
                    >
                      <MessageCircle className="h-3.5 w-3.5 sm:h-[18px] sm:w-[18px] shrink-0 text-[var(--text)]" strokeWidth={1.6} />
                      <span className="text-[10px] sm:text-xs font-semibold normal-case sm:uppercase tracking-tight sm:tracking-[0.12em] text-[var(--text)] group-hover:text-[var(--text-muted)] transition-colors">
                        Confirm on WhatsApp
                      </span>
                    </a>
                  </div>
                </div>
                <CollectionShowcase embedded />
                <div className="w-full bg-[var(--white)] border-t border-[var(--border)]">
                  <Suspense fallback={<div className="min-h-[360px] w-full bg-[var(--white)]" aria-hidden="true" />}>
                    <LazyShoeShowcase3D background="var(--white)" />
                  </Suspense>
                </div>
                <div className="w-full bg-[var(--ivory)] border-t border-[var(--border)]">
                  <Suspense fallback={<div className="min-h-[420px] w-full bg-[var(--ivory)]" aria-hidden="true" />}>
                    <LazyRotateCardsShowcase />
                  </Suspense>
                </div>
              </div>
            );

          case 'collections': {
            const bandBg = nextBandBg();
            return (
              <RevealSection key={section.id}>
                <div className={`w-full ${bandBg} border-t border-[var(--border)] store-section`}>
                  {/* Intro Text Block Between Showcases and Collections */}
                  <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] pb-[24px] md:pb-[32px] lg:pb-[40px] text-center">
                    <p className="font-subheading text-[11px] font-medium uppercase tracking-[0.2em] text-[var(--text-muted)]">
                      Outfits By KD Atelier
                    </p>
                    <h2 className="text-2xl sm:text-3xl lg:text-4xl font-semibold text-[var(--text)] mt-2.5 [text-wrap:balance]">
                      {section.title || 'Tailored Silhouettes for Every Season'}
                    </h2>
                    <span className="block mx-auto my-3.5 h-[1px] w-[40px] bg-[var(--border)]" aria-hidden="true" />
                    <p className="font-subheading text-sm text-[var(--text-muted)] max-w-xl mx-auto">
                      {section.subtitle || 'Quality fabrics crafted for comfort, quiet refinement, and everyday wear.'}
                    </p>
                  </div>

                  {/* Seamless 4-Column Collections Strip (Desktop & Tablet) / Mobile 2-Col */}
                  <section className="mx-auto max-w-[1440px] px-4 md:px-[24px]">
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
                      {collections
                        .filter((c) => c.slug !== 'all' && c.slug !== 'new-arrivals')
                        .slice(0, 4)
                        .map((col) => {
                          const cleanColImg = resolveCleanProductImageUrl(col.image);
                          const isFootwearCol =
                            isFootwearKeyword(col.slug) ||
                            isFootwearKeyword(col.title) ||
                            isFootwearImageUrl(cleanColImg);
                          const isBagCol =
                            isBagKeyword(col.slug) ||
                            isBagKeyword(col.title) ||
                            isBagKeyword(cleanColImg);
                          const isContainedCol = isFootwearCol || isBagCol;
                          return (
                            <button
                              key={col.id}
                              type="button"
                              onClick={() => navigate(`/collection/${encodeURIComponent(col.slug)}`)}
                              className="store-card group flex flex-col overflow-hidden text-left cursor-pointer"
                            >
                              <div className="relative aspect-[3/4] w-full overflow-hidden bg-transparent">
                                <ProductImage
                                  src={col.image}
                                  alt={col.title}
                                  fit={isContainedCol ? 'contain' : 'cover'}
                                  isFootwear={isFootwearCol}
                                  autoContainWide
                                  objectPosition={isContainedCol ? '50% 50%' : '50% 0%'}
                                  className="h-full w-full"
                                  imgClassName={
                                    isContainedCol
                                      ? 'transition-transform duration-700 ease-out group-hover:scale-[1.04]'
                                      : 'collection-desktop-tablet-img transition-transform duration-700 ease-out group-hover:scale-105'
                                  }
                                />
                              </div>
                              <div className="flex flex-1 flex-col justify-between gap-1.5 border-t border-[var(--border)] bg-[var(--white)] px-3.5 py-3 sm:px-4 sm:py-3.5">
                                <p className="text-xs sm:text-sm font-semibold uppercase tracking-[0.08em] text-[var(--text)] leading-snug line-clamp-2 break-words">
                                  {col.title}
                                </p>
                                <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--text-muted)] group-hover:text-[var(--text)] transition-colors">
                                  Shop Now →
                                </p>
                              </div>
                            </button>
                          );
                        })}
                    </div>
                  </section>
                </div>
              </RevealSection>
            );
          }

          case 'featured_products': {
            const bandBg = nextBandBg();
            return (
              <RevealSection key={section.id}>
                <div className={`w-full ${bandBg} border-t border-[var(--border)] store-section`}>
                  <section className="mx-auto max-w-[1440px] px-4 md:px-[24px] space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[var(--border)] pb-4">
                      <div>
                        <h2 className="text-2xl sm:text-3xl font-semibold text-[var(--text)]">{section.title}</h2>
                        <p className="font-subheading text-sm text-[var(--text-muted)] mt-1.5">{section.subtitle}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate('/shop')}
                        className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text)] hover:text-[var(--text-muted)] hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
                      >
                        Shop All Pieces →
                      </button>
                    </div>
                    {data.featuredProducts.length === 0 ? (
                      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] p-8 text-center text-sm text-[var(--text-muted)]">
                        New seasonal pieces are being added soon.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-[12px] md:gap-[20px]">
                        {data.featuredProducts.slice(0, 4).map((product) => (
                          <ProductCard key={product.id} product={product} />
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              </RevealSection>
            );
          }

          case 'sale_banner': {
            const bandBg = nextBandBg();
            return (
              <RevealSection key={section.id}>
                <div className={`w-full ${bandBg} border-t border-[var(--border)] store-section`}>
                  <section className="mx-auto max-w-[1440px] px-4 md:px-[24px]">
                    <div className="store-card px-6 py-10 sm:px-12 sm:py-12 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
                      <div className="space-y-2.5 max-w-xl">
                        <p className="font-subheading text-[11px] font-medium uppercase tracking-[0.18em] text-[var(--text-muted)]">Seasonal Archive · Code WELCOME10</p>
                        <h2 className="text-2xl sm:text-3xl font-semibold text-[var(--text)] [text-wrap:balance]">{section.title}</h2>
                        <p className="font-subheading text-sm text-[var(--text-muted)] leading-relaxed">{section.subtitle}</p>
                      </div>
                      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
                        {section.content?.saleEndsAt && <CountdownClock targetIso={section.content.saleEndsAt} />}
                        <Button
                          variant="primary"
                          size="lg"
                          onClick={() => navigate(section.content?.ctaUrl || '/collection/under-8000')}
                        >
                          {section.content?.ctaText || 'Shop Seasonal Edit'}
                        </Button>
                      </div>
                    </div>
                  </section>
                </div>
              </RevealSection>
            );
          }

          case 'new_arrivals': {
            const bandBg = nextBandBg();
            return (
              <RevealSection key={section.id}>
                <div className={`w-full ${bandBg} border-t border-[var(--border)] store-section`}>
                  <section className="mx-auto max-w-[1440px] px-4 md:px-[24px] space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
                      <div>
                        <h2 className="text-2xl sm:text-3xl font-semibold text-[var(--text)]">{section.title}</h2>
                        <p className="font-subheading text-sm text-[var(--text-muted)] mt-1.5">{section.subtitle}</p>
                      </div>
                      <Tabs
                        tabs={[
                          { id: 'new', label: 'New Arrivals' },
                          { id: 'best', label: 'Best Sellers' },
                        ]}
                        active={catalogTab}
                        onChange={(id) => setCatalogTab(id as 'new' | 'best')}
                      />
                    </div>
                    {(catalogTab === 'new' ? data.newArrivals : data.bestSellers).length === 0 ? (
                      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] p-8 text-center text-sm text-[var(--text-muted)]">
                        No products available in this section yet.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-[12px] md:gap-[20px]">
                        {(catalogTab === 'new' ? data.newArrivals : data.bestSellers).slice(0, 4).map((product) => (
                          <ProductCard key={product.id} product={product} />
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              </RevealSection>
            );
          }

          case 'best_sellers': {
            const bandBg = nextBandBg();
            return (
              <RevealSection key={section.id}>
                <div className={`w-full ${bandBg} border-t border-[var(--border)] store-section`}>
                  <section className="mx-auto max-w-[1440px] px-4 md:px-[24px] space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[var(--border)] pb-4">
                      <div>
                        <h2 className="text-2xl sm:text-3xl font-semibold text-[var(--text)]">{section.title}</h2>
                        <p className="font-subheading text-sm text-[var(--text-muted)] mt-1.5">{section.subtitle}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate('/shop?sort=best_selling')}
                        className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text)] hover:text-[var(--text-muted)] hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
                      >
                        Shop Best Sellers →
                      </button>
                    </div>
                    {data.bestSellers.length === 0 ? (
                      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] p-8 text-center text-sm text-[var(--text-muted)]">
                        Best sellers will appear here as orders arrive.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-[12px] md:gap-[20px]">
                        {data.bestSellers.slice(0, Number(section.content?.limit || 4)).map((product) => (
                          <ProductCard key={product.id} product={product} />
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              </RevealSection>
            );
          }

          case 'trust_badges':
            return null;

          case 'reviews': {
            // Ensure Reviews always sits on pure white per design spec
            sectionBandCursor = 1;
            const bandBg = 'bg-[var(--white)]';
            return (
              <RevealSection key={section.id}>
                <div className={`w-full ${bandBg} border-t border-[var(--border)] store-section`}>
                  <section className="mx-auto max-w-[1440px] px-4 md:px-[24px] space-y-10">
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
                      <div className="lg:col-span-7 space-y-5">
                        <div className="border-b border-[var(--border)] pb-3">
                          <h2 className="text-2xl font-semibold text-[var(--text)]">{section.title}</h2>
                          <p className="font-subheading text-sm text-[var(--text-muted)] mt-1.5">{section.subtitle}</p>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {data.reviews.slice(0, 4).map((rev) => (
                            <div key={rev.id} className="store-card p-5 space-y-3">
                              <RatingStars rating={rev.rating} />
                              <p className="text-sm font-semibold text-[var(--text)]">{rev.title || rev.product_title}</p>
                              <p className="text-xs leading-relaxed text-[var(--text-muted)]">{rev.body}</p>
                              <div className="pt-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                                <span className="inline-flex items-center gap-2">
                                  <span className="keep-round flex h-6 w-6 items-center justify-center border border-[var(--border)] bg-[var(--off-white)] text-[10px] font-semibold uppercase text-[var(--text)]">
                                    {(rev.author_name || 'P').slice(0, 1)}
                                  </span>
                                  <span>{rev.author_name}</span>
                                </span>
                                {rev.verified_purchase ? <span className="text-[var(--text)] font-medium">Verified Buyer</span> : null}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Journal Highlights */}
                      <div className="lg:col-span-5 space-y-5">
                        <div className="flex items-end justify-between border-b border-[var(--border)] pb-3">
                          <div>
                            <h2 className="text-2xl font-semibold text-[var(--text)]">Atelier Journal</h2>
                            <p className="font-subheading text-sm text-[var(--text-muted)] mt-1.5">Material notes &amp; craft stories.</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => navigate('/blog')}
                            className="text-xs font-semibold uppercase tracking-[0.1em] text-[var(--text)] hover:underline cursor-pointer"
                          >
                            Read All →
                          </button>
                        </div>
                        <div className="space-y-4">
                          {data.blogPosts.slice(0, 2).map((post) => (
                            <button
                              key={post.id}
                              type="button"
                              onClick={() => navigate(`/blog/${post.slug}`)}
                              className="store-card group flex gap-4 p-3 text-left w-full cursor-pointer"
                            >
                              <ProductImage src={post.cover_image} alt={post.title} width={96} height={80} className="h-20 w-24 shrink-0 rounded-[var(--radius)]" />
                              <div className="min-w-0 space-y-1">
                                <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">{post.author}</p>
                                <h3 className="text-sm font-semibold text-[var(--text)] group-hover:text-[var(--text-muted)] line-clamp-2 transition-colors">
                                  {post.title}
                                </h3>
                                <p className="text-xs text-[var(--text-muted)] line-clamp-1">{post.excerpt}</p>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </section>
                </div>
              </RevealSection>
            );
          }

          case 'newsletter': {
            sectionBandCursor = 0;
            return (
              <RevealSection key={section.id}>
                <div className="w-full bg-[var(--ivory)] border-t border-[var(--border)] store-section">
                  <section className="mx-auto max-w-[1440px] px-4 md:px-[24px]">
                    <div className="store-card px-6 py-10 sm:px-12 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                      <div className="max-w-lg space-y-1.5">
                        <h2 className="text-2xl font-semibold text-[var(--text)]">{section.title}</h2>
                        <p className="text-sm text-[var(--text-muted)]">{section.subtitle}</p>
                      </div>
                      <form onSubmit={handleNewsletter} className="flex flex-col sm:flex-row w-full md:w-auto gap-2">
                        <input
                          type="email"
                          required
                          value={newsletterEmail}
                          onChange={(e) => setNewsletterEmail(e.target.value)}
                          placeholder="Enter your email"
                          className="flex-1 md:w-72 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-4 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]/70 focus:border-[var(--dark)] focus:outline-none"
                        />
                        <Button type="submit">Join Dispatch</Button>
                      </form>
                    </div>
                  </section>
                </div>
              </RevealSection>
            );
          }

          default:
            return null;
        }
      })}
    </div>
  );
}
