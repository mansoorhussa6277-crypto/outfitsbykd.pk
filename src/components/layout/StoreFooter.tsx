import React, { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { apiFetch } from '../../utils/api';
import { normalizeSocialUrl } from '../../utils/themeDefaults';
import { Button } from '../ui/DesignSystem';

export function StoreFooter() {
  const { settings, menus, navigate, lang, setLang, currency, setCurrency, showToast, t } = useStore();
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [footerLogoError, setFooterLogoError] = useState(false);

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/newsletter', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      showToast(res.message, 'success');
      setEmail('');
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const whatsappNumber = settings?.whatsapp_number || '923709317114';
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
  const footerLogoUrl = String(settings?.footer_logo_url || '').trim() || String(settings?.logo_url || '').trim();
  const footerLogoText = String(settings?.footer_logo_text || '').trim() || String(settings?.logo_text || '').trim() || 'OUTFITS BY KD';

  useEffect(() => {
    setFooterLogoError(false);
  }, [footerLogoUrl]);

  const renderFooterLink = (item: { id: number; label: string; url: string }) => {
    const href = String(item.url || '').trim() || '/';
    const isExternal = /^(https?:\/\/|mailto:|tel:)/i.test(href);
    if (isExternal) {
      return (
        <a
          href={href}
          target={/^https?:\/\//i.test(href) ? '_blank' : undefined}
          rel={/^https?:\/\//i.test(href) ? 'noopener noreferrer' : undefined}
          className="text-[var(--footer-muted)] hover:text-[var(--footer-heading)] hover:underline underline-offset-4 cursor-pointer transition-colors"
        >
          {item.label}
        </a>
      );
    }
    return (
      <button
        type="button"
        onClick={() => navigate(href)}
        className="text-[var(--footer-muted)] hover:text-[var(--footer-heading)] hover:underline underline-offset-4 cursor-pointer transition-colors text-left"
      >
        {item.label}
      </button>
    );
  };

  return (
    <footer className="border-t border-[rgba(247,245,242,0.14)] bg-[var(--dark)] text-[var(--footer-heading)] no-print">
      <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] store-section space-y-14">
        {/* Top Brand & Dispatch Row */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-10 border-b border-[rgba(247,245,242,0.14)] pb-12">
          <div className="space-y-4 max-w-md">
            <div className="flex items-center gap-3">
              {footerLogoUrl && !footerLogoError ? (
                <img
                  src={footerLogoUrl}
                  alt={footerLogoText}
                  width={148}
                  height={44}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setFooterLogoError(true)}
                  className="h-11 w-auto max-w-[148px] shrink-0 rounded-[var(--radius)] object-contain bg-[var(--white)] p-1.5"
                />
              ) : (
                <span className="keep-round flex h-10 w-10 shrink-0 items-center justify-center bg-[var(--footer-heading)] text-xs font-display font-medium tracking-[0.12em] text-[var(--dark)]">
                  KD
                </span>
              )}
              <h3 className="font-display text-2xl font-medium tracking-[0.06em] text-[var(--footer-heading)]">
                {footerLogoText}
              </h3>
            </div>
            <p className="text-sm leading-relaxed text-[var(--footer-muted)]">
              Quality fabric, careful stitching, and a comfortable fit for every day. Delivery all over Pakistan.
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <div className="inline-flex rounded-[var(--radius)] border border-[rgba(247,245,242,0.22)] bg-[#222222] p-0.5 text-[11px] uppercase tracking-[0.12em]">
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`min-h-[44px] rounded-[calc(var(--radius)-4px)] px-3.5 cursor-pointer transition-colors ${
                    lang === 'en' ? 'bg-[var(--footer-heading)] text-[var(--dark)] font-semibold' : 'text-[var(--footer-muted)] hover:text-[var(--footer-heading)]'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setLang('ur')}
                  className={`min-h-[44px] rounded-[calc(var(--radius)-4px)] px-3.5 cursor-pointer transition-colors ${
                    lang === 'ur' ? 'bg-[var(--footer-heading)] text-[var(--dark)] font-semibold' : 'text-[var(--footer-muted)] hover:text-[var(--footer-heading)]'
                  }`}
                >
                  اردو
                </button>
              </div>
              <div className="inline-flex rounded-[var(--radius)] border border-[rgba(247,245,242,0.22)] bg-[#222222] p-0.5 text-[11px] uppercase tracking-[0.12em]">
                <button
                  type="button"
                  onClick={() => setCurrency('PKR')}
                  className={`min-h-[44px] rounded-[calc(var(--radius)-4px)] px-3.5 cursor-pointer transition-colors ${
                    currency === 'PKR' ? 'bg-[var(--footer-heading)] text-[var(--dark)] font-semibold' : 'text-[var(--footer-muted)] hover:text-[var(--footer-heading)]'
                  }`}
                >
                  PKR
                </button>
                <button
                  type="button"
                  onClick={() => setCurrency('USD')}
                  className={`min-h-[44px] rounded-[calc(var(--radius)-4px)] px-3.5 cursor-pointer transition-colors ${
                    currency === 'USD' ? 'bg-[var(--footer-heading)] text-[var(--dark)] font-semibold' : 'text-[var(--footer-muted)] hover:text-[var(--footer-heading)]'
                  }`}
                >
                  USD
                </button>
              </div>
            </div>
          </div>

          <form onSubmit={handleSubscribe} className="w-full max-w-md space-y-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--footer-heading)]">Atelier Dispatch</p>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email for private releases"
                className="flex-1 min-h-[52px] rounded-[var(--radius)] border border-[rgba(247,245,242,0.24)] bg-[#222222] px-4 text-sm text-[var(--footer-heading)] placeholder:text-[var(--footer-muted)] focus:border-[var(--footer-heading)] focus:outline-none"
              />
              <Button
                type="submit"
                size="md"
                disabled={submitting}
                className="w-full sm:w-auto min-h-[52px] !rounded-[var(--radius)] !bg-[var(--footer-heading)] !text-[var(--dark)] !border-[var(--footer-heading)] hover:!bg-[var(--beige)]"
              >
                {submitting ? 'Joining...' : 'Subscribe'}
              </Button>
            </div>
          </form>
        </div>

        {/* Clean 4-Column Navigation Grid: Shop | Help | Policies | Contact */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-8">
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--footer-heading)]">Shop</h4>
            <ul className="space-y-2 text-sm">
              {menus.footerShop
                .filter((item) => item.is_visible !== 0)
                .map((item) => (
                  <li key={item.id}>{renderFooterLink(item)}</li>
                ))}
            </ul>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--footer-heading)]">Help</h4>
            <ul className="space-y-2 text-sm">
              {menus.footerHelp
                .filter((item) => item.is_visible !== 0)
                .map((item) => (
                  <li key={item.id}>{renderFooterLink(item)}</li>
                ))}
              <li>
                <button
                  type="button"
                  onClick={() => navigate('/admin')}
                  className="text-[var(--footer-heading)] font-medium hover:underline underline-offset-4 cursor-pointer"
                >
                  {t('adminPortal')}
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--footer-heading)]">Policies</h4>
            <ul className="space-y-2 text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => navigate('/returns')}
                  className="text-[var(--footer-muted)] hover:text-[var(--footer-heading)] hover:underline underline-offset-4 cursor-pointer transition-colors"
                >
                  7-Day Return & Exchange
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => navigate('/shipping')}
                  className="text-[var(--footer-muted)] hover:text-[var(--footer-heading)] hover:underline underline-offset-4 cursor-pointer transition-colors"
                >
                  Shipping Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => navigate('/pages/privacy-policy')}
                  className="text-[var(--footer-muted)] hover:text-[var(--footer-heading)] hover:underline underline-offset-4 cursor-pointer transition-colors"
                >
                  Privacy Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => navigate('/pages/terms')}
                  className="text-[var(--footer-muted)] hover:text-[var(--footer-heading)] hover:underline underline-offset-4 cursor-pointer transition-colors"
                >
                  Terms of Service
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--footer-heading)]">Contact</h4>
            <div className="space-y-2 text-xs text-[var(--footer-muted)] leading-relaxed">
              <p>{settings?.address || 'Malikpur, Main Chakri Road Rawalpindi, Pakistan'}</p>
              <p>{settings?.contact_phone || '+923709317114'}</p>
              <p className="break-all">{settings?.contact_email || 'mansoorbalti112@gmail.com'}</p>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <a
                href={`https://wa.me/${whatsappNumber}`}
                target="_blank"
                rel="noreferrer"
                aria-label="WhatsApp"
                className="flex h-9 w-9 items-center justify-center rounded-[var(--radius)] border border-[rgba(247,245,242,0.22)] bg-[#222222] text-[var(--footer-muted)] hover:border-[var(--footer-heading)] hover:text-[var(--footer-heading)] transition-colors"
              >
                <MessageCircle className="h-4 w-4" strokeWidth={1.75} />
              </a>
              <a
                href={instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Instagram"
                className="flex h-9 w-9 items-center justify-center rounded-[var(--radius)] border border-[rgba(247,245,242,0.22)] bg-[#222222] text-[var(--footer-muted)] hover:border-[var(--footer-heading)] hover:text-[var(--footer-heading)] transition-colors"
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
                className="flex h-9 w-9 items-center justify-center rounded-[var(--radius)] border border-[rgba(247,245,242,0.22)] bg-[#222222] text-[var(--footer-muted)] hover:border-[var(--footer-heading)] hover:text-[var(--footer-heading)] transition-colors"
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
                className="flex h-9 w-9 items-center justify-center rounded-[var(--radius)] border border-[rgba(247,245,242,0.22)] bg-[#222222] text-[var(--footer-muted)] hover:border-[var(--footer-heading)] hover:text-[var(--footer-heading)] transition-colors"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5" />
                </svg>
              </a>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-[rgba(247,245,242,0.14)] pt-6 text-xs text-[var(--footer-muted)]">
          <p>© {new Date().getFullYear()} {settings?.store_name || 'Outfits By KD'}. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-4">
            <span>JazzCash</span>
            <span>·</span>
            <span>Easypaisa</span>
            <span>·</span>
            <span>Bank Transfer</span>
            <span>·</span>
            <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="hover:text-[var(--footer-heading)]">
              Sitemap
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
