import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Heart, Menu, Search, ShoppingBag, User, X } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { ProductImage } from '../ui/DesignSystem';
import { getReturnDays } from '../../utils/returnPolicy';
import { normalizeSocialUrl } from '../../utils/themeDefaults';
import type { MenuItem } from '../../types/store';

interface AnnouncementSlide {
  key: string;
  text: string;
  href?: string;
}

const RotatingAnnouncementBar = React.memo(function RotatingAnnouncementBar({
  slides,
  bgColor,
  textColor,
  onNavigate,
  onDismiss,
}: {
  slides: AnnouncementSlide[];
  bgColor: string;
  textColor: string;
  onNavigate: (url: string) => void;
  onDismiss: () => void;
}) {
  const [barPaused, setBarPaused] = useState(false);
  const [announcementIdx, setAnnouncementIdx] = useState(0);

  useEffect(() => {
    setAnnouncementIdx((prev) => (prev >= slides.length ? 0 : prev));
  }, [slides.length]);

  useEffect(() => {
    if (barPaused || slides.length <= 1) return;
    const id = window.setInterval(() => {
      setAnnouncementIdx((prev) => (prev + 1) % slides.length);
    }, 4200);
    return () => window.clearInterval(id);
  }, [barPaused, slides.length]);

  const activeSlide = slides[announcementIdx % slides.length] || slides[0];
  if (!activeSlide) return null;

  return (
    <div
      className="navy-announcement-bar relative flex min-h-[36px] items-center justify-center border-b border-[var(--border)] px-11 text-[11px] font-medium uppercase tracking-[0.12em] overflow-hidden"
      style={{ backgroundColor: bgColor, color: textColor }}
      onMouseEnter={() => setBarPaused(true)}
      onMouseLeave={() => setBarPaused(false)}
      onFocus={() => setBarPaused(true)}
      onBlur={() => setBarPaused(false)}
    >
      {activeSlide.href ? (
        <button
          key={activeSlide.key}
          type="button"
          onClick={() => onNavigate(activeSlide.href!)}
          className="truncate whitespace-nowrap text-center hover:underline underline-offset-4 cursor-pointer transition-opacity duration-300"
        >
          {activeSlide.text}
        </button>
      ) : (
        <p
          key={activeSlide.key}
          className="truncate whitespace-nowrap text-center transition-opacity duration-300"
        >
          {activeSlide.text}
        </p>
      )}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss announcement"
        className="absolute right-0 flex h-[36px] w-[44px] items-center justify-center text-current opacity-80 hover:opacity-100 transition-opacity cursor-pointer"
      >
        <X className="h-3.5 w-3.5" strokeWidth={1.75} />
      </button>
    </div>
  );
});

export function StoreHeader() {
  const {
    settings,
    menus,
    shippingZones,
    saleHighlights,
    routePath,
    navigate,
    cartCount,
    setCartDrawerOpen,
    setSearchOpen,
    wishlistIds,
    customer,
  } = useStore();

  const [barDismissed, setBarDismissed] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [megaOpenId, setMegaOpenId] = useState<number | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileAccordionId, setMobileAccordionId] = useState<number | null>(null);
  const [logoImgError, setLogoImgError] = useState(false);

  const logoUrl = String(settings?.logo_url || '').trim();
  useEffect(() => {
    setLogoImgError(false);
  }, [logoUrl]);

  const topSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = topSentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setScrolled(!entry.isIntersecting);
      },
      { threshold: 0 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const announcementSlides = useMemo<AnnouncementSlide[]>(() => {
    const slides: AnnouncementSlide[] = [];
    const seen = new Set<string>();
    const pushSlide = (key: string, rawText: string, href?: string) => {
      const text = String(rawText || '').trim();
      if (!text) return;
      const norm = text.toLowerCase();
      if (seen.has(norm)) return;
      seen.add(norm);
      slides.push({ key, text, href });
    };

    // 1. Admin-configured announcements (big announcements, promos, free delivery offer, etc.)
    const customMessages = Array.isArray(settings?.announcement_messages)
      ? settings.announcement_messages.map((m) => String(m || '').trim()).filter(Boolean)
      : [];
    customMessages.forEach((msg, idx) => {
      pushSlide(`custom-${idx}`, msg);
    });

    // 2. Free delivery offer (auto-added when enabled and not already mentioned)
    const hasFreeDeliveryMention = slides.some((s) => /free\s+(nationwide\s+|express\s+|standard\s+)?(delivery|shipping)/i.test(s.text));
    if (!hasFreeDeliveryMention) {
      const activeThresholds = (shippingZones || [])
        .filter((z) => z.is_active !== 0 && Number(z.free_shipping_above) > 0)
        .map((z) => Number(z.free_shipping_above));
      const threshold =
        activeThresholds.length > 0
          ? Math.min(...activeThresholds)
          : Number(settings?.free_shipping_threshold || 0);
      if (threshold > 0) {
        pushSlide(
          'free-delivery',
          `Free nationwide delivery on orders over PKR ${Math.round(threshold).toLocaleString('en-PK')}`,
          '/shipping'
        );
      }
    }

    // 3. Return & exchange sentence (always rotates in if not already mentioned)
    const hasReturnMention = slides.some((s) => /\b(return|exchange)\b/i.test(s.text));
    if (!hasReturnMention) {
      const returnDays = getReturnDays(settings);
      pushSlide(
        'return-policy',
        `Easy ${returnDays}-day return & exchange policy on all orders`,
        '/returns'
      );
    }

    // 4. Live product/jacket sale announcements (auto-detected from active products on sale)
    for (const sale of saleHighlights || []) {
      const cleanTitle = String(sale?.title || '').trim();
      const cleanSlug = String(sale?.slug || '').trim();
      if (!cleanTitle || !cleanSlug) continue;
      const pct = Number(sale.discountPct || 0);
      const label =
        pct > 0
          ? `Sale Live: ${pct}% OFF on ${cleanTitle} — Shop Now`
          : `On Sale Now: ${cleanTitle} — Shop Now`;
      pushSlide(`sale-${sale.id}`, label, `/product/${encodeURIComponent(cleanSlug)}`);
    }

    if (slides.length === 0) {
      pushSlide('fallback', 'Delivery All Over Pakistan | Easy 7-Day Exchange', '/shop');
    }

    return slides;
  }, [settings, shippingZones, saleHighlights]);

  const currentPathname = (routePath.split('?')[0] || '/').replace(/\/+$/, '') || '/';

  const isNavActive = (url: string) => {
    const target = (url.split('?')[0] || '/').replace(/\/+$/, '') || '/';
    if (target === '/' || target === '/index.html') {
      return currentPathname === '/' || currentPathname === '/index.html';
    }
    if (target === '/collections/new-arrivals' || target === '/collection/new-arrivals') {
      return (
        currentPathname === '/collection/new-arrivals' ||
        currentPathname === '/collections/new-arrivals'
      );
    }
    if (target === '/collections/all' || target === '/shop') {
      return (
        currentPathname === '/shop' ||
        currentPathname === '/collections/all' ||
        (currentPathname.startsWith('/collection/') && currentPathname !== '/collection/new-arrivals') ||
        (currentPathname.startsWith('/collections/') && currentPathname !== '/collections/new-arrivals')
      );
    }
    if (target === '/contact' || target === '/pages/contact') {
      return currentPathname === '/contact' || currentPathname === '/pages/contact';
    }
    if (target === '/track-order' || target === '/track') {
      return currentPathname === '/track-order' || currentPathname === '/track';
    }
    return currentPathname === target || currentPathname.startsWith(`${target}/`);
  };

  const navItems = React.useMemo(() => {
    const defaultItems: MenuItem[] = [
      { id: -1, menu_id: 0, parent_id: null, label: 'Home', url: '/', position: 1, featured_image: null },
      { id: -2, menu_id: 0, parent_id: null, label: 'New In', url: '/collection/new-arrivals', position: 2, featured_image: null },
      { id: -3, menu_id: 0, parent_id: null, label: 'Collections', url: '/shop', position: 3, featured_image: null },
      { id: -4, menu_id: 0, parent_id: null, label: 'Contact', url: '/contact', position: 4, featured_image: null },
      { id: -5, menu_id: 0, parent_id: null, label: 'Track Order', url: '/track-order', position: 5, featured_image: null },
      { id: -6, menu_id: 0, parent_id: null, label: 'Journal', url: '/blog', position: 6, featured_image: null },
    ];
    const raw = menus.header || [];
    if (raw.length === 0) return defaultItems;
    const hasHome = raw.some((m) => m.url === '/' || m.label.trim().toLowerCase() === 'home');
    const list = hasHome ? raw : [defaultItems[0], ...raw];
    const order = ['home', 'new in', 'shop', 'collections', 'contact', 'track order', 'journal', 'about'];
    return [...list].sort((a, b) => {
      const ia = order.indexOf(a.label.trim().toLowerCase());
      const ib = order.indexOf(b.label.trim().toLowerCase());
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return (a.position ?? 0) - (b.position ?? 0);
    });
  }, [menus.header]);

  const handleLink = (url: string) => {
    setMegaOpenId(null);
    setMobileMenuOpen(false);
    const cleaned = String(url || '').trim() || '/';
    if (/^(https?:\/\/|mailto:|tel:)/i.test(cleaned)) {
      const link = document.createElement('a');
      link.href = cleaned;
      if (/^https?:\/\//i.test(cleaned)) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
      document.body.appendChild(link);
      link.click();
      link.remove();
      return;
    }
    navigate(cleaned);
  };

  const announcementEnabled = settings?.announcement_config?.enabled !== false;
  const announcementBg = settings?.announcement_config?.bg_color || '#F1EDE7';
  const announcementText = settings?.announcement_config?.text_color || '#171717';
  const instagramUrl = normalizeSocialUrl(
    settings?.social_links?.instagram,
    'https://www.instagram.com/outfitsbykd02/'
  );
  const facebookUrl = normalizeSocialUrl(
    settings?.social_links?.facebook,
    'https://www.facebook.com/outfitsbykd'
  );
  const tiktokUrl = normalizeSocialUrl(
    settings?.social_links?.tiktok,
    'https://www.tiktok.com/@outfits.kd.02'
  );

  return (
    <>
      <div
        ref={topSentinelRef}
        aria-hidden="true"
        className="h-3 w-full pointer-events-none -mb-3 no-print"
      />
      <div className="sticky top-0 z-40 no-print transform-gpu">
        {/* Rotating Top Announcement Bar (Free Delivery, Return Policy, Big Announcements & Active Sales) */}
        {announcementEnabled && !barDismissed && (
          <RotatingAnnouncementBar
            slides={announcementSlides}
            bgColor={announcementBg}
            textColor={announcementText}
            onNavigate={handleLink}
            onDismiss={() => setBarDismissed(true)}
          />
        )}

        {/* White Storefront Header */}
        <header
          className={`relative border-b border-[var(--border)] bg-[var(--white)] transition-shadow duration-300 ${
            scrolled ? 'shadow-[var(--shadow)]' : ''
          }`}
          onMouseLeave={() => setMegaOpenId(null)}
        >
        <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] grid grid-cols-[44px_1fr_auto] items-center gap-2 h-[68px] md:flex md:h-[80px] lg:h-[88px] md:items-center md:justify-between md:gap-6">
          {/* Mobile menu trigger */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            className="md:hidden flex h-11 w-11 items-center justify-center rounded-[var(--radius)] text-[var(--text)] hover:bg-[var(--off-white)] transition-colors cursor-pointer"
          >
            <Menu className="h-5 w-5" strokeWidth={1.6} />
          </button>

          {/* Brand Wordmark & Logo (larger & clear on desktop) */}
          <div className="brand flex items-center gap-2 min-w-0 md:flex-initial md:shrink-0">
            <button
              type="button"
              onClick={() => handleLink('/')}
              className="inline-flex min-h-[44px] items-center gap-2.5 md:gap-3 min-w-0 text-left cursor-pointer group"
            >
              {logoUrl && !logoImgError ? (
                <img
                  src={logoUrl}
                  alt={settings?.logo_text || 'Outfits By KD'}
                  width={160}
                  height={52}
                  referrerPolicy="no-referrer"
                  decoding="async"
                  onError={() => setLogoImgError(true)}
                  className="h-9 md:h-11 lg:h-13 w-auto max-w-[116px] md:max-w-[148px] lg:max-w-[168px] shrink-0 object-contain bg-transparent"
                />
              ) : (
                <span className="keep-round flex h-9 w-9 md:h-11 md:w-11 shrink-0 items-center justify-center border border-[var(--dark)] bg-[var(--dark)] text-xs md:text-sm font-medium tracking-[0.12em] text-[var(--white)] transition-opacity group-hover:opacity-90 font-display">
                  KD
                </span>
              )}
              <span className="brand-name font-display text-[15px] md:text-[21px] lg:text-[25px] tracking-[0.06em] whitespace-nowrap overflow-hidden text-ellipsis font-medium text-[var(--text)] leading-none">
                {settings?.logo_text || 'OUTFITS BY KD'}
              </span>
            </button>
          </div>

          {/* Single-Line Navigation Links */}
          <nav className="hidden md:flex items-center gap-5 lg:gap-8 text-[11px] font-medium tracking-[0.12em] uppercase text-[var(--text-muted)]" aria-label="Main navigation">
            {navItems.slice(0, 6).map((item) => {
              const hasChildren = Boolean(item.children && item.children.length > 0);
              const active = isNavActive(item.url);
              return (
                <div
                  key={item.id}
                  className="relative"
                  onMouseEnter={() => setMegaOpenId(hasChildren ? item.id : null)}
                >
                  <button
                    type="button"
                    onClick={() => handleLink(item.url)}
                    className={`inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b ${
                      active
                        ? 'text-[var(--text)] font-semibold border-[var(--dark)]'
                        : 'text-[var(--text-muted)] border-transparent hover:text-[var(--text)] hover:border-[var(--border)]'
                    }`}
                  >
                    <span>{item.label}</span>
                    {hasChildren && <ChevronDown className="h-3.5 w-3.5 opacity-70" strokeWidth={1.6} />}
                  </button>
                </div>
              );
            })}
          </nav>

          {/* Search, Wishlist, Profile & Bag */}
          <div className="header-actions flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search store"
              className="search-btn flex h-11 w-11 items-center justify-center rounded-[var(--radius)] text-[var(--text)] hover:bg-[var(--off-white)] shrink-0 cursor-pointer transition-colors"
            >
              <Search className="h-[18px] w-[18px]" strokeWidth={1.6} />
            </button>
            <button
              type="button"
              onClick={() => handleLink('/wishlist')}
              aria-label="Wishlist"
              className="hidden sm:flex relative h-11 w-11 items-center justify-center rounded-[var(--radius)] text-[var(--text)] hover:bg-[var(--off-white)] cursor-pointer transition-colors"
            >
              <Heart className="h-[18px] w-[18px]" strokeWidth={1.6} />
              {wishlistIds.length > 0 && (
                <span className="keep-round absolute top-1.5 right-1.5 h-4 min-w-[16px] px-1 bg-[var(--dark)] text-[9px] font-semibold text-[var(--white)] flex items-center justify-center">
                  {wishlistIds.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleLink('/account')}
              aria-label="Customer account"
              className="hidden sm:flex h-11 w-11 items-center justify-center rounded-[var(--radius)] text-[var(--text)] hover:bg-[var(--off-white)] transition-colors cursor-pointer"
              title={customer ? customer.name : 'Account'}
            >
              {customer?.name ? (
                <span className="keep-round flex h-8 w-8 items-center justify-center border border-[var(--dark)] bg-[var(--white)] text-[11px] font-semibold uppercase text-[var(--text)]">
                  {customer.name.trim().slice(0, 1)}
                </span>
              ) : (
                <User className="h-[18px] w-[18px]" strokeWidth={1.6} />
              )}
            </button>
            <button
              type="button"
              onClick={() => setCartDrawerOpen(true)}
              className="bag-btn inline-flex min-h-[44px] items-center justify-center gap-1.5 sm:gap-2 rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--dark)] px-3.5 sm:px-5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--white)] hover:bg-[#2a2a2a] hover:border-[#2a2a2a] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
              <span className="label">Bag</span>
              <span className="tabular-nums">({cartCount})</span>
            </button>
          </div>
        </div>

        {/* Desktop & Tablet Mega Menu Dropdown */}
        {megaOpenId !== null && (
          <div className="hidden md:block absolute inset-x-0 top-full border-b border-[var(--border)] bg-[var(--white)] shadow-[var(--shadow)]">
            {(() => {
              const parent = navItems.find((m) => m.id === megaOpenId);
              if (!parent || !parent.children?.length) return null;
              return (
                <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] grid grid-cols-12 gap-8 py-10">
                  <div className="col-span-5 space-y-4">
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">{parent.label}</p>
                      <span className="block h-px w-10 bg-[var(--border)]" />
                    </div>
                    <ul className="space-y-1.5">
                      {parent.children.map((child) => (
                        <li key={child.id}>
                          <button
                            type="button"
                            onClick={() => handleLink(child.url)}
                            className="inline-flex min-h-[44px] items-center text-sm font-medium text-[var(--text)] hover:underline underline-offset-4 cursor-pointer"
                          >
                            {child.label}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="col-span-7 grid grid-cols-2 gap-5">
                    {parent.children
                      .filter((c) => c.featured_image)
                      .slice(0, 2)
                      .map((feat) => (
                        <button
                          key={feat.id}
                          type="button"
                          onClick={() => handleLink(feat.url)}
                          className="group relative aspect-[4/3] overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] text-left cursor-pointer"
                        >
                          <ProductImage src={feat.featured_image} alt={feat.label} className="h-full w-full transition-transform duration-300 group-hover:scale-[1.04]" />
                          <div className="absolute inset-x-0 bottom-0 bg-[var(--white)]/95 border-t border-[var(--border)] px-4 py-3">
                            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text)]">
                              {feat.label}
                            </span>
                          </div>
                        </button>
                      ))}
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </header>

      {/* Mobile Slide-In Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden bg-[#171717]/45">
          <div className="w-80 max-w-[85vw] bg-[var(--white)] h-full flex flex-col border-r border-[var(--border)] shadow-[var(--shadow-hover)]">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
              <span className="inline-flex items-center gap-2.5 font-display text-base font-medium tracking-[0.06em] text-[var(--text)]">
                {logoUrl && !logoImgError ? (
                  <img
                    src={logoUrl}
                    alt={settings?.logo_text || 'Outfits By KD'}
                    width={108}
                    height={36}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    decoding="async"
                    onError={() => setLogoImgError(true)}
                    className="h-9 w-auto max-w-[108px] object-contain"
                  />
                ) : (
                  <span className="keep-round flex h-8 w-8 items-center justify-center bg-[var(--dark)] text-[11px] font-display text-[var(--white)]">
                    KD
                  </span>
                )}
                <span>{settings?.logo_text || 'OUTFITS BY KD'}</span>
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close mobile menu"
                className="flex h-11 w-11 items-center justify-center rounded-[var(--radius)] text-[var(--text-muted)] hover:bg-[var(--off-white)] hover:text-[var(--text)] cursor-pointer"
              >
                <X className="h-5 w-5" strokeWidth={1.6} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 divide-y divide-[var(--border)]">
              {navItems.map((item) => {
                const hasChildren = Boolean(item.children && item.children.length > 0);
                const isOpen = mobileAccordionId === item.id;
                const active = isNavActive(item.url);
                return (
                  <div key={item.id} className="py-1">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => handleLink(item.url)}
                        className={`min-h-[44px] text-xs uppercase tracking-[0.12em] text-left flex-1 cursor-pointer ${
                          active
                            ? 'font-semibold text-[var(--text)] underline decoration-[var(--dark)] underline-offset-4'
                            : 'font-medium text-[var(--text-muted)]'
                        }`}
                      >
                        {item.label}
                      </button>
                      {hasChildren && (
                        <button
                          type="button"
                          onClick={() => setMobileAccordionId(isOpen ? null : item.id)}
                          aria-label={`Toggle ${item.label} submenu`}
                          className="flex h-11 w-11 items-center justify-center text-[var(--text-muted)] cursor-pointer"
                        >
                          <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180 text-[var(--text)]' : ''}`} strokeWidth={1.6} />
                        </button>
                      )}
                    </div>
                    {hasChildren && isOpen && (
                      <div className="mb-2 pl-3 space-y-1 border-l border-[var(--border)]">
                        {item.children!.map((sub) => (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => handleLink(sub.url)}
                            className="flex min-h-[44px] w-full items-center text-left text-sm text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                          >
                            {sub.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="pt-4 space-y-1">
                <button
                  type="button"
                  onClick={() => handleLink('/account')}
                  className="flex min-h-[44px] items-center gap-3 w-full rounded-[var(--radius)] px-2 text-xs font-medium uppercase tracking-[0.12em] text-[var(--text)] hover:bg-[var(--off-white)] cursor-pointer"
                >
                  <span className="keep-round flex h-7 w-7 items-center justify-center border border-[var(--border)] bg-[var(--white)] text-[10px] font-semibold text-[var(--text)]">
                    {customer?.name ? customer.name.trim().slice(0, 1).toUpperCase() : <User className="h-3.5 w-3.5" />}
                  </span>
                  <span>{customer ? customer.name : 'Customer Account'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleLink('/wishlist')}
                  className="flex min-h-[44px] items-center gap-3 w-full rounded-[var(--radius)] px-2 text-xs font-medium uppercase tracking-[0.12em] text-[var(--text)] hover:bg-[var(--off-white)] cursor-pointer"
                >
                  <Heart className="h-4 w-4 text-[var(--dark)]" strokeWidth={1.6} />
                  <span>Wishlist ({wishlistIds.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleLink('/admin')}
                  className="flex min-h-[44px] items-center gap-3 w-full rounded-[var(--radius)] px-2 text-xs font-medium uppercase tracking-[0.12em] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--off-white)] cursor-pointer"
                >
                  <span>Admin Panel</span>
                </button>
              </div>
              <div className="pt-4 flex items-center gap-2.5">
                <a
                  href={instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Instagram"
                  className="flex h-11 w-11 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] text-[var(--text-muted)] hover:border-[var(--dark)] hover:text-[var(--text)] transition-colors"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <rect x="3" y="3" width="18" height="18" rx="4" />
                    <circle cx="12" cy="12" r="4" />
                    <circle cx="17.5" cy="6.5" r="0.8" fill="currentColor" />
                  </svg>
                </a>
                <a
                  href={facebookUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Facebook"
                  className="flex h-11 w-11 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] text-[var(--text-muted)] hover:border-[var(--dark)] hover:text-[var(--text)] transition-colors"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <path d="M15 3h-3a4 4 0 0 0-4 4v3H5v4h3v7h4v-7h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
                  </svg>
                </a>
                <a
                  href={tiktokUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="TikTok"
                  className="flex h-11 w-11 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] text-[var(--text-muted)] hover:border-[var(--dark)] hover:text-[var(--text)] transition-colors"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5" />
                  </svg>
                </a>
              </div>
            </div>
          </div>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}
    </div>
    </>
  );
}
