import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { StoreProvider, useStore } from './context/StoreContext';
import { StoreHeader } from './components/layout/StoreHeader';
import { StoreFooter } from './components/layout/StoreFooter';
import { ProductCardSkeleton, Skeleton } from './components/ui/DesignSystem';
import { HomePage } from './pages/HomePage';

function isChunkLoadError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('loading chunk') ||
    msg.includes('chunkloaderror')
  );
}

function triggerOneTimeChunkReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const key = 'obkd_chunk_reload_ts';
    const last = Number(window.sessionStorage.getItem(key) || '0');
    const now = Date.now();
    if (now - last < 15000) return false;
    window.sessionStorage.setItem(key, String(now));
    if ('caches' in window && typeof window.caches?.keys === 'function') {
      window.caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => window.caches.delete(k))))
        .catch(() => {})
        .finally(() => {
          const url = new URL(window.location.href);
          url.searchParams.set('_v', String(now));
          window.location.replace(url.toString());
        });
      return true;
    }
    const url = new URL(window.location.href);
    url.searchParams.set('_v', String(now));
    window.location.replace(url.toString());
    return true;
  } catch {
    return false;
  }
}

function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await factory();
    } catch (err) {
      if (isChunkLoadError(err)) {
        await new Promise((r) => window.setTimeout(r, 250));
        try {
          return await factory();
        } catch (retryErr) {
          if (triggerOneTimeChunkReload()) {
            return new Promise<{ default: T }>(() => {});
          }
          throw retryErr;
        }
      }
      throw err;
    }
  });
}

class SilentErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error: Error) {
    console.warn('Optional widget failed to render:', error);
  }
  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

const GlobalExtras = lazyWithRetry(() =>
  import('./components/storefront/GlobalExtras').then((m) => ({ default: m.GlobalExtras }))
);

const CartSideDrawer = lazyWithRetry(() =>
  import('./components/storefront/Overlays').then((m) => ({ default: m.CartSideDrawer }))
);
const PredictiveSearchOverlay = lazyWithRetry(() =>
  import('./components/storefront/Overlays').then((m) => ({ default: m.PredictiveSearchOverlay }))
);
const QuickViewModal = lazyWithRetry(() =>
  import('./components/storefront/Overlays').then((m) => ({ default: m.QuickViewModal }))
);

const CollectionShowcasePage = lazyWithRetry(() =>
  import('./pages/CollectionShowcasePage').then((m) => ({ default: m.CollectionShowcasePage }))
);
const CollectionPage = lazyWithRetry(() => import('./pages/CollectionPage').then((m) => ({ default: m.CollectionPage })));
const ProductPage = lazyWithRetry(() => import('./pages/ProductPage').then((m) => ({ default: m.ProductPage })));
const CartPage = lazyWithRetry(() => import('./pages/CartAndCheckoutPages').then((m) => ({ default: m.CartPage })));
const CheckoutPage = lazyWithRetry(() => import('./pages/CartAndCheckoutPages').then((m) => ({ default: m.CheckoutPage })));
const ThankYouPage = lazyWithRetry(() => import('./pages/CartAndCheckoutPages').then((m) => ({ default: m.ThankYouPage })));
const AccountPage = lazyWithRetry(() => import('./pages/AccountAndTrackPages').then((m) => ({ default: m.AccountPage })));
const BlogListPage = lazyWithRetry(() => import('./pages/AccountAndTrackPages').then((m) => ({ default: m.BlogListPage })));
const NotFoundPage = lazyWithRetry(() => import('./pages/AccountAndTrackPages').then((m) => ({ default: m.NotFoundPage })));
const StaticContentPage = lazyWithRetry(() => import('./pages/AccountAndTrackPages').then((m) => ({ default: m.StaticContentPage })));
const TrackOrderPage = lazyWithRetry(() => import('./pages/AccountAndTrackPages').then((m) => ({ default: m.TrackOrderPage })));
const WishlistPage = lazyWithRetry(() => import('./pages/AccountAndTrackPages').then((m) => ({ default: m.WishlistPage })));
const PaymentPage = lazyWithRetry(() => import('./pages/PaymentPage').then((m) => ({ default: m.PaymentPage })));
const AdminPage = lazyWithRetry(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })));

function RouteFallback() {
  return (
    <div className="min-h-[75svh] bg-[var(--white)] mx-auto max-w-[1440px] px-4 md:px-[24px] store-section space-y-8" aria-hidden="true">
      <div className="space-y-3 border-b border-[var(--border)] pb-6">
        <Skeleton className="h-3 w-32" />
        <Skeleton className="h-9 w-64" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-5">
        {[1, 2, 3, 4].map((i) => (
          <ProductCardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}

function AdminFallback() {
  return (
    <div className="admin-theme min-h-screen bg-[#F7F7F8] p-6 sm:p-10 space-y-6" aria-hidden="true">
      <div className="flex items-center justify-between border-b border-[#E8E8E8] pb-4">
        <div className="h-8 w-52 rounded-lg bg-[#E5E7EB] animate-pulse" />
        <div className="h-9 w-32 rounded-lg bg-[#E5E7EB] animate-pulse" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-24 w-full rounded-xl bg-white border border-[#E8E8E8] animate-pulse" />
        ))}
      </div>
      <div className="h-96 w-full rounded-xl bg-white border border-[#E8E8E8] animate-pulse" />
    </div>
  );
}

function StoreRouter() {
  const { routePath, settings, cartDrawerOpen, searchOpen, quickViewProduct } = useStore();
  const [lastOrder, setLastOrder] = useState<any>(null);
  const [extrasReady, setExtrasReady] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const warm = () => {
      setExtrasReady(true);
      import('./pages/CollectionPage').catch(() => {});
      import('./pages/ProductPage').catch(() => {});
    };
    const w = window as any;
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(warm, { timeout: 1400 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(warm, 600);
    return () => window.clearTimeout(timer);
  }, []);

  const rawPathname = routePath.split('?')[0] || '/';
  const pathname = rawPathname.length > 1 ? rawPathname.replace(/\/+$/, '') : rawPathname;

  const safeDecodeSegment = (raw: string): string => {
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  };

  // Fire Meta Pixel PageView on subsequent client-side route transitions without double-counting initial load
  const lastTrackedPathRef = useRef<string>(pathname);
  useEffect(() => {
    if (lastTrackedPathRef.current === pathname) return;
    lastTrackedPathRef.current = pathname;
    try {
      const fbq = (window as any).fbq;
      if (typeof fbq === 'function') {
        fbq('track', 'PageView');
      }
    } catch {
      // Ignore Meta Pixel errors
    }
  }, [pathname]);

  const parseCollectionRoute = (path: string): { slug: string; isSearch: boolean } | null => {
    if (path === '/shop') return { slug: 'all', isSearch: false };
    if (path === '/search') return { slug: 'all', isSearch: true };
    if (path.startsWith('/collection/')) {
      const seg = path.slice('/collection/'.length).split('/')[0];
      if (seg) return { slug: safeDecodeSegment(seg), isSearch: false };
    }
    if (path.startsWith('/collections/')) {
      const seg = path.slice('/collections/'.length).split('/')[0];
      return { slug: safeDecodeSegment(seg || 'all'), isSearch: false };
    }
    return null;
  };

  const parseProductSlug = (path: string): string | null => {
    if (path.startsWith('/product/')) {
      const seg = path.slice('/product/'.length).split('/')[0];
      return seg ? safeDecodeSegment(seg) : null;
    }
    if (path.startsWith('/products/')) {
      const seg = path.slice('/products/'.length).split('/')[0];
      return seg ? safeDecodeSegment(seg) : null;
    }
    return null;
  };

  const isHomeRoute = pathname === '/' || pathname === '' || pathname === '/index.html';
  const matchedCollection = parseCollectionRoute(pathname);
  const isCollectionRoute = Boolean(matchedCollection);
  const matchedProductSlug = parseProductSlug(pathname);
  const isProductRoute = Boolean(matchedProductSlug);

  const [hasVisitedHome, setHasVisitedHome] = useState(isHomeRoute);
  const [hasOpenedQuickView, setHasOpenedQuickView] = useState(Boolean(quickViewProduct));
  const [cachedCollection, setCachedCollection] = useState<{ slug: string; isSearch: boolean } | null>(
    () => matchedCollection
  );

  useEffect(() => {
    if (isHomeRoute && !hasVisitedHome) {
      setHasVisitedHome(true);
    }
    if (quickViewProduct && !hasOpenedQuickView) {
      setHasOpenedQuickView(true);
    }
    const col = parseCollectionRoute(pathname);
    if (col) {
      setCachedCollection(col);
    }
  }, [isHomeRoute, hasVisitedHome, quickViewProduct, hasOpenedQuickView, pathname]);

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return (
      <>
        <Suspense fallback={<AdminFallback />}>
          <AdminPage />
        </Suspense>
        <SilentErrorBoundary>
          <Suspense fallback={null}>
            <GlobalExtras />
          </Suspense>
        </SilentErrorBoundary>
      </>
    );
  }

  let content: React.ReactNode = null;
  if (isHomeRoute || isCollectionRoute) {
    content = null;
  } else if (pathname === '/collection') {
    content = <CollectionShowcasePage />;
  } else if (isProductRoute && matchedProductSlug) {
    content = <ProductPage slug={matchedProductSlug} />;
  } else if (pathname === '/cart') {
    content = <CartPage />;
  } else if (pathname === '/checkout') {
    content = <CheckoutPage onOrderComplete={(order) => setLastOrder(order)} />;
  } else if (pathname === '/thank-you') {
    content = <ThankYouPage lastOrder={lastOrder} />;
  } else if (pathname.startsWith('/payment/')) {
    const orderNum = safeDecodeSegment(pathname.slice('/payment/'.length).split('/')[0]);
    content = <PaymentPage orderNumberParam={orderNum} />;
  } else if (pathname === '/account') {
    content = <AccountPage />;
  } else if (pathname === '/track-order' || pathname === '/track') {
    content = <TrackOrderPage />;
  } else if (pathname === '/contact') {
    content = <StaticContentPage slug="contact" />;
  } else if (pathname === '/shipping') {
    content = <StaticContentPage slug="shipping-policy" />;
  } else if (pathname === '/returns') {
    content = <StaticContentPage slug="return-policy" />;
  } else if (pathname === '/faq') {
    content = <StaticContentPage slug="faq" />;
  } else if (pathname === '/wishlist') {
    content = <WishlistPage />;
  } else if (pathname === '/blog') {
    content = <BlogListPage />;
  } else if (pathname.startsWith('/blog/')) {
    const slug = safeDecodeSegment(pathname.slice('/blog/'.length).split('/')[0]);
    content = <BlogListPage slug={slug} />;
  } else if (pathname.startsWith('/pages/')) {
    const slug = safeDecodeSegment(pathname.slice('/pages/'.length).split('/')[0]);
    content = <StaticContentPage slug={slug} />;
  } else {
    content = <NotFoundPage />;
  }

  const themeBgImage = settings?.bg_image?.trim() || '';

  return (
    <div className={`storefront-scope relative min-h-[100svh] flex flex-col overflow-x-clip text-[var(--text)] ${themeBgImage ? '' : 'bg-[var(--white)]'}`}>
      {themeBgImage && (
        <div className="fixed inset-0 z-0 pointer-events-none" aria-hidden="true">
          <img src={themeBgImage} alt="" width={1440} height={900} loading="lazy" decoding="async" className="h-full w-full object-cover object-center" />
        </div>
      )}
      <StoreHeader />
      <main className="relative z-10 flex-1">
        {hasVisitedHome && (
          <div style={{ display: isHomeRoute ? 'block' : 'none' }} aria-hidden={!isHomeRoute}>
            <HomePage />
          </div>
        )}
        {cachedCollection && (
          <div style={{ display: isCollectionRoute ? 'block' : 'none' }} aria-hidden={!isCollectionRoute}>
            <Suspense fallback={<RouteFallback />}>
              <CollectionPage slug={cachedCollection.slug} isSearch={cachedCollection.isSearch} isActive={isCollectionRoute} />
            </Suspense>
          </div>
        )}
        {content && <Suspense fallback={<RouteFallback />}>{content}</Suspense>}
      </main>
      <div className="relative z-10">
        <StoreFooter />
      </div>
      {cartDrawerOpen && (
        <Suspense fallback={null}>
          <CartSideDrawer />
        </Suspense>
      )}
      {searchOpen && (
        <Suspense fallback={null}>
          <PredictiveSearchOverlay />
        </Suspense>
      )}
      {hasOpenedQuickView && (
        <Suspense fallback={null}>
          <QuickViewModal />
        </Suspense>
      )}
      {extrasReady && (
        <Suspense fallback={null}>
          <GlobalExtras />
        </Suspense>
      )}
    </div>
  );
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected display error' };
  }

  componentDidCatch(error: Error) {
    console.error('Storefront render error:', error);
    if (isChunkLoadError(error)) {
      triggerOneTimeChunkReload();
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="storefront-scope min-h-screen bg-[var(--off-white)] text-[var(--text)] flex items-center justify-center px-4">
          <div className="max-w-md w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] p-8 text-center space-y-4 shadow-[var(--shadow)]">
            <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[var(--text-muted)]">Outfits By KD</p>
            <h1 className="text-2xl font-semibold text-[var(--text)]">Something went wrong</h1>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              We encountered an unexpected error loading this page. Clear cached session data and reload to continue.
            </p>
            {this.state.message && (
              <p className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] px-3 py-2 text-[11px] font-mono text-[var(--text-muted)] break-words">
                {this.state.message}
              </p>
            )}
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  try {
                    window.localStorage.removeItem('obkd_bootstrap_cache_v1');
                    window.localStorage.removeItem('obkd_home_cache_v1');
                    window.sessionStorage.removeItem('obkd_scroll_positions_v1');
                    window.sessionStorage.removeItem('obkd_chunk_reload_ts');
                  } catch {
                    // Ignore storage errors
                  }
                  const reload = () => {
                    const url = new URL(window.location.href);
                    url.searchParams.set('_v', String(Date.now()));
                    window.location.replace(url.toString());
                  };
                  if ('caches' in window && typeof window.caches?.keys === 'function') {
                    window.caches
                      .keys()
                      .then((keys) => Promise.all(keys.map((k) => window.caches.delete(k))))
                      .catch(() => {})
                      .finally(reload);
                  } else {
                    reload();
                  }
                }}
                className="rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--dark)] px-5 py-2.5 text-xs font-medium text-[var(--white)] hover:opacity-90 transition-opacity cursor-pointer"
              >
                Reload Store
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <StoreProvider>
        <StoreRouter />
      </StoreProvider>
    </AppErrorBoundary>
  );
}
