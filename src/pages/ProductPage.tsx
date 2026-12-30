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
      <div className="w-full bg-[var(--white)]">
        <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-8 store-section space-y-6">
          <Skeleton className="h-4 w-48" />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-7 space-y-4">
              <Skeleton className="aspect-[3/4] w-full max-h-[82vh] rounded-[var(--radius)] border border-[var(--border)]" />
              <div className="flex gap-3">
                {[1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="aspect-[3/4] w-20 rounded-[var(--radius)] border border-[var(--border)]" />
                ))}
              </div>
            </div>
            <div className="lg:col-span-5 space-y-5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-10 w-3/4" />
              <Skeleton className="h-7 w-1/3" />
              <div className="flex gap-2 pt-2">
                {[1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="h-10 w-12 rounded-[var(--radius)] border border-[var(--border)]" />
                ))}
              </div>
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-24 w-full rounded-[var(--radius)] border border-[var(--border)]" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="w-full bg-[var(--white)]">
        <div className="mx-auto max-w-xl px-4 store-section text-center space-y-4">
          <h1 className="text-3xl font-semibold text-[var(--text)]">Piece Not Found</h1>
          <p className="text-sm text-[var(--text-muted)]">This garment may have been archived or moved.</p>
          <Button onClick={() => goBack('/shop')}>Return to Catalog</Button>
        </div>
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
    <div className="w-full bg-[var(--white)] pb-20 lg:pb-0">
      <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-8 store-section space-y-8">
        {/* Breadcrumb */}
        <nav className="flex items-center gap-2 text-xs text-[var(--text-muted)]" aria-label="Breadcrumb">
          <button type="button" onClick={() => goBack('/')} className="hover:text-[var(--text)] cursor-pointer">
            Home
          </button>
          <span>/</span>
          <button type="button" onClick={() => goBack('/shop')} className="hover:text-[var(--text)] cursor-pointer">
            {product.product_type}
          </button>
          <span>/</span>
          <span className="text-[var(--text)] font-medium truncate">{product.title}</span>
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
              className="relative flex items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-3 sm:p-5 overflow-hidden"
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
                        ? 'drop-shadow(10px 16px 22px rgba(23, 23, 23, 0.12)) drop-shadow(3px 6px 10px rgba(23, 23, 23, 0.06))'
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
                    className="keep-round absolute left-3 top-1/2 -translate-y-1/2 z-10 flex h-9 w-9 items-center justify-center bg-[var(--white)] border border-[var(--border)] text-[var(--text)] hover:border-[var(--dark)] cursor-pointer transition-colors"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next product image"
                    onClick={() =>
                      setActiveImageIdx((prev) => (prev + 1) % product.images.length)
                    }
                    className="keep-round absolute right-3 top-1/2 -translate-y-1/2 z-10 flex h-9 w-9 items-center justify-center bg-[var(--white)] border border-[var(--border)] text-[var(--text)] hover:border-[var(--dark)] cursor-pointer transition-colors"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  <span className="absolute bottom-3 left-3 z-10 rounded-[var(--radius)] bg-[var(--white)] px-2.5 py-1 text-[11px] font-mono text-[var(--text)] border border-[var(--border)] tabular-nums">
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
                    className={`aspect-[3/4] w-20 shrink-0 overflow-hidden rounded-[var(--radius)] border cursor-pointer bg-[var(--off-white)] transition-colors ${
                      activeImageIdx === idx ? 'border-[var(--dark)] ring-1 ring-[var(--dark)]' : 'border-[var(--border)] hover:border-[var(--dark)]'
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
            <div className="space-y-2 border-b border-[var(--border)] pb-5">
              <div className="flex items-center justify-between text-xs uppercase tracking-[0.14em] text-[var(--text-muted)]">
                <span>{product.vendor} · {product.product_type}</span>
                <span className="font-mono">{activeVariant?.sku}</span>
              </div>
              <h1 className="text-3xl sm:text-4xl font-semibold text-[var(--text)] leading-tight">{product.title}</h1>
              <div className="flex items-center justify-between pt-1">
                <RatingStars rating={product.avg_rating || 0} count={reviews.length} />
                <div className="flex items-baseline gap-2.5 tabular-nums">
                  <span className="text-2xl font-bold text-[var(--text)]">{formatMoney(price, currency)}</span>
                  {Boolean(compareAt && compareAt > price) && (
                    <>
                      <span className="text-sm text-[var(--text-muted)] line-through">{formatMoney(compareAt!, currency)}</span>
                      <span className="text-xs font-medium text-[var(--text-muted)]">Save {savePct}%</span>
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
                    <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      {product.options[0].name}: <span className="text-[var(--text)]">{selectedOpt1}</span>
                      {opt1Prompt && (
                        <span className="ml-2 text-[var(--text)] underline normal-case tracking-normal font-medium">
                          Please select {product.options[0].name.toLowerCase()}
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSizeChartOpen(true)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text)] hover:underline cursor-pointer"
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
                          className={`min-w-[48px] rounded-[var(--radius)] px-3.5 py-2 text-xs font-medium border transition-colors cursor-pointer ${
                            selectedOpt1 === val
                              ? 'border-[var(--dark)] bg-[var(--dark)] text-[var(--white)] font-semibold'
                              : opt1Prompt
                              ? 'border-[var(--dark)] bg-[var(--beige)] text-[var(--text)]'
                              : avail
                              ? 'border-[var(--border)] bg-[var(--white)] text-[var(--text)] hover:border-[var(--dark)]'
                              : 'border-[var(--border)] bg-[var(--off-white)] text-[var(--text-muted)] opacity-60 line-through'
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
                    <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      {product.options[1].name}: <span className="text-[var(--text)]">{selectedOpt2}</span>
                    </span>
                    {opt2Prompt && (
                      <span className="text-xs text-[var(--text)] underline font-medium">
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
                          className={`inline-flex items-center gap-2 rounded-[var(--radius)] px-3 py-1.5 text-xs font-medium border cursor-pointer transition-colors ${
                            selectedOpt2 === val
                              ? 'border-[var(--dark)] bg-[var(--off-white)] text-[var(--text)] font-semibold'
                              : opt2Prompt
                              ? 'border-[var(--dark)] bg-[var(--beige)] text-[var(--text)]'
                              : avail
                              ? 'border-[var(--border)] bg-[var(--white)] text-[var(--text)] hover:border-[var(--dark)]'
                              : 'border-[var(--border)] bg-[var(--off-white)] text-[var(--text-muted)] opacity-60 line-through'
                          }`}
                        >
                          <span className="h-3.5 w-3.5 rounded-sm border border-[var(--border)]" style={{ backgroundColor: hex }} />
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
              <div className="border-t border-[var(--border)] pt-4 space-y-2.5">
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
                          ? 'drop-shadow(10px 16px 22px rgba(23, 23, 23, 0.14)) drop-shadow(3px 6px 10px rgba(23, 23, 23, 0.08))'
                          : undefined,
                        imgFitClass: useMultiply ? 'object-contain' : 'object-cover object-top',
                        imgExtraClass: useMultiply ? 'mix-blend-multiply' : 'rounded-[var(--radius)]',
                        cardFrameClass: useMultiply ? '' : 'overflow-hidden rounded-[var(--radius)] bg-transparent',
                        onCommit: () => {
                          Promise.resolve(addToCart(pSnap, vSnap, qSnap, false)).catch(() => {});
                        },
                        onComplete: () => {
                          setBagSnapshot(null);
                          setCheckoutItem(expressItem);
                        },
                      });
                    }}
                    className="w-full min-h-[48px] rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--dark)] px-4 py-3 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--white)] hover:bg-[#2a2a2a] hover:border-[#2a2a2a] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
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
                    className="w-full min-h-[48px] rounded-[var(--radius)] inline-flex items-center justify-center gap-1.5 border border-[var(--dark)] bg-transparent px-4 py-3 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--dark)] hover:bg-[var(--off-white)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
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
                  className="w-full min-h-[46px] rounded-[var(--radius)] inline-flex items-center justify-center gap-2 border border-[var(--dark)] bg-transparent px-6 py-3 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text)] hover:bg-[var(--off-white)] transition-colors cursor-pointer"
                >
                  <MessageCircle className="h-4 w-4 text-[var(--dark)]" />
                  <span>Order on WhatsApp</span>
                </button>
              </div>
            ) : (
              <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                  <Bell className="h-4 w-4 text-[var(--dark)]" />
                  <span>Notify me when back in stock</span>
                </div>
                {bisSent ? (
                  <p className="text-xs text-[var(--text)]">Request recorded. We will alert you as soon as this variant returns.</p>
                ) : (
                  <form onSubmit={handleBisSubmit} className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={bisContact}
                      onChange={(e) => setBisContact(e.target.value)}
                      placeholder="Email or WhatsApp (0300-...)"
                      className="flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-3 py-2 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--dark)] focus:outline-none"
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
                  <span className="text-[var(--text-muted)]">Sold out in this combination</span>
                ) : stockCount <= 5 ? (
                  <span className="text-[var(--text)]">Only {stockCount} left in stock — ready to dispatch</span>
                ) : (
                  <span className="text-[var(--text)] inline-flex items-center gap-1.5">
                    <Check className="h-3.5 w-3.5" />
                    In stock &amp; ready for delivery all over Pakistan
                  </span>
                )}
              </div>
              {product.fit_note && (
                <p className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] px-3.5 py-2.5 text-xs text-[var(--text-muted)] leading-relaxed">
                  <strong className="text-[var(--text)]">Fit Note:</strong> {product.fit_note}
                </p>
              )}
            </div>

            {/* Secondary Actions: Wishlist, Share */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => toggleWishlist(product.id)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
              >
                <Heart className={`h-4 w-4 ${isSaved ? 'fill-[var(--dark)] text-[var(--dark)]' : ''}`} />
                <span>{isSaved ? 'Saved in Wishlist' : 'Save to Wishlist'}</span>
              </button>
              <span className="text-[var(--border)]">·</span>
              <button
                type="button"
                onClick={handleShareProduct}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
              >
                <Share2 className="h-4 w-4" />
                <span>Share</span>
              </button>
            </div>

            {/* City Delivery Estimator */}
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--beige)] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text)] flex items-center gap-1.5">
                  <Truck className="h-4 w-4 text-[var(--dark)]" />
                  Pakistan Delivery Estimate
                </span>
                <select
                  value={estimateCity}
                  onChange={(e) => setEstimateCity(e.target.value)}
                  className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] text-[var(--text)] px-2.5 py-1 text-xs focus:border-[var(--dark)] focus:outline-none"
                >
                  {shippingZones.map((z) => (
                    <option key={z.id} value={z.city} className="bg-[var(--white)] text-[var(--text)]">
                      {z.city}
                    </option>
                  ))}
                </select>
              </div>
              {cityZone && (
                <p className="text-xs text-[var(--text-muted)]">
                  Estimated arrival in <strong className="text-[var(--text)]">{cityZone.estimated_days}</strong> ·{' '}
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
            <div className="grid grid-cols-2 gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--beige)] p-3 text-center text-[11px] text-[var(--text-muted)]">
              <div className="space-y-1 border-r border-[var(--border)] pr-2">
                <Truck className="h-4 w-4 mx-auto text-[var(--dark)]" />
                <p className="font-medium text-[var(--text)]">{returnDays}-Day Exchange</p>
                <p className="text-[10px] text-[var(--text-muted)]">Within {returnDays} days only</p>
              </div>
              <div className="space-y-1 pl-2">
                <Check className="h-4 w-4 mx-auto text-[var(--dark)]" />
                <p className="font-medium text-[var(--text)]">Pre-Shrunk</p>
                <p className="text-[10px] text-[var(--text-muted)]">Studio enzyme wash</p>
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
                <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text)]">
                      <Sparkles className="h-3.5 w-3.5 text-[var(--dark)]" />
                      Complete the Look · Save 10%
                    </span>
                    <span className="font-mono text-[11px] rounded-[var(--radius)] bg-[var(--white)] border border-[var(--border)] text-[var(--text)] px-2 py-0.5">LOOK10</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <ProductImage src={bundlePartner.images[0]?.url} alt={bundlePartner.title} className="h-14 w-14 rounded-[var(--radius)] border border-[var(--border)] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[var(--text)] truncate">Pair with {bundlePartner.title}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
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
      </div>

      {/* Reviews & Rating Breakdown Section (white) */}
      <section className="w-full bg-[var(--white)] border-t border-[var(--border)]">
        <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-8 store-section space-y-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-4 space-y-4 store-card p-6">
              <h2 className="text-2xl font-semibold text-[var(--text)]">Client Reviews</h2>
              <RatingStars rating={product.avg_rating || 0} count={reviews.length} />
              <div className="space-y-2 pt-2">
                {breakdown.map((b) => {
                  const pct = reviews.length ? Math.round((b.count / reviews.length) * 100) : 0;
                  return (
                    <div key={b.star} className="flex items-center gap-2.5 text-xs tabular-nums text-[var(--text)]">
                      <span className="w-8">{b.star} ★</span>
                      <div className="flex-1 h-2 rounded-full bg-[var(--beige)] overflow-hidden">
                        <div className="h-full rounded-full bg-[var(--dark)]" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="w-6 text-right text-[var(--text-muted)]">{b.count}</span>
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
                <form onSubmit={handleReviewSubmit} className="store-card p-6 space-y-4">
                  <h3 className="text-lg font-semibold text-[var(--text)]">Share Your Experience</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">Your Name</label>
                      <input
                        type="text"
                        required
                        value={revName}
                        onChange={(e) => setRevName(e.target.value)}
                        className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] text-[var(--text)] px-3 py-2 text-sm focus:border-[var(--dark)] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">Rating</label>
                      <select
                        value={revRating}
                        onChange={(e) => setRevRating(Number(e.target.value))}
                        className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] text-[var(--text)] px-3 py-2 text-sm focus:border-[var(--dark)] focus:outline-none"
                      >
                        {[5, 4, 3, 2, 1].map((n) => (
                          <option key={n} value={n} className="bg-[var(--white)] text-[var(--text)]">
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
                    className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] text-[var(--text)] placeholder:text-[var(--text-muted)] px-3 py-2 text-sm focus:border-[var(--dark)] focus:outline-none"
                  />
                  <textarea
                    required
                    rows={3}
                    value={revBody}
                    onChange={(e) => setRevBody(e.target.value)}
                    placeholder="How did the fabric, sizing, and delivery feel?"
                    className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] text-[var(--text)] placeholder:text-[var(--text-muted)] px-3 py-2 text-sm focus:border-[var(--dark)] focus:outline-none"
                  />
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">Attach Photo (optional)</label>
                    <input type="file" accept="image/*" onChange={handlePhotoUpload} className="text-xs text-[var(--text-muted)]" />
                    {revPhotos.length > 0 && (
                      <div className="flex gap-2 mt-2">
                        {revPhotos.map((ph, idx) => (
                          <img key={idx} src={ph} alt="Review preview" width={56} height={56} loading="lazy" decoding="async" className="h-14 w-14 rounded-[var(--radius)] object-cover border border-[var(--border)]" />
                        ))}
                      </div>
                    )}
                  </div>
                  <Button type="submit">Submit Review</Button>
                </form>
              )}

              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--text-muted)] tabular-nums">{reviews.length} approved review(s)</span>
                <select
                  value={reviewSort}
                  onChange={(e) => setReviewSort(e.target.value as 'recent' | 'highest')}
                  className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] text-[var(--text)] px-3 py-1.5 text-xs focus:border-[var(--dark)] focus:outline-none"
                >
                  <option value="recent" className="bg-[var(--white)] text-[var(--text)]">Most Recent</option>
                  <option value="highest" className="bg-[var(--white)] text-[var(--text)]">Highest Rated</option>
                </select>
              </div>

              {sortedReviews.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">No reviews yet. Be the first to review this piece.</p>
              ) : (
                <div className="space-y-4">
                  {sortedReviews.map((rev) => (
                    <div key={rev.id} className="store-card p-5 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <RatingStars rating={rev.rating} />
                        <span className="text-xs text-[var(--text-muted)]">{new Date(rev.created_at).toLocaleDateString()}</span>
                      </div>
                      {rev.title && <h4 className="text-sm font-semibold text-[var(--text)]">{rev.title}</h4>}
                      <p className="text-sm text-[var(--text-muted)] leading-relaxed">{rev.body}</p>
                      {Array.isArray(rev.photos) && rev.photos.length > 0 && (
                        <div className="flex gap-2 pt-1">
                          {rev.photos.map((src, i) => (
                            <img key={i} src={src} alt="Client review" width={64} height={64} loading="lazy" decoding="async" className="h-16 w-16 rounded-[var(--radius)] object-cover border border-[var(--border)]" />
                          ))}
                        </div>
                      )}
                      <div className="flex items-center gap-2 pt-1">
                        <span className="keep-round flex h-6 w-6 items-center justify-center bg-[var(--off-white)] border border-[var(--border)] text-[10px] font-semibold uppercase text-[var(--text)]">
                          {(rev.author_name || 'P').slice(0, 1)}
                        </span>
                        <p className="text-xs text-[var(--text-muted)]">
                          {rev.author_name} {rev.verified_purchase ? '· Verified Buyer' : ''}
                        </p>
                      </div>
                      {rev.reply && (
                        <div className="mt-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-3 text-xs text-[var(--text-muted)]">
                          <strong className="text-[var(--text)]">Studio Reply:</strong> {rev.reply}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Related Products (off-white alternating section) */}
      {related.length > 0 && (
        <section className="w-full bg-[var(--off-white)] border-t border-[var(--border)]">
          <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-8 store-section space-y-6">
            <div className="space-y-1.5">
              <h2 className="text-2xl font-semibold text-[var(--text)]">You May Also Like</h2>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-[12px] md:gap-[20px]">
              {related.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Recently Viewed Products (white alternating section) */}
      {recentProducts.length > 0 && (
        <section className="w-full bg-[var(--white)] border-t border-[var(--border)]">
          <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-8 store-section space-y-6">
            <div className="space-y-1.5">
              <h2 className="text-2xl font-semibold text-[var(--text)]">Recently Viewed</h2>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-[12px] md:gap-[20px]">
              {recentProducts.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Sticky Mobile Shop Now / Add to Cart Bar */}
      <div className="fixed bottom-0 inset-x-0 z-30 lg:hidden border-t border-[var(--border)] bg-[var(--white)] transform-gpu px-4 py-2.5 flex items-center justify-between gap-3 no-print shadow-[var(--shadow)]">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[var(--text)] truncate">{product.title}</p>
          <p className="text-xs font-bold font-mono text-[var(--text)] tabular-nums">{formatMoney(price, currency)}</p>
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
                  ? 'drop-shadow(10px 16px 22px rgba(23, 23, 23, 0.14)) drop-shadow(3px 6px 10px rgba(23, 23, 23, 0.08))'
                  : undefined,
                imgFitClass: useMultiply ? 'object-contain' : 'object-cover object-top',
                imgExtraClass: useMultiply ? 'mix-blend-multiply' : 'rounded-[var(--radius)]',
                cardFrameClass: useMultiply ? '' : 'overflow-hidden rounded-[var(--radius)] bg-transparent',
                onCommit: () => {
                  Promise.resolve(addToCart(pSnap, vSnap, qSnap, false)).catch(() => {});
                },
                onComplete: () => {
                  setBagSnapshot(null);
                  setCheckoutItem(expressItem);
                },
              });
            }}
            className="rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--dark)] px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--white)] disabled:opacity-50 cursor-pointer"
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
            className="rounded-[var(--radius)] border border-[var(--dark)] bg-transparent px-3 py-2 text-[var(--dark)] disabled:opacity-50 cursor-pointer"
          >
            <ShoppingBag className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Image Lightbox Modal */}
      <Modal open={lightboxOpen} onClose={() => setLightboxOpen(false)} title={product.title} maxWidth="max-w-4xl">
        <div
          className={`relative w-full overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] select-none ${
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
                    ? 'drop-shadow(10px 16px 22px rgba(23, 23, 23, 0.12)) drop-shadow(3px 6px 10px rgba(23, 23, 23, 0.06))'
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
                className="keep-round absolute left-3 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center bg-[var(--white)] border border-[var(--border)] text-[var(--text)] hover:border-[var(--dark)] cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                aria-label="Next image"
                onClick={() => setActiveImageIdx((prev) => (prev + 1) % product.images.length)}
                className="keep-round absolute right-3 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center bg-[var(--white)] border border-[var(--border)] text-[var(--text)] hover:border-[var(--dark)] cursor-pointer"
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
            <p className="text-xs text-[var(--text-muted)]">
              Measure from heel to longest toe while standing. If between sizes, choose the larger EU size.
            </p>
            <table className="w-full text-left text-xs border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                  <th className="py-2">EU Size</th>
                  <th className="py-2">UK Size</th>
                  <th className="py-2">US Size</th>
                  <th className="py-2">Foot Length</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-[var(--text)]">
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
              <p className="text-xs text-[var(--text-muted)]">Garment measurements (measured flat across piece)</p>
              <div className="inline-flex rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSizeUnit('in')}
                  className={`rounded-[calc(var(--radius)-4px)] px-2.5 py-1 cursor-pointer ${sizeUnit === 'in' ? 'bg-[var(--dark)] font-semibold text-[var(--white)]' : 'text-[var(--text-muted)]'}`}
                >
                  Inches
                </button>
                <button
                  type="button"
                  onClick={() => setSizeUnit('cm')}
                  className={`rounded-[calc(var(--radius)-4px)] px-2.5 py-1 cursor-pointer ${sizeUnit === 'cm' ? 'bg-[var(--dark)] font-semibold text-[var(--white)]' : 'text-[var(--text-muted)]'}`}
                >
                  CM
                </button>
              </div>
            </div>
            <table className="w-full text-left text-xs border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                  <th className="py-2">Size</th>
                  <th className="py-2">Chest</th>
                  <th className="py-2">Shoulder</th>
                  <th className="py-2">Length</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-[var(--text)]">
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
