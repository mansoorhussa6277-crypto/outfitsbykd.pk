import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { apiFetch, setCustomerMemoryToken } from '../utils/api';
import { trackAnalyticsEvent, TRANSLATIONS } from '../utils/format';
import { isDummyHeroImageUrl } from '../utils/themeDefaults';
import { applyTypographyToDocument, DEFAULT_TYPOGRAPHY } from '../utils/typography';
import {
  SEED_COLLECTIONS,
  SEED_HOMEPAGE_SECTIONS,
  SEED_MENUS,
  SEED_SETTINGS,
  SEED_SHIPPING_ZONES,
} from '../data/seedCatalog';
import type {
  CartItem,
  Collection,
  CurrencyCode,
  CustomerUser,
  HomepageSection,
  LangCode,
  MenuItem,
  Product,
  ProductVariant,
  SaleHighlight,
  ShippingZone,
  SiteSettings,
} from '../types/store';

export interface ToastItem {
  id: string;
  message: string;
  tone?: 'neutral' | 'success' | 'error';
}

interface StoreContextValue {
  routePath: string;
  navigate: (to: string, options?: { replace?: boolean; preserveScroll?: boolean }) => void;
  goBack: (fallback?: string) => void;
  loadingBootstrap: boolean;
  refreshBootstrap: () => Promise<void>;
  settings: SiteSettings | null;
  menus: { header: MenuItem[]; footerShop: MenuItem[]; footerHelp: MenuItem[] };
  homepageSections: HomepageSection[];
  collections: Collection[];
  shippingZones: ShippingZone[];
  saleHighlights: SaleHighlight[];
  customer: CustomerUser | null;
  guestSessionId: string;
  setCustomer: (c: CustomerUser | null, token?: string | null) => void;
  logoutCustomer: () => Promise<void>;
  cart: CartItem[];
  cartCount: number;
  cartSubtotal: number;
  cartNote: string;
  setCartNote: (note: string) => void;
  appliedDiscountCode: string;
  setAppliedDiscountCode: (code: string) => void;
  addToCart: (product: Product, variant: ProductVariant, quantity?: number, openDrawer?: boolean) => Promise<void>;
  updateCartQuantity: (variantId: number, quantity: number) => void;
  removeFromCart: (variantId: number) => void;
  clearCart: () => void;
  cartDrawerOpen: boolean;
  setCartDrawerOpen: (open: boolean) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  quickViewProduct: Product | null;
  setQuickViewProduct: (p: Product | null) => void;
  wishlistIds: number[];
  toggleWishlist: (productId: number) => Promise<void>;
  recentlyViewedIds: number[];
  recordProductView: (product: Product) => void;
  currency: CurrencyCode;
  setCurrency: (c: CurrencyCode) => void;
  lang: LangCode;
  setLang: (l: LangCode) => void;
  t: (key: string) => string;
  toasts: ToastItem[];
  showToast: (message: string, tone?: 'neutral' | 'success' | 'error') => void;
  dismissToast: (id: string) => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

const SCROLL_STORAGE_KEY = 'obkd_scroll_positions_v1';
const SCROLL_KEY_FIELD = '__obkdScrollKey';
const MAX_SCROLL_ENTRIES = 80;
const memoryScrollMap = new Map<string, number>();

function generateHistoryKey(): string {
  return `k_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function readScrollMap(): Record<string, number> {
  try {
    const raw = window.sessionStorage.getItem(SCROLL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeScrollEntry(key: string, y: number): void {
  if (!key) return;
  const clamped = Math.max(0, Math.round(y));
  memoryScrollMap.set(key, clamped);
  try {
    const map = readScrollMap();
    map[key] = clamped;
    const keys = Object.keys(map);
    if (keys.length > MAX_SCROLL_ENTRIES) {
      for (const oldKey of keys.slice(0, keys.length - MAX_SCROLL_ENTRIES)) {
        delete map[oldKey];
        memoryScrollMap.delete(oldKey);
      }
    }
    window.sessionStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function readScrollEntry(key: string | null | undefined): number | null {
  if (!key) return null;
  if (memoryScrollMap.has(key)) {
    return memoryScrollMap.get(key)!;
  }
  const map = readScrollMap();
  const val = map[key];
  if (typeof val === 'number' && Number.isFinite(val)) {
    const clamped = Math.max(0, val);
    memoryScrollMap.set(key, clamped);
    return clamped;
  }
  return null;
}

function getOrEnsureHistoryKey(): string {
  const existing = window.history.state && typeof window.history.state === 'object'
    ? (window.history.state as Record<string, unknown>)[SCROLL_KEY_FIELD]
    : undefined;
  if (typeof existing === 'string' && existing) {
    return existing;
  }
  const key = generateHistoryKey();
  const nextState = {
    ...(window.history.state && typeof window.history.state === 'object' ? window.history.state : {}),
    [SCROLL_KEY_FIELD]: key,
  };
  window.history.replaceState(nextState, '', window.location.pathname + window.location.search);
  return key;
}

type PendingScrollAction = { type: 'top' } | { type: 'restore'; y: number } | null;

const BOOTSTRAP_CACHE_KEY = 'obkd_bootstrap_cache_v1';

interface CachedBootstrapSnapshot {
  settings: SiteSettings;
  menus: { header: MenuItem[]; footerShop: MenuItem[]; footerHelp: MenuItem[] };
  homepageSections: HomepageSection[];
  collections: Collection[];
  shippingZones: ShippingZone[];
  saleHighlights?: SaleHighlight[];
}

function isPlainObject(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeHomepageSections(rawList: unknown): HomepageSection[] {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter(
      (s: any) =>
        isPlainObject(s) &&
        s.type !== 'showcase_config' &&
        s.type !== 'footer_brand' &&
        s.type !== 'showcase_side_images' &&
        s.type !== 'typography_config' &&
        s.type !== 'navy_theme_config'
    )
    .map((s: any) => {
      if (s.type !== 'hero' || !isPlainObject(s.content)) return s as HomepageSection;
      const content = { ...s.content } as Record<string, any>;
      if (isDummyHeroImageUrl(content.heroBannerDesktop)) content.heroBannerDesktop = '';
      if (isDummyHeroImageUrl(content.heroBannerMobile)) content.heroBannerMobile = '';
      if (isDummyHeroImageUrl(content.image)) content.image = '';
      if (Array.isArray(content.slides)) {
        const cleanedSlides = content.slides
          .filter(isPlainObject)
          .map((sl: any) => {
            const deskRaw = String(sl.heroBannerDesktop ?? sl.desktopImage ?? '').trim();
            const mobRaw = String(sl.heroBannerMobile ?? sl.mobileImage ?? '').trim();
            const hadDummy = isDummyHeroImageUrl(deskRaw) || isDummyHeroImageUrl(mobRaw);
            if (!hadDummy) return sl;
            return {
              ...sl,
              heroBannerDesktop: isDummyHeroImageUrl(deskRaw) ? '' : sl.heroBannerDesktop,
              heroBannerMobile: isDummyHeroImageUrl(mobRaw) ? '' : sl.heroBannerMobile,
              desktopImage: isDummyHeroImageUrl(sl.desktopImage) ? '' : sl.desktopImage,
              mobileImage: isDummyHeroImageUrl(sl.mobileImage) ? '' : sl.mobileImage,
              _wasDummy: true,
            };
          });
        const realSlides = cleanedSlides.filter(
          (sl: any) => !sl._wasDummy || Boolean(sl.heroBannerDesktop || sl.heroBannerMobile)
        );
        content.slides = (realSlides.length > 0 ? realSlides : cleanedSlides).map(
          ({ _wasDummy, ...rest }: any) => rest
        );
      }
      return { ...s, content } as HomepageSection;
    });
}

function readBootstrapCache(): CachedBootstrapSnapshot | null {
  try {
    const raw = window.localStorage.getItem(BOOTSTRAP_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed) || !isPlainObject(parsed.settings)) {
      window.localStorage.removeItem(BOOTSTRAP_CACHE_KEY);
      return null;
    }
    const rawMenus = isPlainObject(parsed.menus) ? parsed.menus : {};
    const header = Array.isArray(rawMenus.header) && rawMenus.header.length > 0 ? rawMenus.header : SEED_MENUS.header;
    const footerShop =
      Array.isArray(rawMenus.footerShop) && rawMenus.footerShop.length > 0 ? rawMenus.footerShop : SEED_MENUS.footerShop;
    const footerHelp =
      Array.isArray(rawMenus.footerHelp) && rawMenus.footerHelp.length > 0 ? rawMenus.footerHelp : SEED_MENUS.footerHelp;
    const homepageSections = sanitizeHomepageSections(parsed.homepageSections);
    const collections =
      Array.isArray(parsed.collections) && parsed.collections.length > 0
        ? parsed.collections.filter(isPlainObject)
        : SEED_COLLECTIONS;
    const shippingZones =
      Array.isArray(parsed.shippingZones) && parsed.shippingZones.length > 0
        ? parsed.shippingZones.filter(isPlainObject)
        : SEED_SHIPPING_ZONES;

    return {
      settings: { ...SEED_SETTINGS, ...parsed.settings } as SiteSettings,
      menus: { header, footerShop, footerHelp },
      homepageSections,
      collections: collections.length > 0 ? (collections as Collection[]) : SEED_COLLECTIONS,
      shippingZones: shippingZones.length > 0 ? (shippingZones as ShippingZone[]) : SEED_SHIPPING_ZONES,
      saleHighlights: Array.isArray(parsed.saleHighlights) ? (parsed.saleHighlights.filter(isPlainObject) as SaleHighlight[]) : [],
    };
  } catch {
    try {
      window.localStorage.removeItem(BOOTSTRAP_CACHE_KEY);
    } catch {
      // Ignore storage errors
    }
    return null;
  }
}

function writeBootstrapCache(snapshot: CachedBootstrapSnapshot): void {
  try {
    window.localStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const initialBootstrap = useRef<CachedBootstrapSnapshot | null>(
    typeof window !== 'undefined' ? readBootstrapCache() : null
  ).current;
  const [routePath, setRoutePath] = useState<string>(() => {
    const pathname = window.location.pathname || '/';
    const existingState =
      window.history.state && typeof window.history.state === 'object'
        ? (window.history.state as Record<string, unknown>)
        : {};
    const key = typeof existingState[SCROLL_KEY_FIELD] === 'string' && existingState[SCROLL_KEY_FIELD]
      ? (existingState[SCROLL_KEY_FIELD] as string)
      : generateHistoryKey();
    if (window.location.hash || !existingState[SCROLL_KEY_FIELD]) {
      window.history.replaceState({ ...existingState, [SCROLL_KEY_FIELD]: key }, '', pathname + window.location.search);
    }
    return pathname + window.location.search;
  });
  const historyKeyRef = useRef<string>(getOrEnsureHistoryKey());
  const pendingScrollRef = useRef<PendingScrollAction>(null);
  const [loadingBootstrap, setLoadingBootstrap] = useState(
    () => !(initialBootstrap?.homepageSections && initialBootstrap.homepageSections.length > 0)
  );
  const initialServerNavy = useRef<boolean>(
    typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'navy'
  ).current;
  const bootstrapResolvedRef = useRef<boolean>(false);
  const [settings, setSettings] = useState<SiteSettings | null>(() => {
    const base = initialBootstrap?.settings || SEED_SETTINGS;
    return initialServerNavy ? { ...base, navy_theme_enabled: true } : base;
  });
  const [menus, setMenus] = useState<{ header: MenuItem[]; footerShop: MenuItem[]; footerHelp: MenuItem[] }>(
    () => (initialBootstrap?.menus?.header?.length ? initialBootstrap.menus : SEED_MENUS)
  );
  const [homepageSections, setHomepageSections] = useState<HomepageSection[]>(
    () => (initialBootstrap?.homepageSections?.length ? initialBootstrap.homepageSections : [])
  );
  const [collections, setCollections] = useState<Collection[]>(
    () => (initialBootstrap?.collections?.length ? initialBootstrap.collections : SEED_COLLECTIONS)
  );
  const [shippingZones, setShippingZones] = useState<ShippingZone[]>(
    () => (initialBootstrap?.shippingZones?.length ? initialBootstrap.shippingZones : SEED_SHIPPING_ZONES)
  );
  const [saleHighlights, setSaleHighlights] = useState<SaleHighlight[]>(
    () => (Array.isArray(initialBootstrap?.saleHighlights) ? initialBootstrap.saleHighlights : [])
  );
  const [customer, setCustomerState] = useState<CustomerUser | null>(null);
  const [guestSessionId, setGuestSessionId] = useState<string>('');
  const guestSidRef = useRef<string>('');

  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartNote, setCartNoteState] = useState('');
  const [appliedDiscountCode, setAppliedDiscountCodeState] = useState('');
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [quickViewProduct, setQuickViewProduct] = useState<Product | null>(null);

  const [wishlistIds, setWishlistIds] = useState<number[]>([]);
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<number[]>([]);

  const [currency, setCurrency] = useState<CurrencyCode>('PKR');
  const [lang, setLangState] = useState<LangCode>('en');
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const showToast = useCallback((message: string, tone: 'neutral' | 'success' | 'error' = 'neutral') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    const duration = tone === 'error' ? 5000 : 3600;
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, duration);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const setLang = useCallback((nextLang: LangCode) => {
    setLangState(nextLang);
    document.documentElement.dir = nextLang === 'ur' ? 'rtl' : 'ltr';
    document.documentElement.lang = nextLang;
  }, []);

  const t = useCallback((key: string) => TRANSLATIONS[lang]?.[key] || TRANSLATIONS.en[key] || key, [lang]);

  const scrollToInstant = useCallback((y: number) => {
    const clamped = Math.max(0, Math.round(y));
    try {
      window.scrollTo({ top: clamped, left: 0, behavior: 'instant' as ScrollBehavior });
    } catch {
      window.scrollTo(0, clamped);
    }
    document.documentElement.scrollTop = clamped;
    document.body.scrollTop = clamped;
  }, []);

  // Apply scroll synchronously BEFORE the browser paints on every route change
  useLayoutEffect(() => {
    const action = pendingScrollRef.current;
    if (!action) return;
    pendingScrollRef.current = null;
    if (action.type === 'top') {
      scrollToInstant(0);
    } else if (action.type === 'restore') {
      scrollToInstant(action.y);
    }
  }, [routePath, scrollToInstant]);

  // Set manual scroll restoration once and persist current scroll on pagehide (backup for refresh/tab switch)
  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    const onPageHide = () => {
      writeScrollEntry(historyKeyRef.current, window.scrollY);
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  const navigate = useCallback(
    (to: string, options?: { replace?: boolean; preserveScroll?: boolean }) => {
      const replace = Boolean(options?.replace);
      const preserveScroll = Boolean(options?.preserveScroll);
      if (to === window.location.pathname + window.location.search) {
        if (!preserveScroll) {
          window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
        }
        return;
      }
      if (replace) {
        window.history.replaceState({ [SCROLL_KEY_FIELD]: historyKeyRef.current }, '', to);
        if (!preserveScroll) {
          pendingScrollRef.current = { type: 'top' };
        }
        setRoutePath(to);
        return;
      }
      // Save exact position synchronously right before leaving this page
      writeScrollEntry(historyKeyRef.current, window.scrollY);
      const nextKey = generateHistoryKey();
      historyKeyRef.current = nextKey;
      window.history.pushState({ [SCROLL_KEY_FIELD]: nextKey }, '', to);
      pendingScrollRef.current = preserveScroll ? null : { type: 'top' };
      setRoutePath(to);
    },
    []
  );

  const goBack = useCallback(
    (fallback = '/') => {
      if (window.history.length > 1) {
        window.history.back();
        return;
      }
      navigate(fallback);
    },
    [navigate]
  );

  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      const stateKey =
        event.state && typeof event.state === 'object'
          ? (event.state as Record<string, unknown>)[SCROLL_KEY_FIELD]
          : undefined;
      const targetKey = typeof stateKey === 'string' && stateKey ? stateKey : getOrEnsureHistoryKey();
      historyKeyRef.current = targetKey;
      const savedY = readScrollEntry(targetKey);
      pendingScrollRef.current = savedY !== null ? { type: 'restore', y: savedY } : null;
      setRoutePath(window.location.pathname + window.location.search);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const syncCartToServer = useCallback(
    (patch: {
      items?: CartItem[];
      wishlist_ids?: number[];
      recently_viewed?: number[];
      discount_code?: string | null;
      note?: string;
    }) => {
      apiFetch('/api/cart/sync', {
        method: 'POST',
        body: JSON.stringify({
          session_id: guestSidRef.current || undefined,
          ...patch,
        }),
      }).catch(() => {});
    },
    []
  );

  const refreshBootstrap = useCallback(async (usePrefetch = false) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        let data: any = null;
        if (attempt === 0 && usePrefetch && (window as any).__OBKD_PREFETCH__?.bootstrap) {
          const prefetchedPromise = (window as any).__OBKD_PREFETCH__.bootstrap;
          (window as any).__OBKD_PREFETCH__.bootstrap = null;
          data = await prefetchedPromise;
        }
        if (!data) {
          data = await apiFetch<any>(`/api/bootstrap?_t=${Date.now()}`, { cache: 'no-store' });
        }
        if (data && isPlainObject(data) && isPlainObject(data.settings)) {
          const isFallback = Boolean(data.degraded) || data.configured === false;
          if (isFallback && attempt < 2) {
            await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
            continue;
          }
          if (isFallback && readBootstrapCache()) {
            setLoadingBootstrap(false);
            return;
          }
          const rawMenus = isPlainObject(data.menus) ? data.menus : {};
          const nextMenus = {
            header: Array.isArray(rawMenus.header) && rawMenus.header.length > 0 ? rawMenus.header : SEED_MENUS.header,
            footerShop:
              Array.isArray(rawMenus.footerShop)
                ? rawMenus.footerShop
                : SEED_MENUS.footerShop,
            footerHelp:
              Array.isArray(rawMenus.footerHelp)
                ? rawMenus.footerHelp
                : SEED_MENUS.footerHelp,
          };
          const rawSections = sanitizeHomepageSections(data.homepageSections);
          const rawCollections = Array.isArray(data.collections) ? data.collections.filter(isPlainObject) : [];
          const rawZones = Array.isArray(data.shippingZones) ? data.shippingZones.filter(isPlainObject) : [];
          const rawSales = Array.isArray(data.saleHighlights) ? data.saleHighlights.filter(isPlainObject) : [];
          const nextCollections = rawCollections.length > 0 ? (rawCollections as Collection[]) : SEED_COLLECTIONS;
          const nextZones = rawZones.length > 0 ? (rawZones as ShippingZone[]) : SEED_SHIPPING_ZONES;
          const nextSettings =
            Object.keys(data.settings).length > 0 ? ({ ...SEED_SETTINGS, ...data.settings } as SiteSettings) : SEED_SETTINGS;
          bootstrapResolvedRef.current = true;
          setSettings(nextSettings);
          setMenus(nextMenus);
          if (rawSections.length > 0) {
            setHomepageSections(rawSections);
          } else if (isFallback) {
            setHomepageSections((prev) => (prev.length > 0 ? prev : SEED_HOMEPAGE_SECTIONS));
          }
          setCollections(nextCollections);
          setShippingZones(nextZones);
          setSaleHighlights(rawSales as SaleHighlight[]);
          if (!isFallback && rawSections.length > 0) {
            writeBootstrapCache({
              settings: nextSettings,
              menus: nextMenus,
              homepageSections: rawSections,
              collections: nextCollections,
              shippingZones: nextZones,
              saleHighlights: rawSales as SaleHighlight[],
            });
          }
          if (typeof data.guestSessionId === 'string' && data.guestSessionId) {
            guestSidRef.current = data.guestSessionId;
            setGuestSessionId(data.guestSessionId);
          }
          setCustomerState(data.customer || null);
          if (Array.isArray(data.cart)) {
            setCart(data.cart);
          }
          if (Array.isArray(data.wishlistIds)) {
            setWishlistIds(data.wishlistIds);
          }
          if (Array.isArray(data.recentlyViewedIds)) {
            setRecentlyViewedIds(data.recentlyViewedIds);
          }
          if (typeof data.cartNote === 'string') {
            setCartNoteState(data.cartNote);
          }
          if (data.appliedDiscountCode !== undefined) {
            setAppliedDiscountCodeState(data.appliedDiscountCode || '');
          }
          setLoadingBootstrap(false);
          return;
        }
      } catch {
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        }
      }
    }
    setSettings((prev) => prev || SEED_SETTINGS);
    setMenus((prev) => (prev.header.length > 0 ? prev : SEED_MENUS));
    setHomepageSections((prev) => (prev.length > 0 ? prev : SEED_HOMEPAGE_SECTIONS));
    setCollections((prev) => (prev.length > 0 ? prev : SEED_COLLECTIONS));
    setShippingZones((prev) => (prev.length > 0 ? prev : SEED_SHIPPING_ZONES));
    setLoadingBootstrap(false);
  }, []);

  useEffect(() => {
    refreshBootstrap(true);
    const onStoreUpdated = () => {
      refreshBootstrap(false);
    };
    window.addEventListener('obkd:catalog-updated', onStoreUpdated);
    return () => {
      window.removeEventListener('obkd:catalog-updated', onStoreUpdated);
    };
  }, [refreshBootstrap]);

  // Apply dynamic storefront typography whenever settings load or change
  useEffect(() => {
    applyTypographyToDocument(settings?.typography || DEFAULT_TYPOGRAPHY);
  }, [settings?.typography]);

  // Sync Navy Premium theme flag on <html> (never active on /admin routes, preserves server-rendered state until live bootstrap resolves)
  useEffect(() => {
    const cleanPath = (routePath.split('?')[0] || '/').trim();
    const isAdminRoute = cleanPath === '/admin' || cleanPath.startsWith('/admin/');
    if (isAdminRoute) {
      document.documentElement.removeAttribute('data-theme');
      return;
    }
    const wantNavy = bootstrapResolvedRef.current
      ? Boolean(settings?.navy_theme_enabled)
      : initialServerNavy || Boolean(settings?.navy_theme_enabled);
    if (wantNavy) {
      document.documentElement.setAttribute('data-theme', 'navy');
      if (!document.getElementById('obkd-navy-fonts')) {
        const link = document.createElement('link');
        link.id = 'obkd-navy-fonts';
        link.rel = 'stylesheet';
        link.href =
          'https://fonts.googleapis.com/css2?family=Bodoni+Moda:opsz,wght@6..96,400;6..96,500;6..96,600;6..96,700&family=Manrope:wght@400;500;600;700&display=swap';
        document.head.appendChild(link);
      }
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
  }, [routePath, settings?.navy_theme_enabled, initialServerNavy]);

  // Log one lightweight website visit per browser session after initial paint is idle
  useEffect(() => {
    const path = (routePath.split('?')[0] || '/').trim();
    if (path.startsWith('/admin')) return;
    const sendVisit = () => {
      try {
        const key = 'obkd_visit_logged_v1';
        if (window.sessionStorage.getItem(key) === '1') return;
        window.sessionStorage.setItem(key, '1');
        fetch('/api/visit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            path,
            referrer: document.referrer || '',
            device: window.innerWidth < 768 ? 'Mobile' : 'Desktop',
          }),
        }).catch(() => {});
      } catch {
        // ignore sessionStorage / network errors
      }
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(sendVisit, { timeout: 2500 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(sendVisit, 1500);
    return () => window.clearTimeout(timer);
  }, [routePath]);

  // Verify cart prices & stock against server when opening bag or navigating
  useEffect(() => {
    if (cart.length === 0) return;
    const dbItems = cart.filter((c) => c.variant_id > 0);
    if (dbItems.length === 0) return;
    apiFetch<{ items: CartItem[] }>('/api/cart/verify', {
      method: 'POST',
      body: JSON.stringify({ items: dbItems.map((c) => ({ variant_id: c.variant_id, quantity: c.quantity })) }),
    })
      .then((res) => {
        if (Array.isArray(res.items)) {
          const customItems = cart.filter((c) => c.variant_id <= 0);
          const merged = [...res.items, ...customItems];
          const changed =
            merged.length !== cart.length ||
            merged.some((item, idx) => item.price !== cart[idx]?.price || item.quantity !== cart[idx]?.quantity);
          if (changed) {
            setCart(merged);
            syncCartToServer({ items: merged });
          }
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartDrawerOpen, routePath]);

  const setCartNote = useCallback(
    (note: string) => {
      setCartNoteState(note);
      syncCartToServer({ note });
    },
    [syncCartToServer]
  );

  const setAppliedDiscountCode = useCallback(
    (code: string) => {
      setAppliedDiscountCodeState(code);
      syncCartToServer({ discount_code: code || null });
    },
    [syncCartToServer]
  );

  const setCustomer = useCallback(
    (c: CustomerUser | null, token?: string | null) => {
      if (token !== undefined) setCustomerMemoryToken(token);
      setCustomerState(c);
      if (c) {
        apiFetch<{ wishlistIds: number[] }>('/api/account/wishlist/sync', {
          method: 'POST',
          body: JSON.stringify({ productIds: wishlistIds }),
        })
          .then((res) => {
            if (Array.isArray(res.wishlistIds)) setWishlistIds(res.wishlistIds);
          })
          .catch(() => {});

        syncCartToServer({
          items: cart,
          wishlist_ids: wishlistIds,
          recently_viewed: recentlyViewedIds,
          discount_code: appliedDiscountCode || null,
          note: cartNote,
        });
      }
    },
    [appliedDiscountCode, cart, cartNote, recentlyViewedIds, syncCartToServer, wishlistIds]
  );

  const logoutCustomer = useCallback(async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setCustomerMemoryToken(null);
    setCustomerState(null);
    await refreshBootstrap();
    showToast('Signed out of your account');
  }, [refreshBootstrap, showToast]);

  const addToCart = useCallback(
    async (product: Product, variant: ProductVariant, quantity = 1, openDrawer = true) => {
      if (variant.track_inventory && !variant.allow_backorder && variant.stock_quantity <= 0) {
        showToast('This variant is currently sold out', 'error');
        return;
      }

      const existing = cart.find((i) => i.variant_id === variant.id);
      const nextQty = (existing?.quantity || 0) + quantity;
      if (variant.track_inventory && !variant.allow_backorder && nextQty > variant.stock_quantity) {
        showToast(`Only ${variant.stock_quantity} unit(s) available in stock`, 'error');
        return;
      }

      const variantTitle = [variant.option1, variant.option2, variant.option3].filter(Boolean).join(' / ');
      const image = product.images?.[0]?.url || '/src/assets/images/garment_charcoal_tunic_1796932376341.webp';

      const newItem: CartItem = {
        product_id: product.id,
        variant_id: variant.id,
        slug: product.slug,
        title: product.title,
        variant_title: variantTitle,
        sku: variant.sku,
        price: variant.price,
        compare_at_price: variant.compare_at_price,
        quantity: nextQty,
        weight: variant.weight || 0.5,
        image,
      };

      const nextCart = existing ? cart.map((i) => (i.variant_id === variant.id ? newItem : i)) : [...cart, newItem];
      setCart(nextCart);

      trackAnalyticsEvent('add_to_cart', {
        currency: 'PKR',
        value: variant.price * quantity,
        items: [{ item_id: variant.sku, item_name: product.title, price: variant.price, quantity }],
      });

      if (openDrawer) setCartDrawerOpen(true);
      else showToast(`Added ${product.title} to bag`, 'success');

      syncCartToServer({ items: nextCart });
    },
    [cart, showToast, syncCartToServer]
  );

  const updateCartQuantity = useCallback(
    (variantId: number, quantity: number) => {
      setCart((prev) => {
        const next =
          quantity <= 0
            ? prev.filter((i) => i.variant_id !== variantId)
            : prev.map((i) => (i.variant_id === variantId ? { ...i, quantity } : i));
        syncCartToServer({ items: next });
        return next;
      });
    },
    [syncCartToServer]
  );

  const removeFromCart = useCallback(
    (variantId: number) => {
      setCart((prev) => {
        const next = prev.filter((i) => i.variant_id !== variantId);
        syncCartToServer({ items: next });
        return next;
      });
    },
    [syncCartToServer]
  );

  const clearCart = useCallback(() => {
    setCart([]);
    setAppliedDiscountCodeState('');
    setCartNoteState('');
    syncCartToServer({ items: [], discount_code: null, note: '' });
  }, [syncCartToServer]);

  const toggleWishlist = useCallback(
    async (productId: number) => {
      const exists = wishlistIds.includes(productId);
      const next = exists ? wishlistIds.filter((id) => id !== productId) : [...wishlistIds, productId];
      setWishlistIds(next);
      showToast(exists ? 'Removed from wishlist' : 'Saved to wishlist', 'success');
      syncCartToServer({ wishlist_ids: next });
      if (customer) {
        apiFetch('/api/account/wishlist/toggle', {
          method: 'POST',
          body: JSON.stringify({ product_id: productId }),
        }).catch(() => {});
      }
    },
    [customer, showToast, syncCartToServer, wishlistIds]
  );

  const recordProductView = useCallback(
    (product: Product) => {
      trackAnalyticsEvent('view_item', {
        currency: 'PKR',
        value: product.variants?.[0]?.price || 0,
        items: [{ item_id: product.variants?.[0]?.sku || product.id, item_name: product.title }],
      });
      setRecentlyViewedIds((prev) => {
        const next = [product.id, ...prev.filter((id) => id !== product.id)].slice(0, 8);
        syncCartToServer({ recently_viewed: next });
        return next;
      });
    },
    [syncCartToServer]
  );

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartSubtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);

  return (
    <StoreContext.Provider
      value={{
        routePath,
        navigate,
        goBack,
        loadingBootstrap,
        refreshBootstrap,
        settings,
        menus,
        homepageSections,
        collections,
        shippingZones,
        saleHighlights,
        customer,
        guestSessionId,
        setCustomer,
        logoutCustomer,
        cart,
        cartCount,
        cartSubtotal,
        cartNote,
        setCartNote,
        appliedDiscountCode,
        setAppliedDiscountCode,
        addToCart,
        updateCartQuantity,
        removeFromCart,
        clearCart,
        cartDrawerOpen,
        setCartDrawerOpen,
        searchOpen,
        setSearchOpen,
        quickViewProduct,
        setQuickViewProduct,
        wishlistIds,
        toggleWishlist,
        recentlyViewedIds,
        recordProductView,
        currency,
        setCurrency,
        lang,
        setLang,
        t,
        toasts,
        showToast,
        dismissToast,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
