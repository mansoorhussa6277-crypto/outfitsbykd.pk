import React, { useEffect, useMemo, useState } from 'react';
import { Bell, Check, ChevronLeft, ChevronRight, Heart, MessageCircle, Ruler, Share2, ShoppingBag, Sparkles, Truck } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { apiFetch } from '../utils/api';
import { formatMoney } from '../utils/format';
import { getReturnDays, getReturnPolicyStatement } from '../utils/returnPolicy';
import {
  Accordion,
  Button,
  Modal,
  ProductCard,
  ProductImage,
  RatingStars,
  Skeleton,
  isBagKeyword,
  isFootwearImageUrl,
  isFootwearKeyword,
  isKnownTransparentCutoutUrl,
  isWhiteStudioGarmentImageUrl,
  resolveCleanProductImageUrl,
} from '../components/ui/DesignSystem';
import { ZoomableFrontImage } from '../components/showcase/ZoomableFrontImage';
import { ShopifyCheckoutModal, type ExpressCheckoutItem } from '../components/showcase/ShopifyCheckoutModal';
import {
  BagDropAnimationOverlay,
  getBagDropTier,
  prefersReducedMotionNow,
  type BagDropSnapshot,
} from '../components/showcase/BagDropAnimationOverlay';
import type { Product, Review } from '../types/store';

const COLOR_MAP: Record<string, string> = {
  Ivory: '#F5F2E9',
  Sandstone: '#D6C6B0',
  'Forest Olive': '#2D4232',
  Slate: '#475569',
  'Charcoal Gold': '#2E2D2B',
  'Deep Umber': '#5C4033',
  Espresso: '#3B2314',
  Chestnut: '#7C4327',
  'Warm Sand': '#DFD3C3',
  'Forest Pine': '#14452F',
  'Chalk White': '#FAFAFA',
  'Deep Navy': '#1E293B',
  Charcoal: '#27272A',
  Camel: '#C19A6B',
  'Natural Ecru': '#EFECE4',
  'Forest Trim': '#1E4D3B',
};

export function ProductPage({ slug }: { slug: string }) {
  const {
    navigate,
    goBack,
    addToCart,
    setAppliedDiscountCode,
    wishlistIds,
    toggleWishlist,
    recordProductView,
    recentlyViewedIds,
    shippingZones,
    settings,
    currency,
    customer,
    showToast,
    guestSessionId,
  } = useStore();

  const [loading, setLoading] = useState(true);
  const [product, setProduct] = useState<Product | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [related, setRelated] = useState<Product[]>([]);
  const [recentProducts, setRecentProducts] = useState<Product[]>([]);

  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [selectedOpt1, setSelectedOpt1] = useState('');
  const [selectedOpt2, setSelectedOpt2] = useState('');
  const [opt1Prompt, setOpt1Prompt] = useState(false);
  const [opt2Prompt, setOpt2Prompt] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [checkoutItem, setCheckoutItem] = useState<ExpressCheckoutItem | null>(null);
  const [bagSnapshot, setBagSnapshot] = useState<BagDropSnapshot | null>(null);
  const viewerRef = React.useRef<HTMLDivElement | null>(null);

  const [sizeChartOpen, setSizeChartOpen] = useState(false);
  const [sizeUnit, setSizeUnit] = useState<'in' | 'cm'>('in');
  const [estimateCity, setEstimateCity] = useState('Lahore');
  const [bisContact, setBisContact] = useState('');
  const [bisSent, setBisSent] = useState(false);

  // Review Form
  const [reviewFormOpen, setReviewFormOpen] = useState(false);
  const [revName, setRevName] = useState(customer?.name || '');
  const [revRating, setRevRating] = useState(5);
  const [revTitle, setRevTitle] = useState('');
  const [revBody, setRevBody] = useState('');
  const [revPhotos, setRevPhotos] = useState<string[]>([]);
  const [reviewSort, setReviewSort] = useState<'recent' | 'highest'>('recent');

  const revNamePrefilledRef = React.useRef(false);
  useEffect(() => {
    if (customer?.name && !revNamePrefilledRef.current && !revName) {
      revNamePrefilledRef.current = true;
      setRevName(customer.name);
    }
  }, [customer?.name, revName]);

  const breakdown = useMemo(
    () =>
      [5, 4, 3, 2, 1].map((star) => ({
        star,
        count: reviews.filter((r) => Number(r.rating) === star).length,
      })),
    [reviews]
  );

  useEffect(() => {
    setLoading(true);
    setActiveImageIdx(0);
    setQuantity(1);
    setBisSent(false);

    apiFetch<any>(`/api/products/${encodeURIComponent(slug)}`)
      .then((res) => {
        if (res.redirectTo) {
          navigate(res.redirectTo);
          return;
        }
        const p: Product = res.product;
        setProduct(p);
        setReviews(res.reviews || []);
        setRelated(res.related || []);
        const variants = Array.isArray(p.variants) ? p.variants : [];
        const firstAvail = variants.find((v) => v.stock_quantity > 0) || variants[0];
        setSelectedOpt1('');
        setSelectedOpt2('');
        setOpt1Prompt(false);
        setOpt2Prompt(false);
        recordProductView(p);

        // Inject JSON-LD Product & BreadcrumbList schema + SEO Title
        document.title = p.seo_title || `${p.title} | Outfits By KD`;
        const existingLd = document.getElementById('product-jsonld');
        if (existingLd) existingLd.remove();
        const ld = document.createElement('script');
        ld.id = 'product-jsonld';
        ld.type = 'application/ld+json';
        ld.textContent = JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'Product',
          name: p.title,
          description: p.description,
          brand: { '@type': 'Brand', name: p.vendor },
          offers: {
            '@type': 'Offer',
            priceCurrency: 'PKR',
            price: firstAvail?.price || 0,
            availability: variants.some((v) => v.stock_quantity > 0)
              ? 'https://schema.org/InStock'
              : 'https://schema.org/OutOfStock',
          },
          aggregateRating:
            (p.review_count || 0) > 0
              ? { '@type': 'AggregateRating', ratingValue: p.avg_rating, reviewCount: p.review_count }
              : undefined,
        });
        document.head.appendChild(ld);
      })
      .catch(() => setProduct(null))
      .finally(() => setLoading(false));

    return () => {
      document.getElementById('product-jsonld')?.remove();
    };
  }, [slug, navigate, recordProductView]);

  useEffect(() => {
    if (recentlyViewedIds.length === 0) return;
    apiFetch<{ products: Product[] }>('/api/collections/all?limit=12')
      .then((res) => {
        const map = new Map((res.products || []).map((p) => [p.id, p]));
        const list = recentlyViewedIds
          .map((id) => map.get(id))
          .filter((p): p is Product => Boolean(p && p.slug !== slug))
          .slice(0, 4);
        setRecentProducts(list);
      })
      .catch(() => {});
  }, [recentlyViewedIds, slug]);

  const activeVariant = useMemo(() => {
    if (!product) return null;
    return (
      product.variants.find(
        (v) =>
          (!product.options[0] || v.option1 === selectedOpt1) &&
          (!product.options[1] || v.option2 === selectedOpt2)
      ) || product.variants[0]
    );
  }, [product, selectedOpt1, selectedOpt2]);

  const isOptionCombinationAvailable = (optIdx: 0 | 1, val: string) => {
    if (!product) return true;
    return product.variants.some((v) => {
      const matchTarget = optIdx === 0 ? v.option1 === val : v.option2 === val;
      const matchOther =
        optIdx === 0
          ? !product.options[1] || !selectedOpt2 || v.option2 === selectedOpt2
          : !product.options[0] || !selectedOpt1 || v.option1 === selectedOpt1;
      return matchTarget && matchOther && (v.stock_quantity > 0 || v.allow_backorder);
    });
  };

  const openWhatsappTab = (url: string) => {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const validateProductOptions = () => {
    if (!product) return false;
    const need1 = Boolean(product.options[0]?.values?.length && !selectedOpt1);
    const need2 = Boolean(product.options[1]?.values?.length && !selectedOpt2);
    setOpt1Prompt(need1);
    setOpt2Prompt(need2);
    if (need1 || need2) {
      const missing: string[] = [];
      if (need1) missing.push(String(product.options[0].name || 'option').toLowerCase());
      if (need2) missing.push(String(product.options[1].name || 'option').toLowerCase());
      showToast(`Please select ${missing.join(' and ')} first`, 'error');
      return false;
    }
    return true;
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <Skeleton className="h-4 w-48" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-7 space-y-4">
            <Skeleton className="aspect-[3/4] w-full max-h-[82vh] rounded-2xl border border-[#E8E8E8]" />
            <div className="flex gap-3">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="aspect-[3/4] w-20 rounded-lg border border-[#E8E8E8]" />
              ))}
            </div>
          </div>
          <div className="lg:col-span-5 space-y-5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-10 w-3/4" />
            <Skeleton className="h-7 w-1/3" />
            <div className="flex gap-2 pt-2">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-10 w-12 rounded-lg border border-[#E8E8E8]" />
              ))}
            </div>
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-24 w-full rounded-xl border border-[#E8E8E8]" />
          </div>
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="mx-auto max-w-xl px-4 py-24 text-center space-y-4">
        <h1 className="text-3xl font-semibold text-[#1F2937]">Piece Not Found</h1>
        <p className="text-sm text-[#6B7280]">This garment may have been archived or moved.</p>
        <Button onClick={() => goBack('/shop')}>Return to Catalog</Button>
      </div>
    );
  }

  const inStock = activeVariant ? activeVariant.stock_quantity > 0 || activeVariant.allow_backorder : false;
  const stockCount = activeVariant?.stock_quantity ?? 0;
  const price = activeVariant?.price ?? 0;
  const compareAt = activeVariant?.compare_at_price ?? null;
  const savePct = compareAt && compareAt > price ? Math.round(((compareAt - price) / compareAt) * 100) : 0;
  const isSaved = wishlistIds.includes(product.id);
  const cityZone = shippingZones.find((z) => z.city === estimateCity) || shippingZones[0];

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRevPhotos((prev) => [...prev.slice(0, 2), reader.result as string]);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ message: string; review?: Review }>('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({
          product_id: product.id,
          author_name: (revName || customer?.name || 'Customer').trim(),
          rating: revRating,
          title: revTitle.trim(),
          body: revBody.trim(),
          photos: revPhotos,
        }),
      });
      if (res.review) {
        const nextReviews = [res.review, ...reviews];
        const avg =
          nextReviews.length > 0
            ? Math.round((nextReviews.reduce((s, r) => s + Number(r.rating || 0), 0) / nextReviews.length) * 10) / 10
            : 0;
        setReviews(nextReviews);
        setProduct((p) => (p ? { ...p, avg_rating: avg, review_count: nextReviews.length } : p));
      }
      window.dispatchEvent(new Event('obkd:catalog-updated'));
      showToast(res.message || 'Review published successfully', 'success');
      setReviewFormOpen(false);
      setRevTitle('');
      setRevBody('');
      setRevPhotos([]);
    } catch (err: any) {
      showToast(err?.message || 'Unable to submit review', 'error');
    }
  };

  const handleBisSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeVariant || !bisContact) return;
    try {
      const res = await apiFetch<{ message: string }>('/api/back-in-stock', {
        method: 'POST',
        body: JSON.stringify({ variant_id: activeVariant.id, product_id: product.id, contact: bisContact }),
      });
      setBisSent(true);
      showToast(res.message, 'success');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const sortedReviews = [...reviews].sort((a, b) =>
    reviewSort === 'highest' ? b.rating - a.rating : b.created_at.localeCompare(a.created_at)
  );

  const shareUrl = `${window.location.origin}/product/${encodeURIComponent(product.slug || slug)}`;
  const returnDays = getReturnDays(settings);
  const variantLabel = [selectedOpt1, selectedOpt2].filter(Boolean).join(' / ');
  const whatsappText = encodeURIComponent(
    `Assalam-o-Alaikum, I want to order ${product.title}${variantLabel ? ` (${variantLabel})` : ''} - ${formatMoney(price, 'PKR')}. Link: ${shareUrl} (${getReturnPolicyStatement(returnDays)})`
  );

  const handleShareProduct = async () => {
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({
          title: `${product.title} | Outfits By KD`,
          text: `${product.title} — ${formatMoney(price, 'PKR')}`,
          url: shareUrl,
        });
        return;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
    }
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(shareUrl);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = shareUrl;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        ta.remove();
      } catch {
        copied = false;
      }
    }
    showToast(copied ? 'Product link copied' : 'Unable to copy product link', copied ? 'success' : 'error');
  };

  return (
    <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-8 py-8 pb-28 space-y-14 lg:space-y-[80px]">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-2 text-xs text-[#6B7280]" aria-label="Breadcrumb">
        <button type="button" onClick={() => goBack('/')} className="hover:text-[#1F2937] cursor-pointer">
          Home
        </button>
        <span>/</span>
        <button type="button" onClick={() => goBack('/shop')} className="hover:text-[#1F2937] cursor-pointer">
          {product.product_type}
        </button>
        <span>/</span>
        <span className="text-[#1F2937] font-medium truncate">{product.title}</span>
      </nav>

      {/* Main Split: Sticky Gallery Left + Contiguous Purchase Module Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        {/* Left: Zoomable Studio Viewer (PC hover-follow zoom, Mobile tap zoom + drag pan) */}
        <div className="lg:col-span-7 lg:sticky lg:top-24 space-y-4">
          <div
            ref={viewerRef}
            style={
              bagSnapshot
                ? { opacity: 0, visibility: 'hidden', pointerEvents: 'none', transition: 'none' }
                : undefined
            }
            className="relative"
          >
            {(() => {
              const activeImgSrc = resolveCleanProductImageUrl(product.images[activeImageIdx]?.url);
              const isShoeProd =
                isFootwearKeyword(product.product_type) ||
                isFootwearKeyword(product.title) ||
                isFootwearImageUrl(activeImgSrc);
              const isBagProd =
                isBagKeyword(product.product_type) || isBagKeyword(product.title);
              const isCutout = isKnownTransparentCutoutUrl(activeImgSrc);
              return (
                <ZoomableFrontImage
                  src={activeImgSrc}
                  alt={product.images[activeImageIdx]?.alt_text || product.title}
                  shadowFilter={
                    isCutout
                      ? 'drop-shadow(10px 16px 22px rgba(0, 0, 0, 0.16)) drop-shadow(3px 6px 10px rgba(0, 0, 0, 0.10))'
                      : 'none'
                  }
                  surfaceClassName="border-0 bg-transparent"
                  paddingClassName={isShoeProd || isBagProd ? 'p-8 sm:p-12' : 'px-4 py-4'}
                  imgClassName={
                    isShoeProd ||
                    isBagProd ||
                    product.image_fit === 'contain' ||
                    isWhiteStudioGarmentImageUrl(activeImgSrc) ||
                    isCutout
                      ? 'mix-blend-multiply'
                      : ''
                  }
                  containerClassName={
                    isShoeProd
                      ? 'aspect-[4/3] max-h-[420px] w-full max-w-[540px]'
                      : 'aspect-[3/4] max-h-[78vh] w-full max-w-[540px]'
                  }
                />
              );
            })()}

            {product.images.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous product image"
                  onClick={() =>
                    setActiveImageIdx((prev) => (prev - 1 + product.images.length) % product.images.length)
                  }
                  className="keep-round absolute left-3 top-1/2 -translate-y-1/2 z-10 flex h-9 w-9 items-center justify-center bg-white/95 border border-[#E8E8E8] text-[#1F2937] hover:border-[#1F2937] shadow-xs cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next product image"
                  onClick={() =>
                    setActiveImageIdx((prev) => (prev + 1) % product.images.length)
                  }
                  className="keep-round absolute right-3 top-1/2 -translate-y-1/2 z-10 flex h-9 w-9 items-center justify-center bg-white/95 border border-[#E8E8E8] text-[#1F2937] hover:border-[#1F2937] shadow-xs cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <span className="absolute bottom-3 left-3 z-10 rounded-lg bg-white/95 px-2.5 py-1 text-[11px] font-mono text-[#1F2937] border border-[#E8E8E8] tabular-nums shadow-xs">
                  {activeImageIdx + 1} / {product.images.length}
                </span>
              </>
            )}
          </div>

          {product.images.length > 1 && (
            <div className="flex gap-3 overflow-x-auto pb-1">
              {product.images.map((img, idx) => (
                <button
                  key={img.id || idx}
                  type="button"
                  onClick={() => setActiveImageIdx(idx)}
                  className={`aspect-[3/4] w-20 shrink-0 overflow-hidden rounded-lg border cursor-pointer bg-transparent transition-colors ${
                    activeImageIdx === idx ? 'border-[#1F2937] ring-1 ring-[#1F2937]' : 'border-[#E2E4E8]'
                  }`}
                >
                  <ProductImage
                    src={img.url}
                    alt={img.alt_text || product.title}
                    fit="contain"
                    isFootwear={product.product_type?.toLowerCase() === 'footwear'}
                    className="h-full w-full"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Contiguous Purchase Module */}
        <div className="lg:col-span-5 space-y-6">
          <div className="space-y-2 border-b border-[#E8E8E8] pb-5">
            <div className="flex items-center justify-between text-xs uppercase tracking-[0.14em] text-[#6B7280]">
              <span>{product.vendor} · {product.product_type}</span>
              <span className="font-mono">{activeVariant?.sku}</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-semibold text-[#1F2937] leading-tight">{product.title}</h1>
            <div className="flex items-center justify-between pt-1">
              <RatingStars rating={product.avg_rating || 0} count={reviews.length} />
              <div className="flex items-baseline gap-2.5 tabular-nums">
                <span className="text-2xl font-semibold text-[#1F2937]">{formatMoney(price, currency)}</span>
                {Boolean(compareAt && compareAt > price) && (
                  <>
                    <span className="text-sm text-[#6B7280] line-through">{formatMoney(compareAt!, currency)}</span>
                    <span className="text-xs font-semibold text-[#15803D]">Save {savePct}%</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Variants */}
          <div className="space-y-4">
            {product.options[0] && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
                    {product.options[0].name}: <span className="text-[#1F2937]">{selectedOpt1}</span>
                    {opt1Prompt && (
                      <span className="ml-2 text-[#DC2626] normal-case tracking-normal font-medium">
                        Please select {product.options[0].name.toLowerCase()}
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSizeChartOpen(true)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1F2937] hover:underline cursor-pointer"
                  >
                    <Ruler className="h-3.5 w-3.5" />
                    Size Guide
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {product.options[0].values.map((val) => {
                    const avail = isOptionCombinationAvailable(0, val);
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => {
                          setSelectedOpt1(val);
                          setOpt1Prompt(false);
                        }}
                        className={`min-w-[48px] rounded-lg px-3.5 py-2 text-xs font-medium border transition-colors cursor-pointer ${
                          selectedOpt1 === val
                            ? 'border-[#1F2937] bg-[#1F2937] text-white font-semibold'
                            : opt1Prompt
                            ? 'border-[#DC2626] bg-white text-[#1F2937]'
                            : avail
                            ? 'border-[#E8E8E8] bg-white text-[#1F2937] hover:border-[#1F2937]'
                            : 'border-[#E8E8E8] bg-[#F7F7F8] text-[#9CA3AF] line-through'
                        }`}
                      >
                        {val}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {product.options[1] && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
                    {product.options[1].name}: <span className="text-[#1F2937]">{selectedOpt2}</span>
                  </span>
                  {opt2Prompt && (
                    <span className="text-xs text-[#DC2626] font-medium">
                      Please select {product.options[1].name.toLowerCase()}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2.5">
                  {product.options[1].values.map((val) => {
                    const avail = isOptionCombinationAvailable(1, val);
                    const hex = COLOR_MAP[val] || '#D4D4D8';
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => {
                          setSelectedOpt2(val);
                          setOpt2Prompt(false);
                        }}
                        className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium border cursor-pointer transition-colors ${
                          selectedOpt2 === val
                            ? 'border-[#1F2937] bg-[#F7F7F8] text-[#1F2937] font-semibold'
                            : opt2Prompt
                            ? 'border-[#DC2626] bg-white text-[#1F2937]'
                            : avail
                            ? 'border-[#E8E8E8] bg-white text-[#1F2937] hover:border-[#D1D5DB]'
                            : 'border-[#E8E8E8] bg-[#F7F7F8] text-[#9CA3AF] line-through'
                        }`}
                      >
                        <span className="h-3.5 w-3.5 rounded-sm border border-[#D1D5DB]" style={{ backgroundColor: hex }} />
                        <span>{val}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Action Buttons right after Size & Color selection: Shop Now + Add to Cart, WhatsApp underneath */}
          {inStock ? (
            <div className="border-t border-[#E8E8E8] pt-4 space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={Boolean(bagSnapshot)}
                  onClick={() => {
                    if (!activeVariant || bagSnapshot) return;
                    if (!validateProductOptions()) return;
                    const activeImg = resolveCleanProductImageUrl(product.images[activeImageIdx]?.url || product.images[0]?.url);
                    const expressItem: ExpressCheckoutItem = {
                      product_id: product.id,
                      variant_id: activeVariant.id,
                      title: product.title,
                      variant_title: variantLabel || 'Standard',
                      sku: activeVariant.sku || `KD-${product.id}`,
                      price,
                      quantity,
                      image: activeImg,
                      weight: activeVariant.weight || 0.6,
                    };
                    const isCutoutImg = isKnownTransparentCutoutUrl(activeImg);
                    const isShoeImg =
                      isFootwearKeyword(product.product_type) ||
                      isFootwearKeyword(product.title) ||
                      isFootwearImageUrl(activeImg);
                    const isBagImg = isBagKeyword(product.product_type) || isBagKeyword(product.title);
                    const useMultiply =
                      isShoeImg ||
                      isBagImg ||
                      product.image_fit === 'contain' ||
                      isWhiteStudioGarmentImageUrl(activeImg) ||
                      isCutoutImg;
                    const rect = viewerRef.current?.getBoundingClientRect();
                    const startRect = rect && rect.width > 0 && rect.height > 0
                      ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
                      : { left: window.innerWidth / 2 - 140, top: 140, width: 280, height: 340 };
                    const pSnap = product;
                    const vSnap = activeVariant;
                    const qSnap = quantity;
                    setBagSnapshot({
                      runId: Date.now(),
                      imageUrl: activeImg,
                      startRect,
                      tier: getBagDropTier(),
                      reducedMotion: prefersReducedMotionNow(),
                      dropShadow: isCutoutImg
                        ? 'drop-shadow(10px 16px 22px rgba(0, 0, 0, 0.16)) drop-shadow(3px 6px 10px rgba(0, 0, 0, 0.10))'
                        : undefined,
                      imgFitClass: useMultiply ? 'object-contain' : 'object-cover object-top',
                      imgExtraClass: useMultiply ? 'mix-blend-multiply' : 'rounded-xl',
                      cardFrameClass: useMultiply ? '' : 'overflow-hidden rounded-xl bg-transparent',
                      onCommit: () => {
                        Promise.resolve(addToCart(pSnap, vSnap, qSnap, false)).catch(() => {});
                      },
                      onComplete: () => {
                        setBagSnapshot(null);
                        setCheckoutItem(expressItem);
                      },
                    });
                  }}
                  className="w-full min-h-[48px] rounded-lg border border-[#1F2937] bg-[#1F2937] px-4 py-3 text-xs font-semibold uppercase tracking-[0.14em] text-white hover:bg-[#374151] hover:border-[#374151] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {bagSnapshot ? 'Packing...' : 'Shop Now'}
                </button>

                <button
                  type="button"
                  disabled={Boolean(bagSnapshot)}
                  onClick={async () => {
                    if (!activeVariant) return;
                    if (!validateProductOptions()) return;
                    await addToCart(product, activeVariant, quantity, false);
                    apiFetch('/api/cart/sync', {
                      method: 'POST',
                      body: JSON.stringify({
                        session_id: guestSessionId || `guest_${Date.now()}`,
                        subtotal: price * quantity,
                        items: [
                          {
                            title: product.title,
                            variant_title: variantLabel,
                            price,
                            quantity,
                            image: resolveCleanProductImageUrl(product.images[0]?.url),
                          },
                        ],
                      }),
                    }).catch(() => {});
                    showToast(`${product.title} added to cart`, 'success');
                  }}
                  className="w-full min-h-[48px] rounded-lg inline-flex items-center justify-center gap-1.5 border border-[#1F2937] bg-white px-4 py-3 text-xs font-semibold uppercase tracking-[0.14em] text-[#1F2937] hover:bg-[#F7F7F8] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                  <span>Add to Cart</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (!validateProductOptions()) return;
                  openWhatsappTab(
                    `https://wa.me/${(settings?.whatsapp_number || '923709317114').replace(/[^0-9]/g, '')}?text=${whatsappText}`
                  );
                }}
                className="w-full min-h-[46px] rounded-lg inline-flex items-center justify-center gap-2 border border-[#E8E8E8] bg-white px-6 py-3 text-xs font-semibold uppercase tracking-[0.14em] text-[#1F2937] hover:bg-[#F7F7F8] hover:border-[#D1D5DB] transition-colors cursor-pointer"
              >
                <MessageCircle className="h-4 w-4 text-[#15803D]" />
                <span>Order on WhatsApp</span>
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#1F2937]">
                <Bell className="h-4 w-4 text-[#1F2937]" />
                <span>Notify me when back in stock</span>
              </div>
              {bisSent ? (
                <p className="text-xs text-[#15803D]">Request recorded. We will alert you as soon as this variant returns.</p>
              ) : (
                <form onSubmit={handleBisSubmit} className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={bisContact}
                    onChange={(e) => setBisContact(e.target.value)}
                    placeholder="Email or WhatsApp (0300-...)"
                    className="flex-1 rounded-lg border border-[#E8E8E8] bg-white px-3 py-2 text-xs text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none"
                  />
                  <Button type="submit" size="sm">
                    Notify Me
                  </Button>
                </form>
              )}
            </div>
          )}

          {/* Stock Urgency & Fit Note (below action buttons) */}
          <div className="space-y-2">
            <div className="text-xs font-medium">
              {!inStock ? (
                <span className="text-[#DC2626]">Sold out in this combination</span>
              ) : stockCount <= 5 ? (
                <span className="text-[#1F2937]">Only {stockCount} left in stock — ready to dispatch</span>
              ) : (
                <span className="text-[#15803D] inline-flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5" />
                  In stock &amp; ready for delivery all over Pakistan
                </span>
              )}
            </div>
            {product.fit_note && (
              <p className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] px-3.5 py-2.5 text-xs text-[#6B7280] leading-relaxed">
                <strong className="text-[#1F2937]">Fit Note:</strong> {product.fit_note}
              </p>
            )}
          </div>

          {/* Secondary Actions: Wishlist, Share */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => toggleWishlist(product.id)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B7280] hover:text-[#1F2937] cursor-pointer"
            >
              <Heart className={`h-4 w-4 ${isSaved ? 'fill-[#1F2937] text-[#1F2937]' : ''}`} />
              <span>{isSaved ? 'Saved in Wishlist' : 'Save to Wishlist'}</span>
            </button>
            <span className="text-[#D1D5DB]">·</span>
            <button
              type="button"
              onClick={handleShareProduct}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B7280] hover:text-[#1F2937] cursor-pointer"
            >
              <Share2 className="h-4 w-4" />
              <span>Share</span>
            </button>
          </div>

          {/* City Delivery Estimator */}
          <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#1F2937] flex items-center gap-1.5">
                <Truck className="h-4 w-4 text-[#1F2937]" />
                Pakistan Delivery Estimate
              </span>
              <select
                value={estimateCity}
                onChange={(e) => setEstimateCity(e.target.value)}
                className="rounded-lg border border-[#E8E8E8] bg-white text-[#1F2937] px-2.5 py-1 text-xs focus:border-[#1F2937] focus:outline-none"
              >
                {shippingZones.map((z) => (
                  <option key={z.id} value={z.city} className="bg-white text-[#1F2937]">
                    {z.city}
                  </option>
                ))}
              </select>
            </div>
            {cityZone && (
              <p className="text-xs text-[#6B7280]">
                Estimated arrival in <strong className="text-[#1F2937]">{cityZone.estimated_days}</strong> ·{' '}
                {price >= cityZone.free_shipping_above
                  ? 'Qualifies for Free Delivery'
                  : `Standard courier Rs. ${cityZone.base_rate} (Free above Rs. ${cityZone.free_shipping_above.toLocaleString()})`}
              </p>
            )}
          </div>

          {/* Accordion Details */}
          <Accordion
            items={[
              { title: 'Description & Tailoring', content: <p>{product.description}</p> },
              {
                title: 'Fabric, Weight & Care',
                content: (
                  <ul className="list-disc pl-4 space-y-1">
                    <li>Atelier SKU: {activeVariant?.sku}</li>
                    <li>Garment Weight: {activeVariant?.weight || 0.5} kg</li>
                    <li>{product.care_instructions || 'Pre-shrunk studio wash; cold gentle cycle or dry clean recommended.'}</li>
                  </ul>
                ),
              },
              {
                title: `Shipping & ${returnDays}-Day Returns`,
                content: (
                  <p>
                    Delivery all over Pakistan via Leopards, TCS, Trax &amp; PostEx. {getReturnPolicyStatement(returnDays)}
                  </p>
                ),
              },
            ]}
          />

          {/* Studio Trust Guarantees */}
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-3 text-center text-[11px] text-[#6B7280]">
            <div className="space-y-1 border-r border-[#E8E8E8] pr-2">
              <Truck className="h-4 w-4 mx-auto text-[#1F2937]" />
              <p className="font-medium text-[#1F2937]">{returnDays}-Day Exchange</p>
              <p className="text-[10px] text-[#6B7280]">Within {returnDays} days only</p>
            </div>
            <div className="space-y-1 pl-2">
              <Check className="h-4 w-4 mx-auto text-[#15803D]" />
              <p className="font-medium text-[#1F2937]">Pre-Shrunk</p>
              <p className="text-[10px] text-[#6B7280]">Studio enzyme wash</p>
            </div>
          </div>

          {/* Complete the Look Bundle */}
          {(() => {
            const bundlePartner = related.find((r) => r.variants.some((v) => v.stock_quantity > 0));
            const partnerVariant = bundlePartner?.variants.find((v) => v.stock_quantity > 0);
            if (!bundlePartner || !partnerVariant || !activeVariant || !inStock) return null;
            const bundleRaw = price + partnerVariant.price;
            const bundleDiscounted = bundleRaw >= 8000 ? Math.round(bundleRaw * 0.9) : bundleRaw;
            return (
              <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#1F2937]">
                    <Sparkles className="h-3.5 w-3.5 text-[#15803D]" />
                    Complete the Look · Save 10%
                  </span>
                  <span className="font-mono text-[11px] rounded-md bg-white border border-[#E8E8E8] text-[#1F2937] px-2 py-0.5">LOOK10</span>
                </div>
                <div className="flex items-center gap-3">
                  <ProductImage src={bundlePartner.images[0]?.url} alt={bundlePartner.title} className="h-14 w-14 rounded-lg border border-[#E8E8E8] shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#1F2937] truncate">Pair with {bundlePartner.title}</p>
                    <p className="text-[11px] text-[#6B7280]">
                      {partnerVariant.option1} {partnerVariant.option2 ? `· ${partnerVariant.option2}` : ''} · {formatMoney(partnerVariant.price, currency)}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  className="w-full"
                  onClick={async () => {
                    await addToCart(product, activeVariant, 1, false);
                    await addToCart(bundlePartner, partnerVariant, 1, true);
                    setAppliedDiscountCode('LOOK10');
                    showToast('Bundle added & LOOK10 (10% off) applied!', 'success');
                  }}
                >
                  Add Both Pieces · {formatMoney(bundleDiscounted, currency)}
                </Button>
              </div>
            );
          })()}
        </div>
      </div>

      {/* Reviews & Rating Breakdown Section */}
      <section className="border-t border-[#E8E8E8] pt-12 space-y-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-4 space-y-4 rounded-xl border border-[#E8E8E8] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
            <h2 className="text-2xl font-semibold text-[#1F2937]">Client Reviews</h2>
            <RatingStars rating={product.avg_rating || 0} count={reviews.length} />
            <div className="space-y-2 pt-2">
              {breakdown.map((b) => {
                const pct = reviews.length ? Math.round((b.count / reviews.length) * 100) : 0;
                return (
                  <div key={b.star} className="flex items-center gap-2.5 text-xs tabular-nums text-[#1F2937]">
                    <span className="w-8">{b.star} ★</span>
                    <div className="flex-1 h-2 rounded-full bg-[#E5E7EB] overflow-hidden">
                      <div className="h-full rounded-full bg-[#1F2937]" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="w-6 text-right text-[#6B7280]">{b.count}</span>
                  </div>
                );
              })}
            </div>
            <Button variant="outline" className="w-full" onClick={() => setReviewFormOpen(!reviewFormOpen)}>
              {reviewFormOpen ? 'Cancel Review' : 'Write a Review'}
            </Button>
          </div>

          <div className="lg:col-span-8 space-y-5">
            {reviewFormOpen && (
              <form onSubmit={handleReviewSubmit} className="rounded-xl border border-[#E8E8E8] bg-white p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
                <h3 className="text-lg font-semibold text-[#1F2937]">Share Your Experience</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#6B7280] mb-1">Your Name</label>
                    <input
                      type="text"
                      required
                      value={revName}
                      onChange={(e) => setRevName(e.target.value)}
                      className="w-full rounded-lg border border-[#E8E8E8] bg-white text-[#1F2937] px-3 py-2 text-sm focus:border-[#1F2937] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#6B7280] mb-1">Rating</label>
                    <select
                      value={revRating}
                      onChange={(e) => setRevRating(Number(e.target.value))}
                      className="w-full rounded-lg border border-[#E8E8E8] bg-white text-[#1F2937] px-3 py-2 text-sm focus:border-[#1F2937] focus:outline-none"
                    >
                      {[5, 4, 3, 2, 1].map((n) => (
                        <option key={n} value={n} className="bg-white text-[#1F2937]">
                          {n} Stars
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <input
                  type="text"
                  value={revTitle}
                  onChange={(e) => setRevTitle(e.target.value)}
                  placeholder="Review headline"
                  className="w-full rounded-lg border border-[#E8E8E8] bg-white text-[#1F2937] placeholder:text-[#9CA3AF] px-3 py-2 text-sm focus:border-[#1F2937] focus:outline-none"
                />
                <textarea
                  required
                  rows={3}
                  value={revBody}
                  onChange={(e) => setRevBody(e.target.value)}
                  placeholder="How did the fabric, sizing, and delivery feel?"
                  className="w-full rounded-lg border border-[#E8E8E8] bg-white text-[#1F2937] placeholder:text-[#9CA3AF] px-3 py-2 text-sm focus:border-[#1F2937] focus:outline-none"
                />
                <div>
                  <label className="block text-xs font-medium text-[#6B7280] mb-1">Attach Photo (optional)</label>
                  <input type="file" accept="image/*" onChange={handlePhotoUpload} className="text-xs text-[#6B7280]" />
                  {revPhotos.length > 0 && (
                    <div className="flex gap-2 mt-2">
                      {revPhotos.map((ph, idx) => (
                        <img key={idx} src={ph} alt="Review preview" width={56} height={56} loading="lazy" decoding="async" className="h-14 w-14 rounded-lg object-cover border border-[#E8E8E8]" />
                      ))}
                    </div>
                  )}
                </div>
                <Button type="submit">Submit Review</Button>
              </form>
            )}

            <div className="flex items-center justify-between">
              <span className="text-xs text-[#6B7280] tabular-nums">{reviews.length} approved review(s)</span>
              <select
                value={reviewSort}
                onChange={(e) => setReviewSort(e.target.value as 'recent' | 'highest')}
                className="rounded-lg border border-[#E8E8E8] bg-white text-[#1F2937] px-3 py-1.5 text-xs focus:border-[#1F2937] focus:outline-none"
              >
                <option value="recent" className="bg-white text-[#1F2937]">Most Recent</option>
                <option value="highest" className="bg-white text-[#1F2937]">Highest Rated</option>
              </select>
            </div>

            {sortedReviews.length === 0 ? (
              <p className="text-sm text-[#6B7280]">No reviews yet. Be the first to review this piece.</p>
            ) : (
              <div className="space-y-4">
                {sortedReviews.map((rev) => (
                  <div key={rev.id} className="rounded-xl border border-[#E8E8E8] bg-white p-5 space-y-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
                    <div className="flex items-center justify-between">
                      <RatingStars rating={rev.rating} />
                      <span className="text-xs text-[#6B7280]">{new Date(rev.created_at).toLocaleDateString()}</span>
                    </div>
                    {rev.title && <h4 className="text-sm font-semibold text-[#1F2937]">{rev.title}</h4>}
                    <p className="text-sm text-[#4B5563] leading-relaxed">{rev.body}</p>
                    {Array.isArray(rev.photos) && rev.photos.length > 0 && (
                      <div className="flex gap-2 pt-1">
                        {rev.photos.map((src, i) => (
                          <img key={i} src={src} alt="Client review" width={64} height={64} loading="lazy" decoding="async" className="h-16 w-16 rounded-lg object-cover border border-[#E8E8E8]" />
                        ))}
                      </div>
                    )}
                    <div className="flex items-center gap-2 pt-1">
                      <span className="keep-round flex h-6 w-6 items-center justify-center bg-[#F7F7F8] border border-[#E8E8E8] text-[10px] font-semibold uppercase text-[#1F2937]">
                        {(rev.author_name || 'P').slice(0, 1)}
                      </span>
                      <p className="text-xs text-[#6B7280]">
                        {rev.author_name} {rev.verified_purchase ? '· Verified Buyer' : ''}
                      </p>
                    </div>
                    {rev.reply && (
                      <div className="mt-2 rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] p-3 text-xs text-[#4B5563]">
                        <strong className="text-[#1F2937]">Studio Reply:</strong> {rev.reply}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Related Products */}
      {related.length > 0 && (
        <section className="space-y-6 border-t border-[#E8E8E8] pt-12">
          <div className="space-y-1.5">
            <h2 className="text-2xl font-semibold text-[#1F2937]">You May Also Like</h2>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-[12px] md:gap-[20px]">
            {related.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}

      {/* Recently Viewed Products */}
      {recentProducts.length > 0 && (
        <section className="space-y-6 border-t border-[#E8E8E8] pt-12">
          <div className="space-y-1.5">
            <h2 className="text-2xl font-semibold text-[#1F2937]">Recently Viewed</h2>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-[12px] md:gap-[20px]">
            {recentProducts.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}

      {/* Sticky Mobile Shop Now / Add to Cart Bar */}
      <div className="fixed bottom-0 inset-x-0 z-30 lg:hidden border-t border-[#E8E8E8] bg-white transform-gpu px-4 py-2.5 flex items-center justify-between gap-3 no-print shadow-sm">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#1F2937] truncate">{product.title}</p>
          <p className="text-xs font-mono text-[#1F2937] tabular-nums">{formatMoney(price, currency)}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!inStock || !activeVariant || Boolean(bagSnapshot)}
            onClick={() => {
              if (!activeVariant || bagSnapshot) return;
              if (!validateProductOptions()) return;
              const activeImg = resolveCleanProductImageUrl(product.images[activeImageIdx]?.url || product.images[0]?.url);
              const expressItem: ExpressCheckoutItem = {
                product_id: product.id,
                variant_id: activeVariant.id,
                title: product.title,
                variant_title: variantLabel || 'Standard',
                sku: activeVariant.sku || `KD-${product.id}`,
                price,
                quantity,
                image: activeImg,
                weight: activeVariant.weight || 0.6,
              };
              const isCutoutImg = isKnownTransparentCutoutUrl(activeImg);
              const isShoeImg =
                isFootwearKeyword(product.product_type) ||
                isFootwearKeyword(product.title) ||
                isFootwearImageUrl(activeImg);
              const isBagImg = isBagKeyword(product.product_type) || isBagKeyword(product.title);
              const useMultiply =
                isShoeImg ||
                isBagImg ||
                product.image_fit === 'contain' ||
                isWhiteStudioGarmentImageUrl(activeImg) ||
                isCutoutImg;
              const rect = viewerRef.current?.getBoundingClientRect();
              const startRect = rect && rect.width > 0 && rect.height > 0
                ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
                : { left: window.innerWidth / 2 - 120, top: 120, width: 240, height: 300 };
              const pSnap = product;
              const vSnap = activeVariant;
              const qSnap = quantity;
              setBagSnapshot({
                runId: Date.now(),
                imageUrl: activeImg,
                startRect,
                tier: getBagDropTier(),
                reducedMotion: prefersReducedMotionNow(),
                dropShadow: isCutoutImg
                  ? 'drop-shadow(10px 16px 22px rgba(0, 0, 0, 0.16)) drop-shadow(3px 6px 10px rgba(0, 0, 0, 0.10))'
                  : undefined,
                imgFitClass: useMultiply ? 'object-contain' : 'object-cover object-top',
                imgExtraClass: useMultiply ? 'mix-blend-multiply' : 'rounded-xl',
                cardFrameClass: useMultiply ? '' : 'overflow-hidden rounded-xl bg-transparent',
                onCommit: () => {
                  Promise.resolve(addToCart(pSnap, vSnap, qSnap, false)).catch(() => {});
                },
                onComplete: () => {
                  setBagSnapshot(null);
                  setCheckoutItem(expressItem);
                },
              });
            }}
            className="rounded-lg border border-[#1F2937] bg-[#1F2937] px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-white disabled:opacity-50 cursor-pointer"
          >
            {!inStock ? 'Sold Out' : bagSnapshot ? 'Packing...' : 'Shop Now'}
          </button>
          <button
            type="button"
            disabled={!inStock || !activeVariant}
            onClick={async () => {
              if (!activeVariant) return;
              if (!validateProductOptions()) return;
              await addToCart(product, activeVariant, quantity, false);
              showToast(`${product.title} added to cart`, 'success');
            }}
            aria-label="Add to Cart"
            className="rounded-lg border border-[#1F2937] bg-white px-3 py-2 text-[#1F2937] disabled:opacity-50 cursor-pointer"
          >
            <ShoppingBag className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Image Lightbox Modal */}
      <Modal open={lightboxOpen} onClose={() => setLightboxOpen(false)} title={product.title} maxWidth="max-w-4xl">
        <div
          className={`relative w-full overflow-hidden rounded-xl bg-transparent select-none ${
            product.product_type?.toLowerCase() === 'footwear' ||
            isFootwearImageUrl(resolveCleanProductImageUrl(product.images[activeImageIdx]?.url))
              ? 'aspect-[4/3] max-h-[72vh]'
              : 'aspect-[3/4] max-h-[76vh]'
          }`}
        >
          {(() => {
            const activeImgSrc = resolveCleanProductImageUrl(product.images[activeImageIdx]?.url);
            const isShoeProd =
              isFootwearKeyword(product.product_type) ||
              isFootwearKeyword(product.title) ||
              isFootwearImageUrl(activeImgSrc);
            const isBagProd =
              isBagKeyword(product.product_type) || isBagKeyword(product.title);
            const isCutout = isKnownTransparentCutoutUrl(activeImgSrc);
            return (
              <ZoomableFrontImage
                src={activeImgSrc}
                alt={product.images[activeImageIdx]?.alt_text || product.title}
                shadowFilter={
                  isCutout
                    ? 'drop-shadow(10px 16px 22px rgba(0, 0, 0, 0.16)) drop-shadow(3px 6px 10px rgba(0, 0, 0, 0.10))'
                    : 'none'
                }
                surfaceClassName="border-0 bg-transparent"
                paddingClassName={isShoeProd || isBagProd ? 'p-8 sm:p-12' : 'px-4 py-4'}
                imgClassName={
                  isShoeProd ||
                  isBagProd ||
                  product.image_fit === 'contain' ||
                  isWhiteStudioGarmentImageUrl(activeImgSrc) ||
                  isCutout
                    ? 'mix-blend-multiply'
                    : ''
                }
                containerClassName="h-full w-full max-w-none"
              />
            );
          })()}
          {product.images.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous image"
                onClick={() => setActiveImageIdx((prev) => (prev - 1 + product.images.length) % product.images.length)}
                className="keep-round absolute left-3 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center bg-white/95 border border-[#E8E8E8] text-[#1F2937] hover:border-[#1F2937] shadow-xs cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                aria-label="Next image"
                onClick={() => setActiveImageIdx((prev) => (prev + 1) % product.images.length)}
                className="keep-round absolute right-3 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center bg-white/95 border border-[#E8E8E8] text-[#1F2937] hover:border-[#1F2937] shadow-xs cursor-pointer"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}
        </div>
      </Modal>

      {/* Size Chart Popup (Category-Aware: Footwear vs Apparel with Inches/CM Toggle) */}
      <Modal
        open={sizeChartOpen}
        onClose={() => setSizeChartOpen(false)}
        title={(product.product_type || '').toLowerCase().includes('footwear') ? 'Peshawari Footwear Size Guide' : 'Atelier Garment Size Guide'}
        maxWidth="max-w-lg"
      >
        {(product.product_type || '').toLowerCase().includes('footwear') ? (
          <div className="space-y-3">
            <p className="text-xs text-[#6B7280]">
              Measure from heel to longest toe while standing. If between sizes, choose the larger EU size.
            </p>
            <table className="w-full text-left text-xs border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[#E8E8E8] text-[#6B7280]">
                  <th className="py-2">EU Size</th>
                  <th className="py-2">UK Size</th>
                  <th className="py-2">US Size</th>
                  <th className="py-2">Foot Length</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E8] text-[#1F2937]">
                {[
                  ['40', '6.5', '7.5', '25.4 cm'],
                  ['41', '7.5', '8.5', '26.0 cm'],
                  ['42', '8.5', '9.5', '26.7 cm'],
                  ['43', '9.5', '10.5', '27.3 cm'],
                  ['44', '10.5', '11.5', '28.0 cm'],
                ].map((row) => (
                  <tr key={row[0]}>
                    <td className="py-2.5 font-semibold">{row[0]}</td>
                    <td className="py-2.5">{row[1]}</td>
                    <td className="py-2.5">{row[2]}</td>
                    <td className="py-2.5">{row[3]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs text-[#6B7280]">Garment measurements (measured flat across piece)</p>
              <div className="inline-flex rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSizeUnit('in')}
                  className={`rounded-md px-2.5 py-1 cursor-pointer ${sizeUnit === 'in' ? 'bg-[#1F2937] font-semibold text-white' : 'text-[#6B7280]'}`}
                >
                  Inches
                </button>
                <button
                  type="button"
                  onClick={() => setSizeUnit('cm')}
                  className={`rounded-md px-2.5 py-1 cursor-pointer ${sizeUnit === 'cm' ? 'bg-[#1F2937] font-semibold text-white' : 'text-[#6B7280]'}`}
                >
                  CM
                </button>
              </div>
            </div>
            <table className="w-full text-left text-xs border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[#E8E8E8] text-[#6B7280]">
                  <th className="py-2">Size</th>
                  <th className="py-2">Chest</th>
                  <th className="py-2">Shoulder</th>
                  <th className="py-2">Length</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E8] text-[#1F2937]">
                {(sizeUnit === 'in'
                  ? [
                      ['S', '40"', '17.5"', '40"'],
                      ['M', '42"', '18.25"', '41.5"'],
                      ['L', '44"', '19"', '43"'],
                      ['XL', '46.5"', '19.75"', '44.5"'],
                    ]
                  : [
                      ['S', '101.6 cm', '44.5 cm', '101.6 cm'],
                      ['M', '106.7 cm', '46.4 cm', '105.4 cm'],
                      ['L', '111.8 cm', '48.3 cm', '109.2 cm'],
                      ['XL', '118.1 cm', '50.2 cm', '113.0 cm'],
                    ]
                ).map((row) => (
                  <tr key={row[0]}>
                    <td className="py-2.5 font-semibold">{row[0]}</td>
                    <td className="py-2.5">{row[1]}</td>
                    <td className="py-2.5">{row[2]}</td>
                    <td className="py-2.5">{row[3]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>

      <BagDropAnimationOverlay snapshot={bagSnapshot} />

      {/* In-Page Shopify-Style Checkout */}
      <ShopifyCheckoutModal
        open={Boolean(checkoutItem)}
        item={checkoutItem}
        onClose={() => setCheckoutItem(null)}
      />
    </div>
  );
}
