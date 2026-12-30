import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, MessageCircle, Package, X } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { apiFetch } from '../../utils/api';
import { formatMoney } from '../../utils/format';
import {
  markReturningOrderPopupHandled,
  readRecentCustomerOrder,
  shouldShowReturningOrderPopup,
  type RecentOrderRef,
} from '../../utils/recentOrder';
import { OrderDetailsModal } from './OrderDetailsModal';
import { Button, Modal } from '../ui/DesignSystem';

function getCookieFlag(name: string): boolean {
  try {
    return document.cookie.split(';').some((part) => part.trim().startsWith(`${name}=1`));
  } catch {
    return false;
  }
}

function setCookieFlag(name: string, maxAgeSeconds: number) {
  try {
    document.cookie = `${name}=1; path=/; max-age=${maxAgeSeconds}; SameSite=Lax`;
  } catch {
    // ignore cookie errors
  }
}

export function GlobalExtras() {
  const { settings, currency, toasts, dismissToast, showToast, routePath } = useStore();
  const normalizedPath = routePath.split('?')[0];
  const isAdminRoute = normalizedPath === '/admin' || normalizedPath.startsWith('/admin/');
  const isMobileProductSticky = normalizedPath.startsWith('/product/') || normalizedPath.startsWith('/products/');
  const [showTop, setShowTop] = useState(false);
  const [cookieAccepted, setCookieAccepted] = useState<boolean>(() => getCookieFlag('obkd_cookie_ok'));
  const [popupOpen, setPopupOpen] = useState(false);
  const [popupEmail, setPopupEmail] = useState('');
  const popupHandledRef = useRef(false);
  const [returningOrder, setReturningOrder] = useState<RecentOrderRef | null>(null);
  const [returningPromptOpen, setReturningPromptOpen] = useState(false);
  const [returningDetailsOpen, setReturningDetailsOpen] = useState(false);

  const POPUP_COOKIE_KEY = 'outfitsbykd_popup_done';

  const markPopupDone = () => {
    popupHandledRef.current = true;
    setCookieFlag(POPUP_COOKIE_KEY, 60 * 60 * 24 * 30);
  };

  const isPopupDone = () => {
    if (popupHandledRef.current) return true;
    return getCookieFlag(POPUP_COOKIE_KEY);
  };

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || typeof document === 'undefined') return;
    const sentinel = document.createElement('div');
    sentinel.setAttribute('aria-hidden', 'true');
    sentinel.style.cssText = 'position:absolute;top:0;left:0;width:1px;height:420px;pointer-events:none;z-index:-1;';
    document.body.appendChild(sentinel);
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setShowTop(!entry.isIntersecting && entry.boundingClientRect.bottom <= 0);
      },
      { threshold: 0 }
    );
    io.observe(sentinel);
    return () => {
      io.disconnect();
      sentinel.remove();
    };
  }, []);

  // Returning customer order prompt: shown once per new open or hard/soft refresh,
  // never repeated across SPA navigation.
  useEffect(() => {
    if (isAdminRoute) return;
    if (!shouldShowReturningOrderPopup()) return;
    const saved = readRecentCustomerOrder();
    if (!saved) return;
    const timer = window.setTimeout(() => {
      if (!shouldShowReturningOrderPopup()) return;
      markReturningOrderPopupHandled();
      setReturningOrder(saved);
      setReturningPromptOpen(true);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [isAdminRoute]);

  useEffect(() => {
    if (isAdminRoute || !settings?.popup_enabled || isPopupDone()) return;

    let eligible = false;
    const dwellTimer = setTimeout(() => {
      if (!isPopupDone()) {
        eligible = true;
      }
    }, 12000);

    const onMouseLeave = (e: MouseEvent) => {
      if (!eligible || isPopupDone() || e.clientY > 10) return;
      eligible = false;
      markPopupDone();
      document.removeEventListener('mouseleave', onMouseLeave);
      setPopupOpen(true);
    };
    document.addEventListener('mouseleave', onMouseLeave);
    return () => {
      clearTimeout(dwellTimer);
      document.removeEventListener('mouseleave', onMouseLeave);
    };
  }, [settings?.popup_enabled, isAdminRoute]);

  const handleClosePopup = () => {
    markPopupDone();
    setPopupOpen(false);
  };

  const handlePopupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ message: string }>('/api/newsletter', {
        method: 'POST',
        body: JSON.stringify({ email: popupEmail }),
      });
      markPopupDone();
      showToast(res.message, 'success');
      setPopupOpen(false);
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  return (
    <>
      {/* Clean White Toast Notifications */}
      <div className={`fixed ${isAdminRoute ? 'bottom-5' : isMobileProductSticky ? 'bottom-36 lg:bottom-20' : 'bottom-20'} right-4 z-50 flex flex-col gap-2 max-w-sm no-print`}>
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`flex items-center justify-between gap-3 rounded-[var(--radius)] px-4 py-3 text-xs font-medium border shadow-[var(--shadow)] ${
              toast.tone === 'error'
                ? 'bg-[var(--beige)] text-[var(--text)] border-[var(--dark)]'
                : 'bg-[var(--white)] text-[var(--text)] border-[var(--border)]'
            }`}
          >
            <span className="flex items-center gap-2">
              {toast.tone === 'success' && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--text)]" />}
              {toast.message}
            </span>
            <button type="button" onClick={() => dismissToast(toast.id)} className="opacity-70 hover:opacity-100 cursor-pointer">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>

      {/* Floating Back-to-Top & WhatsApp Concierge (Storefront Only) */}
      {!isAdminRoute && (
        <div className={`fixed ${isMobileProductSticky ? 'bottom-20 lg:bottom-5' : 'bottom-5'} right-4 z-40 flex items-center gap-2 no-print`}>
          {showTop && (
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              aria-label="Back to top"
              className="keep-round flex h-11 w-11 items-center justify-center border border-[var(--border)] bg-[var(--white)] text-[var(--text)] shadow-[var(--shadow)] hover:bg-[var(--off-white)] transition-colors cursor-pointer"
            >
              <ArrowUp className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
          <a
            href={`https://wa.me/${settings?.whatsapp_number || '923709317114'}?text=${encodeURIComponent('Assalam-o-Alaikum, I would like assistance with an order at Outfits By KD.')}`}
            target="_blank"
            rel="noreferrer"
            aria-label="WhatsApp"
            title="Order Support on WhatsApp"
            className="keep-round flex h-11 w-11 items-center justify-center border border-[var(--dark)] bg-[var(--dark)] text-[var(--white)] shadow-[var(--shadow)] hover:opacity-90 transition-opacity"
          >
            <MessageCircle className="h-5 w-5" strokeWidth={1.75} />
          </a>
        </div>
      )}

      {/* Cookie Consent Notice (Storefront Only) */}
      {!isAdminRoute && !cookieAccepted && (
        <div
          className={`fixed ${isMobileProductSticky ? 'bottom-20 lg:bottom-5' : 'bottom-5'} left-4 right-20 sm:right-auto sm:max-w-sm z-40 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] p-4 shadow-[var(--shadow-hover)] no-print`}
        >
          <p className="text-xs text-[var(--text-muted)] leading-relaxed">
            We use essential session storage and cookies to preserve your shopping bag, wishlist, and checkout preferences.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <Button
              size="sm"
              onClick={() => {
                setCookieAccepted(true);
                setCookieFlag('obkd_cookie_ok', 60 * 60 * 24 * 180);
              }}
            >
              Accept
            </Button>
          </div>
        </div>
      )}

      {/* Newsletter / Discount Exit-Intent Popup (Storefront Only) */}
      {!isAdminRoute && (
        <Modal open={popupOpen} onClose={handleClosePopup} title={settings?.popup_title || 'Unlock 10% Off'} maxWidth="max-w-md">
          <div className="space-y-4">
            <p className="text-sm text-[var(--text-muted)]">{settings?.popup_subtitle}</p>
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] px-4 py-3 text-center">
              <span className="text-xs text-[var(--text-muted)] block">Use code at checkout</span>
              <span className="font-mono text-base font-bold tracking-wider text-[var(--text)]">
                {settings?.popup_discount_code || 'WELCOME10'}
              </span>
            </div>
            <form onSubmit={handlePopupSubmit} className="space-y-3">
              <input
                type="email"
                required
                value={popupEmail}
                onChange={(e) => setPopupEmail(e.target.value)}
                placeholder="Enter your email address"
                className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-3.5 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]/65 focus:border-[var(--dark)] focus:outline-none"
              />
              <Button type="submit" className="w-full">
                Claim 10% Dispatch Offer
              </Button>
            </form>
          </div>
        </Modal>
      )}
      {/* Returning Customer Recent Order Popup (Storefront Only, once per open/refresh) */}
      {!isAdminRoute && returningPromptOpen && returningOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Your Recent Order"
          className="fixed inset-0 z-[92] flex items-center justify-center bg-black/45 md:backdrop-blur-[2px] p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              markReturningOrderPopupHandled();
              setReturningPromptOpen(false);
            }
          }}
        >
          <div className="relative w-full max-w-[360px] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] p-5 shadow-[var(--shadow-hover)] space-y-4">
            <button
              type="button"
              aria-label="Cancel"
              onClick={() => {
                markReturningOrderPopupHandled();
                setReturningPromptOpen(false);
              }}
              className="keep-round absolute right-3.5 top-3.5 flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--off-white)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="flex flex-col items-center text-center gap-2">
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--off-white)]">
                <Package className="h-5 w-5 text-[var(--text)]" />
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--text-muted)]">Welcome Back</p>
                <h2 className="mt-0.5 text-base font-semibold text-[var(--text)]">View Your Recent Order</h2>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Check live payment status and tracking for order{' '}
                  <span className="font-mono font-semibold text-[var(--text)]">{returningOrder.order_number}</span>
                  {typeof returningOrder.total === 'number' && returningOrder.total > 0
                    ? ` (${formatMoney(returningOrder.total, currency)})`
                    : ''}
                  .
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  markReturningOrderPopupHandled();
                  setReturningPromptOpen(false);
                }}
                className="min-h-[40px] rounded-[var(--radius)] border border-[var(--dark)] bg-transparent px-3 text-xs font-semibold text-[var(--text)] hover:bg-[var(--off-white)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  markReturningOrderPopupHandled();
                  setReturningPromptOpen(false);
                  setReturningDetailsOpen(true);
                }}
                className="min-h-[40px] rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--dark)] px-3 text-xs font-semibold text-[var(--white)] hover:opacity-90 cursor-pointer"
              >
                View Details
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Order Details & Tracking Modal for Returning Customer */}
      {!isAdminRoute && returningOrder && (
        <OrderDetailsModal
          open={returningDetailsOpen}
          orderRef={{
            order_number: returningOrder.order_number,
            phone: returningOrder.phone,
            email: returningOrder.email,
          }}
          onClose={() => setReturningDetailsOpen(false)}
        />
      )}
    </>
  );
}
