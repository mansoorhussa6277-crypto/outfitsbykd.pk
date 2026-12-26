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
          className="text-[#6B7280] hover:text-[#1F2937] hover:underline underline-offset-4 cursor-pointer transition-colors"
        >
          {item.label}
        </a>
      );
    }
    return (
      <button
        type="button"
        onClick={() => navigate(href)}
        className="text-[#6B7280] hover:text-[#1F2937] hover:underline underline-offset-4 cursor-pointer transition-colors text-left"
      >
        {item.label}
      </button>
    );
  };

  return (
    <footer className="border-t border-[#E8E8E8] bg-[#F7F7F8] text-[#1F2937] no-print">
      <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] py-14 space-y-12">
        {/* Top Brand & Dispatch Row */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-8 border-b border-[#E8E8E8] pb-10">
          <div className="space-y-3 max-w-md">
            <div className="flex items-center gap-3">
              {footerLogoUrl && !footerLogoError ? (
                <img
                  src={footerLogoUrl}
                  alt={footerLogoText}
                  width={140}
                  height={40}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setFooterLogoError(true)}
                  className="h-10 w-auto max-w-[140px] shrink-0 rounded-md object-contain bg-transparent"
                />
              ) : (
                <span className="keep-round flex h-9 w-9 shrink-0 items-center justify-center bg-[#1F2937] text-xs font-semibold tracking-wider text-white">
                  KD
                </span>
              )}
              <h3 className="text-lg font-semibold tracking-[0.06em] text-[#1F2937]">
                {footerLogoText}
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-[#6B7280]">
              Quality fabric, careful stitching, and a comfortable fit for every day. Delivery all over Pakistan.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <div className="inline-flex rounded-lg border border-[#E8E8E8] bg-white p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`rounded-md px-2.5 py-1 cursor-pointer transition-colors ${
                    lang === 'en' ? 'bg-[#1F2937] text-white font-medium' : 'text-[#6B7280] hover:text-[#1F2937]'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setLang('ur')}
                  className={`rounded-md px-2.5 py-1 cursor-pointer transition-colors ${
                    lang === 'ur' ? 'bg-[#1F2937] text-white font-medium' : 'text-[#6B7280] hover:text-[#1F2937]'
                  }`}
                >
                  اردو
                </button>
              </div>
              <div className="inline-flex rounded-lg border border-[#E8E8E8] bg-white p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setCurrency('PKR')}
                  className={`rounded-md px-2.5 py-1 cursor-pointer transition-colors ${
                    currency === 'PKR' ? 'bg-[#1F2937] text-white font-medium' : 'text-[#6B7280] hover:text-[#1F2937]'
                  }`}
                >
                  PKR
                </button>
                <button
                  type="button"
                  onClick={() => setCurrency('USD')}
                  className={`rounded-md px-2.5 py-1 cursor-pointer transition-colors ${
                    currency === 'USD' ? 'bg-[#1F2937] text-white font-medium' : 'text-[#6B7280] hover:text-[#1F2937]'
                  }`}
                >
                  USD
                </button>
              </div>
            </div>
          </div>

          <form onSubmit={handleSubscribe} className="w-full max-w-md space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6B7280]">Atelier Dispatch</p>
            <div className="flex gap-2">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email for private releases"
                className="flex-1 rounded-lg border border-[#E8E8E8] bg-white px-3.5 py-2.5 text-sm text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none"
              />
              <Button type="submit" size="md" disabled={submitting}>
                {submitting ? 'Joining...' : 'Subscribe'}
              </Button>
            </div>
          </form>
        </div>

        {/* Clean 4-Column Navigation Grid: Shop | Help | Policies | Contact */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-8">
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#1F2937]">Shop</h4>
            <ul className="space-y-2 text-sm">
              {menus.footerShop
                .filter((item) => item.is_visible !== 0)
                .map((item) => (
                  <li key={item.id}>{renderFooterLink(item)}</li>
                ))}
            </ul>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#1F2937]">Help</h4>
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
                  className="text-[#1F2937] font-medium hover:underline underline-offset-4 cursor-pointer"
                >
                  {t('adminPortal')}
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#1F2937]">Policies</h4>
            <ul className="space-y-2 text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => navigate('/returns')}
                  className="text-[#6B7280] hover:text-[#1F2937] hover:underline underline-offset-4 cursor-pointer transition-colors"
                >
                  7-Day Return & Exchange
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => navigate('/shipping')}
                  className="text-[#6B7280] hover:text-[#1F2937] hover:underline underline-offset-4 cursor-pointer transition-colors"
                >
                  Shipping Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => navigate('/pages/privacy-policy')}
                  className="text-[#6B7280] hover:text-[#1F2937] hover:underline underline-offset-4 cursor-pointer transition-colors"
                >
                  Privacy Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => navigate('/pages/terms')}
                  className="text-[#6B7280] hover:text-[#1F2937] hover:underline underline-offset-4 cursor-pointer transition-colors"
                >
                  Terms of Service
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#1F2937]">Contact</h4>
            <div className="space-y-2 text-xs text-[#6B7280] leading-relaxed">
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
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E8E8E8] bg-white text-[#6B7280] hover:border-[#1F2937] hover:text-[#1F2937] transition-colors"
              >
                <MessageCircle className="h-4 w-4" strokeWidth={1.75} />
              </a>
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

        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-[#E8E8E8] pt-6 text-xs text-[#6B7280]">
          <p>© {new Date().getFullYear()} {settings?.store_name || 'Outfits By KD'}. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-4">
            <span>JazzCash</span>
            <span>·</span>
            <span>Easypaisa</span>
            <span>·</span>
            <span>Bank Transfer</span>
            <span>·</span>
            <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="hover:text-[#1F2937]">
              Sitemap
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
