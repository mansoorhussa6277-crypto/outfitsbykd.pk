import React, { useEffect, useState } from 'react';
import { ChevronDown, Heart, Menu, Search, ShoppingBag, User, X } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { ProductImage } from '../ui/DesignSystem';
import { normalizeSocialUrl } from '../../utils/themeDefaults';
import type { MenuItem } from '../../types/store';

export function StoreHeader() {
  const {
    settings,
    menus,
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

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const announcementMessage =
    settings?.announcement_messages?.[0] || 'Delivery All Over Pakistan | Easy 7-Day Exchange';
  const currentPathname = (routePath.split('?')[0] || '/').replace(/\/+$/, '') || '/';

  const isNavActive = (url: string) => {
    const target = (url.split('?')[0] || '/').replace(/\/+$/, '') || '/';
    if (target === '/' || target === '/index.html') {
      return currentPathname === '/' || currentPathname === '/index.html';
    }
    if (target === '/collections/all') {
      return (
        currentPathname === '/collections/all' ||
        (currentPathname.startsWith('/collections/') && currentPathname !== '/collections/new-arrivals')
      );
    }
    return currentPathname === target || currentPathname.startsWith(`${target}/`);
  };

  const navItems = React.useMemo(() => {
    const defaultItems: MenuItem[] = [
      { id: -1, menu_id: 0, parent_id: null, label: 'Home', url: '/', position: 1, featured_image: null },
      { id: -2, menu_id: 0, parent_id: null, label: 'New In', url: '/collections/new-arrivals', position: 2, featured_image: null },
      { id: -3, menu_id: 0, parent_id: null, label: 'Collections', url: '/collections/all', position: 3, featured_image: null },
      { id: -4, menu_id: 0, parent_id: null, label: 'Contact', url: '/pages/contact', position: 4, featured_image: null },
      { id: -5, menu_id: 0, parent_id: null, label: 'Track Order', url: '/track', position: 5, featured_image: null },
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
    navigate(url);
  };

  const announcementEnabled = settings?.announcement_config?.enabled !== false;
  const announcementBg = settings?.announcement_config?.bg_color || '#F7F7F8';
  const announcementText = settings?.announcement_config?.text_color || '#1F2937';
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
    <div className="sticky top-0 z-40 no-print">
      {/* Clean Top Announcement Bar with Social Icons on Desktop */}
      {announcementEnabled && !barDismissed && (
        <div
          className="relative flex h-8 items-center justify-center border-b border-[#E8E8E8] px-9 md:px-28 text-[11px] font-medium tracking-[0.06em]"
          style={{ backgroundColor: announcementBg, color: announcementText }}
        >
          <div className="hidden md:flex items-center gap-2.5 absolute left-4">
            <a
              href={instagramUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Instagram"
              className="text-current opacity-75 hover:opacity-100 transition-opacity"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.75">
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
              className="text-current opacity-75 hover:opacity-100 transition-opacity"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.75">
                <path d="M15 3h-3a4 4 0 0 0-4 4v3H5v4h3v7h4v-7h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
              </svg>
            </a>
            <a
              href={tiktokUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="TikTok"
              className="text-current opacity-75 hover:opacity-100 transition-opacity"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5" />
              </svg>
            </a>
          </div>
          <p className="truncate whitespace-nowrap text-center">{announcementMessage}</p>
          <button
            type="button"
            onClick={() => setBarDismissed(true)}
            aria-label="Dismiss announcement"
            className="absolute right-2.5 rounded p-1 text-current opacity-75 hover:opacity-100 transition-opacity cursor-pointer"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* White Boutique Header */}
      <header
        className={`relative border-b border-[#E8E8E8] transition-all duration-200 ${
          scrolled ? 'bg-white/95 backdrop-blur-md shadow-[0_2px_12px_rgba(0,0,0,0.03)]' : 'bg-white'
        }`}
        onMouseLeave={() => setMegaOpenId(null)}
      >
        <div className="mx-auto grid grid-cols-[44px_1fr_auto] items-center gap-2.5 px-3.5 h-[62px] md:flex md:h-16 md:max-w-[1440px] md:items-center md:justify-between md:gap-4 lg:gap-7 md:px-[24px]">
          {/* Mobile menu trigger */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            className="md:hidden flex h-10 w-10 items-center justify-center rounded-lg text-[#1F2937] hover:bg-[#F7F7F8] transition-colors cursor-pointer"
          >
            <Menu className="h-5 w-5" strokeWidth={1.75} />
          </button>

          {/* Brand Wordmark & Logo */}
          <div className="brand flex items-center gap-2 min-w-0 md:flex-initial md:shrink-0">
            <button
              type="button"
              onClick={() => handleLink('/')}
              className="inline-flex items-center gap-2 md:gap-2.5 min-w-0 text-left cursor-pointer group"
            >
              {settings?.logo_url ? (
                <img
                  src={settings.logo_url}
                  alt={settings.logo_text || 'Outfits By KD'}
                  className="keep-round h-8 w-8 shrink-0 object-cover border border-[#E8E8E8] bg-[#F7F7F8]"
                />
              ) : (
                <span className="keep-round flex h-8 w-8 shrink-0 items-center justify-center border border-[#E8E8E8] bg-[#1F2937] text-xs font-semibold tracking-wider text-white group-hover:bg-[#374151] transition-colors">
                  KD
                </span>
              )}
              <span className="brand-name text-[13px] tracking-[0.08em] whitespace-nowrap overflow-hidden text-ellipsis md:text-base font-semibold text-[#1F2937]">
                {settings?.logo_text || 'OUTFITS BY KD'}
              </span>
            </button>
          </div>

          {/* Single-Line Navigation Links */}
          <nav className="hidden md:flex items-center gap-4 lg:gap-7 text-xs font-medium tracking-[0.06em] uppercase text-[#6B7280]" aria-label="Main navigation">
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
                    className={`inline-flex items-center gap-1 py-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'text-[#1F2937] font-semibold underline decoration-[#1F2937] decoration-2 underline-offset-[6px]'
                        : 'text-[#6B7280] hover:text-[#1F2937]'
                    }`}
                  >
                    <span>{item.label}</span>
                    {hasChildren && <ChevronDown className="h-3.5 w-3.5 opacity-70" strokeWidth={1.75} />}
                  </button>
                </div>
              );
            })}
          </nav>

          {/* Search, Wishlist, Profile & Bag */}
          <div className="header-actions flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search store"
              className="search-btn flex h-9 w-9 items-center justify-center rounded-lg text-[#1F2937] hover:bg-[#F7F7F8] shrink-0 cursor-pointer transition-colors"
            >
              <Search className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => handleLink('/wishlist')}
              aria-label="Wishlist"
              className="hidden sm:flex relative h-9 w-9 items-center justify-center rounded-lg text-[#1F2937] hover:bg-[#F7F7F8] cursor-pointer transition-colors"
            >
              <Heart className="h-[18px] w-[18px]" strokeWidth={1.75} />
              {wishlistIds.length > 0 && (
                <span className="keep-round absolute top-1 right-1 h-4 min-w-[16px] px-1 bg-[#1F2937] text-[9px] font-mono font-semibold text-white flex items-center justify-center">
                  {wishlistIds.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleLink('/account')}
              aria-label="Customer account"
              className="keep-round hidden sm:flex h-8 w-8 items-center justify-center border border-[#E8E8E8] bg-[#F7F7F8] text-[#1F2937] hover:border-[#1F2937] hover:bg-white transition-colors cursor-pointer"
              title={customer ? customer.name : 'Account'}
            >
              {customer?.name ? (
                <span className="text-[11px] font-semibold uppercase text-[#1F2937]">
                  {customer.name.trim().slice(0, 1)}
                </span>
              ) : (
                <User className="h-4 w-4" strokeWidth={1.75} />
              )}
            </button>
            <button
              type="button"
              onClick={() => setCartDrawerOpen(true)}
              className="bag-btn inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg border border-[#1F2937] bg-[#1F2937] px-3 h-9 text-xs font-medium text-white hover:bg-[#374151] hover:border-[#374151] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span className="label">Bag</span>
              <span className="tabular-nums">({cartCount})</span>
            </button>
          </div>
        </div>

        {/* Desktop & Tablet Mega Menu Dropdown */}
        {megaOpenId !== null && (
          <div className="hidden md:block absolute inset-x-0 top-full border-b border-[#E8E8E8] bg-white shadow-lg">
            {(() => {
              const parent = navItems.find((m) => m.id === megaOpenId);
              if (!parent || !parent.children?.length) return null;
              return (
                <div className="mx-auto grid max-w-[1440px] grid-cols-12 gap-8 px-[24px] py-8">
                  <div className="col-span-5 space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#6B7280]">{parent.label}</p>
                    <ul className="space-y-2.5">
                      {parent.children.map((child) => (
                        <li key={child.id}>
                          <button
                            type="button"
                            onClick={() => handleLink(child.url)}
                            className="text-sm font-medium text-[#1F2937] hover:underline underline-offset-4 cursor-pointer"
                          >
                            {child.label}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="col-span-7 grid grid-cols-2 gap-4">
                    {parent.children
                      .filter((c) => c.featured_image)
                      .slice(0, 2)
                      .map((feat) => (
                        <button
                          key={feat.id}
                          type="button"
                          onClick={() => handleLink(feat.url)}
                          className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] text-left cursor-pointer"
                        >
                          <ProductImage src={feat.featured_image} alt={feat.label} className="h-full w-full transition-transform duration-500 group-hover:scale-105" />
                          <div className="absolute inset-x-0 bottom-0 bg-white/90 backdrop-blur-xs border-t border-[#E8E8E8] px-3.5 py-2.5">
                            <span className="text-xs font-semibold text-[#1F2937]">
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
        <div className="fixed inset-0 z-50 flex md:hidden bg-black/30 backdrop-blur-[1px]">
          <div className="w-80 max-w-[85vw] bg-white h-full flex flex-col border-r border-[#E8E8E8] shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E8E8E8] px-5 py-4">
              <span className="inline-flex items-center gap-2 text-sm font-semibold tracking-wider text-[#1F2937]">
                {settings?.logo_url ? (
                  <img
                    src={settings.logo_url}
                    alt={settings.logo_text || 'Outfits By KD'}
                    className="keep-round h-7 w-7 object-cover border border-[#E8E8E8]"
                  />
                ) : (
                  <span className="keep-round flex h-7 w-7 items-center justify-center bg-[#1F2937] text-[11px] text-white">
                    KD
                  </span>
                )}
                <span>{settings?.logo_text || 'OUTFITS BY KD'}</span>
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close mobile menu"
                className="rounded-lg p-2 text-[#6B7280] hover:bg-[#F7F7F8] hover:text-[#1F2937] cursor-pointer"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 divide-y divide-[#E8E8E8]">
              {navItems.map((item) => {
                const hasChildren = Boolean(item.children && item.children.length > 0);
                const isOpen = mobileAccordionId === item.id;
                const active = isNavActive(item.url);
                return (
                  <div key={item.id} className="py-3">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => handleLink(item.url)}
                        className={`text-sm text-left flex-1 cursor-pointer ${
                          active
                            ? 'font-semibold text-[#1F2937] underline underline-offset-4'
                            : 'font-medium text-[#374151]'
                        }`}
                      >
                        {item.label}
                      </button>
                      {hasChildren && (
                        <button
                          type="button"
                          onClick={() => setMobileAccordionId(isOpen ? null : item.id)}
                          aria-label={`Toggle ${item.label} submenu`}
                          className="p-2 text-[#6B7280] cursor-pointer"
                        >
                          <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180 text-[#1F2937]' : ''}`} strokeWidth={1.75} />
                        </button>
                      )}
                    </div>
                    {hasChildren && isOpen && (
                      <div className="mt-2 pl-3 space-y-2 border-l border-[#E8E8E8]">
                        {item.children!.map((sub) => (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => handleLink(sub.url)}
                            className="block w-full text-left py-1 text-sm text-[#6B7280] hover:text-[#1F2937] cursor-pointer"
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
                  className="flex items-center gap-2.5 w-full rounded-lg px-2 py-2.5 text-sm font-medium text-[#1F2937] hover:bg-[#F7F7F8] cursor-pointer"
                >
                  <span className="keep-round flex h-6 w-6 items-center justify-center border border-[#E8E8E8] bg-[#F7F7F8] text-[10px] font-semibold text-[#1F2937]">
                    {customer?.name ? customer.name.trim().slice(0, 1).toUpperCase() : <User className="h-3.5 w-3.5" />}
                  </span>
                  <span>{customer ? customer.name : 'Customer Account'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleLink('/wishlist')}
                  className="flex items-center gap-2.5 w-full rounded-lg px-2 py-2.5 text-sm font-medium text-[#1F2937] hover:bg-[#F7F7F8] cursor-pointer"
                >
                  <Heart className="h-4 w-4 text-[#1F2937]" strokeWidth={1.75} />
                  <span>Wishlist ({wishlistIds.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleLink('/admin')}
                  className="flex items-center gap-2.5 w-full rounded-lg px-2 py-2.5 text-sm font-medium text-[#6B7280] hover:text-[#1F2937] hover:bg-[#F7F7F8] cursor-pointer"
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
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E8E8E8] bg-white text-[#6B7280] hover:border-[#1F2937] hover:text-[#1F2937] transition-colors"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75">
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
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E8E8E8] bg-white text-[#6B7280] hover:border-[#1F2937] hover:text-[#1F2937] transition-colors"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75">
                    <path d="M15 3h-3a4 4 0 0 0-4 4v3H5v4h3v7h4v-7h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
                  </svg>
                </a>
                <a
                  href={tiktokUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="TikTok"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E8E8E8] bg-white text-[#6B7280] hover:border-[#1F2937] hover:text-[#1F2937] transition-colors"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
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
  );
}
