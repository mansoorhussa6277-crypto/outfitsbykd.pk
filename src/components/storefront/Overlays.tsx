import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, Minus, Plus, Search, ShoppingBag, Tag, Trash2, X } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { apiFetch } from '../../utils/api';
import { formatMoney } from '../../utils/format';
import {
  Button,
  Drawer,
  ProductImage,
  isBagKeyword,
  isFootwearImageUrl,
  isFootwearKeyword,
  isKnownTransparentCutoutUrl,
  isWhiteStudioGarmentImageUrl,
  resolveCleanProductImageUrl,
} from '../ui/DesignSystem';
import { DetailDrawerShell } from '../showcase/DetailDrawerShell';
import { ZoomableFrontImage } from '../showcase/ZoomableFrontImage';
import { ShopifyCheckoutModal, type ExpressCheckoutItem } from '../showcase/ShopifyCheckoutModal';
import {
  BagDropAnimationOverlay,
  getBagDropTier,
  prefersReducedMotionNow,
  type BagDropSnapshot,
} from '../showcase/BagDropAnimationOverlay';
import type { Product } from '../../types/store';

export function PredictiveSearchOverlay() {
  const { searchOpen, setSearchOpen, navigate, currency, t } = useStore();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ products: Product[]; collections: any[]; articles: any[] }>({
    products: [],
    collections: [],
    articles: [],
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!searchOpen) return;
    const handle = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await apiFetch<any>(`/api/search?q=${encodeURIComponent(query.trim())}`);
        setResults({
          products: Array.isArray(res?.products) ? res.products : [],
          collections: Array.isArray(res?.collections) ? res.collections : [],
          articles: Array.isArray(res?.articles) ? res.articles : [],
        });
      } catch {
        // ignore
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => clearTimeout(handle);
  }, [query, searchOpen]);

  if (!searchOpen) return null;

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchOpen(false);
    navigate(`/search?q=${encodeURIComponent(query.trim())}`);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/35 md:backdrop-blur-[2px] flex items-start justify-center pt-16 px-4" role="dialog" aria-modal="true">
      <div className="fixed inset-0" onClick={() => setSearchOpen(false)} />
      <div className="relative z-10 w-full max-w-2xl rounded-2xl bg-white border border-[#E8E8E8] text-[#1F2937] shadow-xl overflow-hidden">
        <form onSubmit={submitSearch} className="flex items-center gap-3 border-b border-[#E8E8E8] px-5 py-3.5">
          <Search className="h-5 w-5 text-[#1F2937] shrink-0" strokeWidth={1.75} />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="flex-1 bg-transparent text-sm text-[#1F2937] placeholder:text-[#9CA3AF] focus:outline-none"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} className="text-xs text-[#6B7280] hover:text-[#1F2937] cursor-pointer">
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={() => setSearchOpen(false)}
            aria-label="Close search"
            className="rounded-lg p-1.5 text-[#6B7280] hover:bg-[#F7F7F8] hover:text-[#1F2937] cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </form>

        <div className="max-h-[65vh] overflow-y-auto p-5 space-y-6">
          {loading ? (
            <p className="text-xs text-[#6B7280]">Searching catalog...</p>
          ) : results.products.length === 0 && results.collections.length === 0 ? (
            <div className="py-6 text-center space-y-3">
              <p className="text-sm text-[#6B7280]">No matching items found for "{query}".</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {['Kurta', 'Linen', 'Chappal', 'Shawl'].map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => setQuery(term)}
                    className="rounded-lg px-3 py-1.5 border border-[#E8E8E8] bg-[#F7F7F8] text-xs font-medium text-[#1F2937] hover:border-[#1F2937] cursor-pointer"
                  >
                    Try "{term}"
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {results.collections.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6B7280] mb-2">Collections</p>
                  <div className="flex flex-wrap gap-2">
                    {results.collections.slice(0, 4).map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSearchOpen(false);
                          navigate(`/collection/${encodeURIComponent(c.slug)}`);
                        }}
                        className="rounded-lg px-3 py-1.5 border border-[#E8E8E8] bg-[#F7F7F8] text-xs font-medium text-[#1F2937] hover:border-[#1F2937] cursor-pointer"
                      >
                        {c.title}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {results.products.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6B7280] mb-3">Products</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {results.products.slice(0, 6).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setSearchOpen(false);
                          navigate(`/product/${encodeURIComponent(p.slug)}`);
                        }}
                        className="flex items-center gap-3 rounded-xl p-2 border border-[#E8E8E8] bg-white hover:border-[#1F2937] hover:bg-[#F7F7F8] text-left cursor-pointer transition-colors"
                      >
                        <ProductImage src={p.images[0]?.url} alt={p.title} className="h-14 w-14 rounded-lg shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[#1F2937] truncate">{p.title}</p>
                          <p className="text-xs font-semibold text-[#6B7280] tabular-nums">{formatMoney(p.variants[0]?.price || 0, currency)}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {results.articles.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6B7280] mb-2">Journal</p>
                  <div className="space-y-1.5">
                    {results.articles.slice(0, 2).map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => {
                          setSearchOpen(false);
                          navigate(`/blog/${a.slug}`);
                        }}
                        className="block text-sm text-[#1F2937] hover:underline cursor-pointer"
                      >
                        {a.title}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="border-t border-[#E8E8E8] bg-[#F7F7F8] px-5 py-3 flex justify-between items-center text-xs">
          <span className="text-[#6B7280]">Press Enter for full filtered results</span>
          <button type="button" onClick={submitSearch} className="font-semibold text-[#1F2937] hover:underline cursor-pointer">
            View all results →
          </button>
        </div>
      </div>
    </div>
  );
}

export function CartSideDrawer() {
  const {
    cart,
    cartSubtotal,
    cartDrawerOpen,
    setCartDrawerOpen,
    updateCartQuantity,
    removeFromCart,
    cartNote,
    setCartNote,
    appliedDiscountCode,
    setAppliedDiscountCode,
    settings,
    currency,
    navigate,
    addToCart,
    showToast,
    t,
  } = useStore();

  const [codeInput, setCodeInput] = useState(appliedDiscountCode);
  const [discountInfo, setDiscountInfo] = useState<{ discountAmount: number; message: string } | null>(null);
  const [upsellProducts, setUpsellProducts] = useState<Product[]>([]);

  useEffect(() => {
    if (!cartDrawerOpen) return;
    apiFetch<{ products: Product[] }>('/api/collections/all?limit=6')
      .then((res) => {
        const inCartIds = new Set(cart.map((c) => c.product_id));
        setUpsellProducts((res.products || []).filter((p) => !inCartIds.has(p.id)).slice(0, 2));
      })
      .catch(() => {});
  }, [cartDrawerOpen, cart]);

  const freeThreshold = settings?.free_shipping_threshold ?? 5000;
  const remainingForFree = Math.max(0, freeThreshold - cartSubtotal);
  const progressPct = Math.min(100, Math.round((cartSubtotal / Math.max(1, freeThreshold)) * 100));

  const applyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<any>('/api/discounts/validate', {
        method: 'POST',
        body: JSON.stringify({
          code: codeInput,
          items: cart.map((i) => ({ variant_id: i.variant_id, quantity: i.quantity })),
        }),
      });
      setAppliedDiscountCode(res.code);
      setDiscountInfo({ discountAmount: res.discountAmount, message: res.message });
      showToast(res.message, 'success');
    } catch (err: any) {
      setDiscountInfo(null);
      showToast(err.message, 'error');
    }
  };

  return (
    <Drawer open={cartDrawerOpen} onClose={() => setCartDrawerOpen(false)} title={`${t('bagTitle')} (${cart.reduce((s, i) => s + i.quantity, 0)})`}>
      <div className="flex flex-col h-full">
        {/* Free Shipping Progress Bar */}
        <div className="border-b border-[#E8E8E8] bg-[#F7F7F8] px-6 py-3.5">
          <p className="text-xs font-medium text-[#1F2937]">
            {remainingForFree === 0
              ? 'Complimentary express delivery across Pakistan unlocked.'
              : `Add ${formatMoney(remainingForFree, currency)} more for complimentary delivery`}
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
            <div
              className="h-full w-full rounded-full bg-[#1F2937] origin-left transition-transform duration-300"
              style={{ transform: `scaleX(${progressPct / 100})` }}
            />
          </div>
        </div>

        {cart.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
            <ShoppingBag className="h-10 w-10 text-[#9CA3AF]" strokeWidth={1.5} />
            <div className="space-y-1">
              <p className="text-lg font-semibold text-[#1F2937]">Your bag is empty</p>
              <p className="text-xs text-[#6B7280]">Explore tailored cotton kurtas, linen overshirts, and leather footwear.</p>
            </div>
            <Button
              onClick={() => {
                setCartDrawerOpen(false);
                navigate('/shop');
              }}
            >
              {t('continueShopping')}
            </Button>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
              {cart.map((item) => (
                <div key={item.variant_id} className="flex gap-4 pb-4 border-b border-[#E8E8E8]">
                  <ProductImage src={item.image} alt={item.title} className="h-20 w-20 rounded-lg border border-[#E8E8E8] shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCartDrawerOpen(false);
                          navigate(`/product/${encodeURIComponent(item.slug)}`);
                        }}
                        className="text-sm font-medium text-[#1F2937] text-left hover:underline truncate cursor-pointer"
                      >
                        {item.title}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeFromCart(item.variant_id)}
                        aria-label="Remove item"
                        className="text-[#6B7280] hover:text-[#DC2626] p-1 cursor-pointer transition-colors"
                      >
                        <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                      </button>
                    </div>
                    {item.variant_title && <p className="text-xs text-[#6B7280] mt-0.5">{item.variant_title}</p>}
                    <div className="mt-2 flex items-center justify-between">
                      <div className="inline-flex items-center rounded-lg border border-[#E8E8E8] bg-[#F7F7F8]">
                        <button
                          type="button"
                          onClick={() => updateCartQuantity(item.variant_id, item.quantity - 1)}
                          aria-label="Decrease quantity"
                          className="p-1.5 text-[#6B7280] hover:text-[#1F2937] cursor-pointer"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="px-2.5 text-xs font-medium tabular-nums text-[#1F2937]">{item.quantity}</span>
                        <button
                          type="button"
                          onClick={() => updateCartQuantity(item.variant_id, item.quantity + 1)}
                          aria-label="Increase quantity"
                          className="p-1.5 text-[#6B7280] hover:text-[#1F2937] cursor-pointer"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                      <span className="text-sm font-semibold tabular-nums text-[#1F2937]">
                        {formatMoney(item.price * item.quantity, currency)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}

              {/* Discount Code Input */}
              <form onSubmit={applyCode} className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="h-3.5 w-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                    placeholder="Promo code (e.g. WELCOME10)"
                    className="w-full rounded-lg border border-[#E8E8E8] bg-white pl-8 pr-3 py-2 text-xs text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none"
                  />
                </div>
                <Button type="submit" variant="outline" size="sm">
                  Apply
                </Button>
              </form>
              {discountInfo && <p className="text-xs text-[#15803D] font-medium">{discountInfo.message}</p>}

              {/* Order Note */}
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">Delivery / Gift Note</label>
                <textarea
                  rows={2}
                  value={cartNote}
                  onChange={(e) => setCartNote(e.target.value)}
                  placeholder="Optional tailoring or courier instructions..."
                  className="w-full rounded-lg border border-[#E8E8E8] bg-white px-3 py-2 text-xs text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none"
                />
              </div>

              {/* Upsell Suggestions */}
              {upsellProducts.length > 0 && (
                <div className="pt-3 border-t border-[#E8E8E8]">
                  <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[#6B7280] mb-3">Complete the Look</p>
                  <div className="space-y-2.5">
                    {upsellProducts.map((up) => {
                      const v = up.variants.find((vr) => vr.stock_quantity > 0) || up.variants[0];
                      if (!v) return null;
                      return (
                        <div key={up.id} className="flex items-center justify-between gap-3 rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-2.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <ProductImage src={up.images[0]?.url} alt={up.title} className="h-12 w-12 rounded-lg shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-[#1F2937] truncate">{up.title}</p>
                              <p className="text-xs text-[#6B7280] tabular-nums">{formatMoney(v.price, currency)}</p>
                            </div>
                          </div>
                          <Button size="sm" variant="outline" onClick={() => addToCart(up, v, 1, false)}>
                            Add
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Footer Totals */}
            <div className="border-t border-[#E8E8E8] bg-[#F7F7F8] p-6 space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-[#6B7280]">{t('subtotal')}</span>
                <span className="font-semibold tabular-nums text-[#1F2937]">{formatMoney(cartSubtotal, currency)}</span>
              </div>
              {discountInfo && discountInfo.discountAmount > 0 && (
                <div className="flex items-center justify-between text-xs text-[#15803D] font-medium">
                  <span>Discount ({appliedDiscountCode})</span>
                  <span className="tabular-nums">-{formatMoney(discountInfo.discountAmount, currency)}</span>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <Button
                  variant="outline"
                  onClick={() => {
                    setCartDrawerOpen(false);
                    navigate('/cart');
                  }}
                >
                  View Bag
                </Button>
                <Button
                  onClick={() => {
                    setCartDrawerOpen(false);
                    navigate('/checkout');
                  }}
                >
                  {t('checkout')}
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </Drawer>
  );
}

const QUICKVIEW_COLOR_MAP: Record<string, string> = {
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
  Obsidian: '#1F2937',
  Crimson: '#B91C1C',
  Cobalt: '#1D4ED8',
  Terracotta: '#C2410C',
  Sage: '#6B8E78',
};

const QUICKVIEW_ITEM_SHADOW =
  'drop-shadow(8px 14px 20px rgba(0, 0, 0, 0.16)) drop-shadow(3px 6px 9px rgba(0, 0, 0, 0.10))';

export function QuickViewModal() {
  const {
    quickViewProduct,
    setQuickViewProduct,
    addToCart,
    currency,
    navigate,
    settings,
    showToast,
    guestSessionId,
  } = useStore();
  const [selectedOpt1, setSelectedOpt1] = useState<string>('');
  const [selectedOpt2, setSelectedOpt2] = useState<string>('');
  const [opt1Prompt, setOpt1Prompt] = useState(false);
  const [opt2Prompt, setOpt2Prompt] = useState(false);
  const [checkoutItem, setCheckoutItem] = useState<ExpressCheckoutItem | null>(null);
  const [bagSnapshot, setBagSnapshot] = useState<BagDropSnapshot | null>(null);
  const viewerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!quickViewProduct) return;
    setSelectedOpt1('');
    setSelectedOpt2('');
    setOpt1Prompt(false);
    setOpt2Prompt(false);
  }, [quickViewProduct]);

  const openWhatsappTab = (url: string) => {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const validateQuickViewOptions = () => {
    const opts = Array.isArray(quickViewProduct?.options) ? quickViewProduct.options : [];
    const need1 = Boolean(opts[0]?.values?.length && !selectedOpt1);
    const need2 = Boolean(opts[1]?.values?.length && !selectedOpt2);
    setOpt1Prompt(need1);
    setOpt2Prompt(need2);
    if (need1 || need2) {
      const missing: string[] = [];
      if (need1) missing.push(String(opts[0].name || 'option').toLowerCase());
      if (need2) missing.push(String(opts[1].name || 'option').toLowerCase());
      showToast(`Please select ${missing.join(' and ')} first`, 'error');
      return false;
    }
    return true;
  };

  const activeVariant = useMemo(() => {
    if (!quickViewProduct) return null;
    const variants = Array.isArray(quickViewProduct.variants) ? quickViewProduct.variants : [];
    const options = Array.isArray(quickViewProduct.options) ? quickViewProduct.options : [];
    return (
      variants.find(
        (v) =>
          (!options[0] || v.option1 === selectedOpt1) &&
          (!options[1] || v.option2 === selectedOpt2)
      ) || variants[0] || null
    );
  }, [quickViewProduct, selectedOpt1, selectedOpt2]);

  const firstValidImageUrl =
    (Array.isArray(quickViewProduct?.images) ? quickViewProduct.images : []).find((img) => Boolean(img?.url && String(img.url).trim()))?.url || '';
  const cleanImageUrl = resolveCleanProductImageUrl(firstValidImageUrl);
  const isFootwearItem =
    isFootwearKeyword(quickViewProduct?.product_type) ||
    isFootwearKeyword(quickViewProduct?.title) ||
    isFootwearImageUrl(cleanImageUrl);
  const isBagItem =
    isBagKeyword(quickViewProduct?.product_type) ||
    isBagKeyword(quickViewProduct?.title);
  const price = Number(activeVariant?.price ?? 0);
  const compareAt = activeVariant?.compare_at_price != null ? Number(activeVariant.compare_at_price) : null;
  const hasSale = Boolean(compareAt && compareAt > price);
  const inStock = activeVariant
    ? Number(activeVariant.stock_quantity ?? 0) > 0 || Boolean(activeVariant.allow_backorder)
    : false;
  const safeOptions = Array.isArray(quickViewProduct?.options) ? quickViewProduct.options : [];
  const opt1 = safeOptions[0];
  const opt2 = safeOptions[1];
  const variantLabel = [selectedOpt1, selectedOpt2].filter(Boolean).join(' / ');
  const whatsappNumber = (settings?.whatsapp_number || '923709317114').replace(/[^0-9]/g, '') || '923709317114';
  const whatsappUrl = quickViewProduct
    ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
        `Assalam-o-Alaikum Outfits By KD, I would like to order "${quickViewProduct.title}"${
          variantLabel ? ` (${variantLabel})` : ''
        } — ${formatMoney(price, currency)}.`
      )}`
    : '#';

  const handleShopNow = () => {
    if (!quickViewProduct || !activeVariant || !inStock || bagSnapshot) return;
    if (!validateQuickViewOptions()) return;
    const nextItem: ExpressCheckoutItem = {
      product_id: quickViewProduct.id,
      variant_id: activeVariant.id,
      title: quickViewProduct.title,
      variant_title: variantLabel || 'Standard',
      sku: activeVariant.sku || `KD-${quickViewProduct.id}`,
      price,
      quantity: 1,
      image: cleanImageUrl,
      weight: Number(activeVariant.weight || 0.6),
    };
    const isCutout = isKnownTransparentCutoutUrl(cleanImageUrl);
    const useMultiply =
      isFootwearItem ||
      isBagItem ||
      quickViewProduct.image_fit === 'contain' ||
      isWhiteStudioGarmentImageUrl(cleanImageUrl) ||
      isCutout;
    const rect = viewerRef.current?.getBoundingClientRect();
    const startRect = rect && rect.width > 0 && rect.height > 0
      ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
      : { left: window.innerWidth / 2 - 130, top: 160, width: 260, height: 300 };
    const pSnap = quickViewProduct;
    const vSnap = activeVariant;
    setQuickViewProduct(null);
    setBagSnapshot({
      runId: Date.now(),
      imageUrl: cleanImageUrl,
      startRect,
      tier: getBagDropTier(),
      reducedMotion: prefersReducedMotionNow(),
      dropShadow: isCutout ? QUICKVIEW_ITEM_SHADOW : undefined,
      imgFitClass: useMultiply ? 'object-contain' : 'object-cover object-top',
      imgExtraClass: useMultiply ? 'mix-blend-multiply' : 'rounded-xl',
      cardFrameClass: useMultiply ? '' : 'overflow-hidden rounded-xl bg-transparent',
      onCommit: () => {
        Promise.resolve(addToCart(pSnap, vSnap, 1, false)).catch(() => {});
      },
      onComplete: () => {
        setBagSnapshot(null);
        setCheckoutItem(nextItem);
      },
    });
  };

  const handleAddToCartOnly = async () => {
    if (!quickViewProduct || !activeVariant || !inStock) return;
    if (!validateQuickViewOptions()) return;
    await addToCart(quickViewProduct, activeVariant, 1, false);
    apiFetch('/api/cart/sync', {
      method: 'POST',
      body: JSON.stringify({
        session_id: guestSessionId || `guest_${Date.now()}`,
        subtotal: price,
        items: [
          {
            title: quickViewProduct.title,
            variant_title: variantLabel,
            price,
            quantity: 1,
            image: cleanImageUrl,
          },
        ],
      }),
    }).catch(() => {});
    showToast(`${quickViewProduct.title} added to cart`, 'success');
    setQuickViewProduct(null);
  };

  return (
    <>
      <DetailDrawerShell
        open={Boolean(quickViewProduct)}
        onClose={() => setQuickViewProduct(null)}
        eyebrow={
          quickViewProduct?.product_type
            ? `${quickViewProduct.product_type} Details`
            : 'Atelier Piece Details'
        }
        title={quickViewProduct?.title || ''}
      >
        {quickViewProduct && (
          <>
            {/* Front-only zoomable studio view blended seamlessly without white box */}
            <div ref={viewerRef}>
              <ZoomableFrontImage
                src={cleanImageUrl}
                alt={quickViewProduct.title}
                shadowFilter={isKnownTransparentCutoutUrl(cleanImageUrl) ? QUICKVIEW_ITEM_SHADOW : 'none'}
                surfaceClassName="border-0 bg-transparent"
                paddingClassName={isFootwearItem || isBagItem ? 'p-6 sm:p-8' : 'px-4 py-4'}
                imgClassName={
                  isFootwearItem ||
                  isBagItem ||
                  quickViewProduct.image_fit === 'contain' ||
                  isWhiteStudioGarmentImageUrl(cleanImageUrl) ||
                  isKnownTransparentCutoutUrl(cleanImageUrl)
                    ? 'mix-blend-multiply'
                    : ''
                }
                containerClassName="h-[260px] sm:h-[300px] max-w-[400px]"
              />
            </div>

            {/* Price */}
            <div className="flex items-baseline justify-between gap-4 border-b border-[#E8E8E8] pb-4">
              <div className="flex items-baseline gap-3 tabular-nums">
                <span className="text-2xl font-semibold text-[#1F2937]">
                  {formatMoney(price, currency)}
                </span>
                {hasSale && (
                  <span className="text-sm text-[#6B7280] line-through">
                    {formatMoney(compareAt!, currency)}
                  </span>
                )}
              </div>
              {!inStock && (
                <span className="text-xs font-semibold uppercase tracking-wider text-[#DC2626]">
                  Sold Out
                </span>
              )}
            </div>

            {/* Sizes / Options */}
            {(opt1 || opt2) && (
              <div className="space-y-4">
                {opt1 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="uppercase tracking-[0.14em] text-[#6B7280]">
                        Select {opt1.name} {selectedOpt1 ? `· ${selectedOpt1}` : ''}
                      </span>
                      {opt1Prompt && (
                        <span className="text-[#DC2626] font-medium">Please select {opt1.name.toLowerCase()}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {opt1.values.map((val) => {
                        const active = selectedOpt1 === val;
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() => {
                              setSelectedOpt1(val);
                              setOpt1Prompt(false);
                            }}
                            className={`min-w-[48px] min-h-[42px] rounded-lg px-3.5 py-2 text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              active
                                ? 'border-[#1F2937] bg-[#1F2937] text-white'
                                : opt1Prompt
                                ? 'border-[#DC2626] bg-white text-[#1F2937]'
                                : 'border-[#E8E8E8] bg-white text-[#1F2937] hover:border-[#1F2937]'
                            }`}
                          >
                            {val}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {opt2 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="uppercase tracking-[0.14em] text-[#6B7280]">
                        Select {opt2.name} {selectedOpt2 ? `· ${selectedOpt2}` : ''}
                      </span>
                      {opt2Prompt && (
                        <span className="text-[#DC2626] font-medium">Please select {opt2.name.toLowerCase()}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {opt2.values.map((val) => {
                        const active = selectedOpt2 === val;
                        const swatch = QUICKVIEW_COLOR_MAP[val] || '#D4D4D8';
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() => {
                              setSelectedOpt2(val);
                              setOpt2Prompt(false);
                            }}
                            className={`inline-flex items-center gap-2 min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors cursor-pointer ${
                              active
                                ? 'border-[#1F2937] bg-[#F3F4F6] text-[#1F2937] font-semibold'
                                : opt2Prompt
                                ? 'border-[#DC2626] bg-white text-[#1F2937]'
                                : 'border-[#E8E8E8] bg-white text-[#1F2937] hover:border-[#1F2937]'
                            }`}
                          >
                            <span
                              className="h-3.5 w-3.5 rounded-sm border border-[#D1D5DB] shrink-0"
                              style={{ backgroundColor: swatch }}
                            />
                            <span>{val}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Direct Action Buttons: Shop Now + Add to Cart, WhatsApp underneath */}
            <div className="border-t border-[#E8E8E8] pt-4 space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={!activeVariant || !inStock || Boolean(bagSnapshot)}
                  onClick={handleShopNow}
                  className="w-full min-h-[46px] rounded-lg border border-[#1F2937] bg-[#1F2937] px-3 py-3 text-[11px] sm:text-xs font-semibold uppercase tracking-[0.12em] text-white hover:bg-[#374151] hover:border-[#374151] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {!inStock ? 'Sold Out' : bagSnapshot ? 'Packing...' : 'Shop Now'}
                </button>

                <button
                  type="button"
                  disabled={!activeVariant || !inStock}
                  onClick={handleAddToCartOnly}
                  className="w-full min-h-[46px] rounded-lg inline-flex items-center justify-center gap-1.5 border border-[#1F2937] bg-white px-3 py-3 text-[11px] sm:text-xs font-semibold uppercase tracking-[0.12em] text-[#1F2937] hover:bg-[#F7F7F8] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                  <span>Add to Cart</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (!validateQuickViewOptions()) return;
                  openWhatsappTab(whatsappUrl);
                }}
                className="w-full min-h-[46px] rounded-lg inline-flex items-center justify-center gap-2 border border-[#E8E8E8] bg-white px-6 py-3 text-xs font-semibold uppercase tracking-[0.14em] text-[#1F2937] hover:bg-[#F7F7F8] hover:border-[#D1D5DB] transition-colors cursor-pointer"
              >
                <MessageCircle className="h-4 w-4 text-[#15803D]" />
                <span>Order on WhatsApp</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const targetSlug = quickViewProduct.slug;
                  setQuickViewProduct(null);
                  navigate(`/product/${encodeURIComponent(targetSlug)}`);
                }}
                className="w-full pt-1 text-center text-[11px] font-medium text-[#6B7280] hover:text-[#1F2937] underline underline-offset-4 cursor-pointer"
              >
                View full product page →
              </button>
            </div>
          </>
        )}
      </DetailDrawerShell>

      <BagDropAnimationOverlay snapshot={bagSnapshot} />

      {/* In-Page Shopify-Style Checkout */}
      <ShopifyCheckoutModal
        open={Boolean(checkoutItem)}
        item={checkoutItem}
        onClose={() => setCheckoutItem(null)}
      />
    </>
  );
}
