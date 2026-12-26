import React, { useState } from 'react';
import { ChevronDown, Heart, MessageCircle, Plus, Star, X } from 'lucide-react';
import type { Product } from '../../types/store';
import { useStore } from '../../context/StoreContext';
import { formatMoney } from '../../utils/format';
import { buildImageSrcSet, optimizeImageUrl } from '../../utils/imageOptimize';

const SHOE_CLEAN_SHADOW =
  'drop-shadow(6px 12px 16px rgba(0, 0, 0, 0.14)) drop-shadow(2px 4px 8px rgba(0, 0, 0, 0.08))';

export function resolveCleanProductImageUrl(src?: string | null): string {
  const raw = String(src || '').trim();
  if (!raw) return '';
  // Automatically swap legacy black-background shoe photos to clean transparent studio cutouts
  const blackShoeMatch = raw.match(/\/src\/assets\/images\/(shoe_[a-z_]+)_\d+\.(?:webp|jpg|jpeg|png)/i);
  if (blackShoeMatch) {
    return `/src/assets/images/${blackShoeMatch[1]}_cutout.webp?v=2`;
  }
  return raw;
}

export function isFootwearImageUrl(src?: string | null): boolean {
  return /\/shoe_[a-z_]+/i.test(String(src || ''));
}

export function isKnownTransparentCutoutUrl(src?: string | null): boolean {
  const s = String(src || '');
  return /\/(?:shoe_[a-z_]+_cutout|cutout_[a-z_]+)/i.test(s) || /_cutout\.(?:webp|png)(?:\?|$)/i.test(s);
}

export function isFootwearKeyword(text?: string | null): boolean {
  return /(?:footwear|shoe|shoes|sneaker|trainer|runner|loafer|boot|sandal|chappal|peshawari|khussa|heel|flat|mule|slipper|moccasin)/i.test(
    String(text || '')
  );
}

export function isBagKeyword(text?: string | null): boolean {
  return /(?:^|\b)(?:bag|bags|handbag|handbags|tote|totes|purse|purses|clutch|clutches|crossbody|satchel|backpack|wallet|pouch)(?:\b|$)/i.test(
    String(text || '')
  );
}

export function isWhiteStudioGarmentImageUrl(src?: string | null): boolean {
  return /\/(?:garment_|showcase_)[a-z0-9_]+/i.test(String(src || ''));
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...rest
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-[background-color,border-color,color,opacity,transform] duration-200 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F2937] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer';
  const sizes = {
    sm: 'px-3.5 py-2 text-xs min-h-[36px]',
    md: 'px-5 py-2.5 text-xs sm:text-sm min-h-[42px]',
    lg: 'px-7 py-3.5 text-xs sm:text-sm min-h-[48px] tracking-[0.06em]',
  };
  const variants = {
    primary: 'border border-[#1F2937] bg-[#1F2937] text-white hover:bg-[#374151] hover:border-[#374151]',
    secondary: 'border border-[#E8E8E8] bg-[#F7F7F8] text-[#1F2937] hover:bg-[#EFEFEF] hover:border-[#D1D5DB]',
    outline: 'border border-[#E8E8E8] bg-white text-[#1F2937] hover:bg-[#F7F7F8] hover:border-[#D1D5DB]',
    ghost: 'border border-transparent bg-transparent text-[#6B7280] hover:bg-[#F7F7F8] hover:text-[#1F2937]',
    danger: 'border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] hover:bg-[#FEE2E2]',
  };
  return (
    <button className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...rest}>
      {children}
    </button>
  );
}

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  labelClassName?: string;
}

export function Input({ label, error, className = '', labelClassName = '', id, ...rest }: InputProps) {
  const inputId = id || (label ? `inp-${label.toLowerCase().replace(/\s+/g, '-')}` : undefined);
  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label htmlFor={inputId} className={`block text-xs font-medium text-[#374151] ${labelClassName}`.trim()}>
          {label}
        </label>
      )}
      <input
        id={inputId}
        className={`w-full rounded-lg border border-[#E8E8E8] bg-white px-3.5 py-2.5 text-sm text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none min-h-[42px] transition-colors ${
          error ? 'border-[#DC2626]' : ''
        } ${className}`}
        {...rest}
      />
      {error && <p className="text-xs text-[#DC2626]">{error}</p>}
    </div>
  );
}

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'accent' | 'warning' | 'danger' | 'success';
}) {
  const tones = {
    neutral: 'text-[#4B5563] border-[#E5E7EB] bg-[#F3F4F6]',
    accent: 'text-[#1F2937] border-[#D1D5DB] bg-[#F7F7F8]',
    warning: 'text-[#4B5563] border-[#D1D5DB] bg-[#F3F4F6]',
    danger: 'text-[#DC2626] border-[#FECACA] bg-[#FEF2F2]',
    success: 'text-[#15803D] border-[#BBF7D0] bg-[#ECFDF5]',
  };
  return (
    <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider border ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function RatingStars({ rating, count }: { rating: number; count?: number }) {
  return (
    <div className="inline-flex items-center gap-1.5 text-xs text-[#6B7280]">
      <div className="flex items-center gap-0.5 text-[#1F2937]" aria-label={`Rated ${rating} out of 5`}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Star
            key={n}
            className={`h-3.5 w-3.5 ${n <= Math.round(rating) ? 'fill-[#1F2937] text-[#1F2937]' : 'text-[#D1D5DB]'}`}
            strokeWidth={1.5}
          />
        ))}
      </div>
      <span className="tabular-nums font-medium text-[#1F2937]">{rating > 0 ? rating.toFixed(1) : 'New'}</span>
      {count !== undefined && count > 0 && <span className="text-[#6B7280] tabular-nums">({count})</span>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  maxWidth = 'max-w-2xl',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  maxWidth?: string;
  surface?: 'dark' | 'light';
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/35 md:backdrop-blur-[2px]" role="dialog" aria-modal="true">
      <div className="fixed inset-0" onClick={onClose} />
      <div className={`relative z-10 w-full ${maxWidth} max-h-[90vh] overflow-y-auto rounded-2xl border border-[#E8E8E8] bg-white text-[#1F2937] shadow-xl`}>
        <div className="flex items-center justify-between border-b border-[#E8E8E8] bg-white px-6 py-4 sticky top-0 z-10">
          <h3 className="text-lg font-semibold text-[#1F2937]">{title || ''}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-2 text-[#6B7280] hover:bg-[#F7F7F8] hover:text-[#1F2937] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

export function Drawer({
  open,
  onClose,
  title,
  side = 'right',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  side?: 'left' | 'right';
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex bg-black/35 md:backdrop-blur-[1px]" role="dialog" aria-modal="true">
      {side === 'right' && <div className="flex-1" onClick={onClose} />}
      <div
        className={`relative w-full max-w-md bg-white text-[#1F2937] h-full flex flex-col border-[#E8E8E8] shadow-xl ${
          side === 'right' ? 'border-l' : 'border-r'
        }`}
      >
        <div className="flex items-center justify-between border-b border-[#E8E8E8] bg-white px-6 py-4">
          <h3 className="text-lg font-semibold text-[#1F2937]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="rounded-lg p-2 text-[#6B7280] hover:bg-[#F7F7F8] hover:text-[#1F2937] transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </div>
      {side === 'left' && <div className="flex-1" onClick={onClose} />}
    </div>
  );
}

export function Accordion({ items }: { items: Array<{ title: string; content: React.ReactNode }> }) {
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  return (
    <div className="divide-y divide-[#E8E8E8] border-y border-[#E8E8E8]">
      {items.map((item, idx) => {
        const isOpen = openIdx === idx;
        return (
          <div key={item.title}>
            <button
              type="button"
              onClick={() => setOpenIdx(isOpen ? null : idx)}
              className="flex w-full items-center justify-between py-4 text-left text-sm font-medium text-[#1F2937] hover:text-[#4B5563] cursor-pointer transition-colors"
            >
              <span>{item.title}</span>
              <ChevronDown className={`h-4 w-4 text-[#6B7280] transition-transform duration-150 ${isOpen ? 'rotate-180 text-[#1F2937]' : ''}`} strokeWidth={1.75} />
            </button>
            {isOpen && <div className="pb-4 text-sm leading-relaxed text-[#6B7280]">{item.content}</div>}
          </div>
        );
      })}
    </div>
  );
}

export function Tabs({
  tabs,
  active,
  onChange,
}: {
  tabs: Array<{ id: string; label: string }>;
  active: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="inline-flex items-center gap-1 rounded-lg p-1 bg-[#F7F7F8] border border-[#E8E8E8]">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onChange(tab.id)}
          className={`rounded-md px-4 py-1.5 text-xs font-medium transition-[background-color,color,opacity] whitespace-nowrap shrink-0 cursor-pointer ${
            active === tab.id ? 'bg-[#1F2937] text-white shadow-xs' : 'text-[#6B7280] hover:text-[#1F2937]'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-[#F3F4F6] ${className}`} aria-hidden="true" />;
}

export function ProductCardSkeleton() {
  return (
    <div className="flex flex-col rounded-xl border border-[#E8E8E8] bg-white p-2.5" aria-hidden="true">
      <Skeleton className="aspect-[3/4] w-full rounded-lg" />
      <div className="mt-3 space-y-2 px-1 pb-1">
        <Skeleton className="h-3.5 w-3/4" />
        <Skeleton className="h-4 w-1/3" />
      </div>
    </div>
  );
}

/**
 * Renders studio product imagery or bespoke tailored technical garment SVGs
 * with a clean light canvas fallback.
 */
export function ProductImage({
  src,
  alt,
  className = '',
  imgClassName = '',
  fit = 'cover',
  objectPosition = '50% 0%',
  eager = false,
  width,
  height,
  sizes = '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw',
  isFootwear = false,
  autoContainWide = false,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  imgClassName?: string;
  fit?: 'cover' | 'contain';
  objectPosition?: string;
  eager?: boolean;
  width?: number;
  height?: number;
  sizes?: string;
  isFootwear?: boolean;
  autoContainWide?: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [wideSrcMap, setWideSrcMap] = useState<Record<string, boolean>>({});
  const failed = Boolean(src && failedSrc === src);

  const cleanedSrc = resolveCleanProductImageUrl(src);
  const resolvedSrc = optimizeImageUrl(cleanedSrc, width || 800);
  const resolvedSrcSet = buildImageSrcSet(cleanedSrc);
  const fallbackWidth = width ?? 600;
  const fallbackHeight = height ?? 800;
  const isShoeAsset = isFootwearImageUrl(cleanedSrc);
  const isCutoutAsset = isKnownTransparentCutoutUrl(cleanedSrc);
  const isShoe = isShoeAsset || isFootwear;
  const shouldAutoContain = Boolean(autoContainWide && wideSrcMap[cleanedSrc]);
  const effectiveFit = isShoe || shouldAutoContain ? 'contain' : fit;
  const blendWhiteBg = isWhiteStudioGarmentImageUrl(cleanedSrc) || isShoe || effectiveFit === 'contain';

  if (resolvedSrc && resolvedSrc.startsWith('svg:')) {
    const kind = resolvedSrc.replace('svg:', '').toLowerCase();
    const fallbackPhoto = kind.includes('waistcoat')
      ? '/src/assets/images/garment_espresso_waistcoat_1796932377177.webp'
      : kind.includes('tote') || kind.includes('chappal') || kind.includes('shawl')
      ? '/src/assets/images/artisanal_leather_shawl_craft_1796932377362.webp'
      : kind.includes('silk') || kind.includes('champagne')
      ? '/src/assets/images/garment_champagne_silk_1796932375685.webp'
      : '/src/assets/images/garment_charcoal_tunic_1796932376341.webp';
    return (
      <div className={`relative overflow-hidden bg-[#F7F7F8] ${className}`}>
        <img
          src={fallbackPhoto}
          srcSet={buildImageSrcSet(fallbackPhoto)}
          sizes={sizes}
          alt={alt}
          width={fallbackWidth}
          height={fallbackHeight}
          loading={eager ? 'eager' : 'lazy'}
          decoding={eager ? 'sync' : 'async'}
          fetchPriority={eager ? 'high' : 'auto'}
          referrerPolicy="no-referrer"
          className={`h-full w-full ${fit === 'contain' ? 'object-contain p-2' : 'object-cover'} ${imgClassName}`}
        />
      </div>
    );
  }

  if (!resolvedSrc || failed) {
    return (
      <div className={`flex flex-col items-center justify-center bg-[#F7F7F8] p-4 text-center ${className}`}>
        <span className="text-xs font-medium text-[#6B7280]">{alt}</span>
      </div>
    );
  }

  return (
    <div className={`relative isolate overflow-hidden ${effectiveFit === 'contain' ? 'flex items-center justify-center ' : ''}bg-transparent ${className}`}>
      <img
        src={resolvedSrc}
        srcSet={resolvedSrcSet}
        sizes={resolvedSrcSet ? sizes : undefined}
        alt={alt}
        width={fallbackWidth}
        height={fallbackHeight}
        loading={eager ? 'eager' : 'lazy'}
        decoding={eager ? 'sync' : 'async'}
        fetchPriority={eager ? 'high' : 'auto'}
        referrerPolicy="no-referrer"
        onLoad={(e) => {
          if (!autoContainWide || !cleanedSrc) return;
          const img = e.currentTarget;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            const isWide = img.naturalWidth / img.naturalHeight >= 0.92;
            setWideSrcMap((prev) =>
              prev[cleanedSrc] === isWide ? prev : { ...prev, [cleanedSrc]: isWide }
            );
          }
        }}
        onError={() => setFailedSrc(src || null)}
        style={
          effectiveFit === 'cover'
            ? { objectPosition }
            : isCutoutAsset
            ? { filter: SHOE_CLEAN_SHADOW }
            : undefined
        }
        className={`h-full w-full ${effectiveFit === 'contain' ? (isShoe ? 'object-contain object-center p-[10%]' : 'object-contain object-center p-3 sm:p-4') : 'object-cover'} ${blendWhiteBg ? 'mix-blend-multiply' : ''} ${shouldAutoContain ? imgClassName.replace('collection-desktop-tablet-img', '').trim() : imgClassName}`}
      />
    </div>
  );
}

export const ProductCard = React.memo(function ProductCard({ product }: { product: Product }) {
  const { currency, wishlistIds, toggleWishlist, setQuickViewProduct, settings } = useStore();
  const [hovered, setHovered] = useState(false);

  const variants = Array.isArray(product.variants) ? product.variants : [];
  const images = Array.isArray(product.images) ? product.images : [];
  const primaryVariant = variants.find((v) => v.stock_quantity > 0) || variants[0];
  const inStock = variants.some((v) => v.stock_quantity > 0 || v.allow_backorder);
  const price = primaryVariant?.price ?? 0;
  const compareAt = primaryVariant?.compare_at_price ?? null;
  const discountPct = compareAt && compareAt > price ? Math.round(((compareAt - price) / compareAt) * 100) : 0;
  const isSaved = wishlistIds.includes(product.id);

  const primaryObj = images[0];
  const secondaryObj = images[1];
  const activeImgObj = hovered && secondaryObj ? secondaryObj : primaryObj;
  const activeUrl = resolveCleanProductImageUrl(activeImgObj?.url);
  const isFootwear =
    isFootwearKeyword(product.product_type) ||
    isFootwearKeyword(product.title) ||
    isFootwearImageUrl(activeUrl);
  const isBag =
    isBagKeyword(product.product_type) ||
    isBagKeyword(product.title);
  const cardFit = product.image_fit === 'contain' || isFootwear || isBag ? 'contain' : 'cover';
  const objectPosition = `${activeImgObj?.focal_x ?? 50}% ${activeImgObj?.focal_y ?? 0}%`;

  const statusTag = !inStock ? 'SOLD OUT' : discountPct > 0 ? 'SALE' : product.is_new ? 'NEW' : null;
  const whatsappNumber = (settings?.whatsapp_number || '923709317114').replace(/[^0-9]/g, '') || '923709317114';
  const whatsappUrl = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
    `Assalam-o-Alaikum, I want to order ${product.title} - ${formatMoney(price, 'PKR')}.`
  )}`;

  return (
    <article
      className="group flex flex-col rounded-xl border border-[#E8E8E8] bg-white p-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors duration-200 hover:border-[#D1D5DB] hover:shadow-[0_6px_18px_rgba(0,0,0,0.05)]"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-lg bg-transparent">
        <button
          type="button"
          onClick={() => setQuickViewProduct(product)}
          className="block h-full w-full text-left cursor-pointer"
          aria-label={`View ${product.title}`}
        >
          <ProductImage
            src={activeUrl}
            alt={activeImgObj?.alt_text || product.title}
            fit={cardFit}
            isFootwear={isFootwear}
            autoContainWide
            objectPosition={objectPosition}
            width={600}
            height={800}
            className="h-full w-full"
            imgClassName="transition-transform duration-500 ease-out group-hover:scale-[1.03]"
          />
        </button>

        {/* Slide-up Order Now (opens showcase-style detail drawer) & WhatsApp strip on desktop hover */}
        <div className="hidden md:grid grid-cols-2 absolute inset-x-0 bottom-0 z-10 translate-y-full group-hover:translate-y-0 transition-transform duration-200 ease-out border-t border-[#E8E8E8] bg-white/95 md:backdrop-blur-xs">
          <button
            type="button"
            onClick={() => setQuickViewProduct(product)}
            className="flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-medium text-[#1F2937] hover:bg-[#1F2937] hover:text-white border-r border-[#E8E8E8] transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>{inStock ? 'Order Now' : 'View Details'}</span>
          </button>
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-medium text-[#15803D] hover:bg-[#ECFDF5] transition-colors"
          >
            <MessageCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>WhatsApp</span>
          </a>
        </div>
      </div>

      <div className="mt-2.5 px-1 pb-0.5 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setQuickViewProduct(product)}
            className="flex-1 min-w-0 text-left text-xs font-medium text-[#1F2937] hover:text-[#4B5563] transition-colors line-clamp-1 cursor-pointer"
          >
            {product.title}
          </button>
          <button
            type="button"
            onClick={() => toggleWishlist(product.id)}
            aria-label={isSaved ? 'Remove from wishlist' : 'Save to wishlist'}
            className="keep-round shrink-0 flex h-7 w-7 items-center justify-center rounded-full border border-[#E8E8E8] bg-[#F9FAFB] text-[#6B7280] hover:border-[#1F2937] hover:text-[#1F2937] transition-colors cursor-pointer"
          >
            <Heart className={`h-3.5 w-3.5 ${isSaved ? 'fill-[#1F2937] text-[#1F2937]' : ''}`} strokeWidth={1.75} />
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 tabular-nums">
          <div className="flex items-baseline gap-1.5 min-w-0">
            <span className="text-sm font-semibold text-[#1F2937]">{formatMoney(price, currency)}</span>
            {Boolean(compareAt && compareAt > price) && (
              <span className="text-[11px] text-[#6B7280] line-through">{formatMoney(compareAt!, currency)}</span>
            )}
          </div>
          {statusTag && (
            <span
              className={`shrink-0 text-[10px] font-semibold uppercase tracking-[0.06em] ${
                statusTag === 'SALE'
                  ? 'text-[#15803D]'
                  : statusTag === 'SOLD OUT'
                  ? 'text-[#DC2626]'
                  : 'text-[#6B7280]'
              }`}
            >
              {statusTag === 'SALE' && discountPct > 0 ? `${discountPct}% OFF` : statusTag}
            </span>
          )}
        </div>
      </div>
    </article>
  );
});
