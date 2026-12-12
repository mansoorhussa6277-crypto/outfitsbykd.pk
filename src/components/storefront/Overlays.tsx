import React, { useEffect, useMemo, useState } from 'react';
import { Minus, Plus, Search, ShoppingBag, Tag, Trash2, X } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { apiFetch } from '../../utils/api';
import { formatMoney } from '../../utils/format';
import { Button, Drawer, Modal, ProductImage, RatingStars } from '../ui/DesignSystem';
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
    <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex items-start justify-center pt-16 px-4" role="dialog" aria-modal="true">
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
                          navigate(`/collections/${c.slug}`);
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
                          navigate(`/products/${p.slug}`);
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
            <div className="h-full rounded-full bg-[#1F2937] transition-all duration-300" style={{ width: `${progressPct}%` }} />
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
                navigate('/collections/all');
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
                          navigate(`/products/${item.slug}`);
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

export function QuickViewModal() {
  const { quickViewProduct, setQuickViewProduct, addToCart, currency, navigate, t } = useStore();
  const [selectedOpt1, setSelectedOpt1] = useState<string>('');
  const [selectedOpt2, setSelectedOpt2] = useState<string>('');

  useEffect(() => {
    if (!quickViewProduct) return;
    const firstAvail = quickViewProduct.variants.find((v) => v.stock_quantity > 0) || quickViewProduct.variants[0];
    setSelectedOpt1(firstAvail?.option1 || quickViewProduct.options[0]?.values[0] || '');
    setSelectedOpt2(firstAvail?.option2 || quickViewProduct.options[1]?.values[0] || '');
  }, [quickViewProduct]);

  const activeVariant = useMemo(() => {
    if (!quickViewProduct) return null;
    return (
      quickViewProduct.variants.find(
        (v) =>
          (!quickViewProduct.options[0] || v.option1 === selectedOpt1) &&
          (!quickViewProduct.options[1] || v.option2 === selectedOpt2)
      ) || quickViewProduct.variants[0]
    );
  }, [quickViewProduct, selectedOpt1, selectedOpt2]);

  if (!quickViewProduct) return null;

  const opt1 = quickViewProduct.options[0];
  const opt2 = quickViewProduct.options[1];
  const inStock = activeVariant ? activeVariant.stock_quantity > 0 || activeVariant.allow_backorder : false;

  return (
    <Modal open={Boolean(quickViewProduct)} onClose={() => setQuickViewProduct(null)} title="Quick View" maxWidth="max-w-3xl">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="aspect-[3/4] overflow-hidden rounded-xl border border-[#E8E8E8] bg-[#F7F7F8]">
          <ProductImage
            src={quickViewProduct.images[0]?.url}
            alt={quickViewProduct.title}
            fit={quickViewProduct.image_fit === 'contain' ? 'contain' : 'cover'}
            objectPosition={`${quickViewProduct.images[0]?.focal_x ?? 50}% ${quickViewProduct.images[0]?.focal_y ?? 0}%`}
            className="h-full w-full"
          />
        </div>
        <div className="flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <p className="text-xs uppercase tracking-[0.12em] text-[#6B7280]">{quickViewProduct.vendor}</p>
            <h3 className="text-2xl font-semibold text-[#1F2937]">{quickViewProduct.title}</h3>
            <RatingStars rating={quickViewProduct.avg_rating || 0} count={quickViewProduct.review_count} />
            <div className="flex items-baseline gap-2 tabular-nums">
              <span className="text-lg font-semibold text-[#1F2937]">
                {formatMoney(activeVariant?.price ?? 0, currency)}
              </span>
              {Boolean(activeVariant?.compare_at_price && activeVariant.compare_at_price > activeVariant.price) && (
                <span className="text-sm text-[#6B7280] line-through">
                  {formatMoney(activeVariant!.compare_at_price!, currency)}
                </span>
              )}
            </div>
            <p className="text-sm text-[#6B7280] line-clamp-3">{quickViewProduct.description}</p>

            {opt1 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[#6B7280]">{opt1.name}: <span className="text-[#1F2937]">{selectedOpt1}</span></p>
                <div className="flex flex-wrap gap-2">
                  {opt1.values.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setSelectedOpt1(val)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium border cursor-pointer transition-colors ${
                        selectedOpt1 === val ? 'border-[#1F2937] bg-[#1F2937] text-white' : 'border-[#E8E8E8] bg-white text-[#1F2937] hover:bg-[#F7F7F8]'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {opt2 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[#6B7280]">{opt2.name}: <span className="text-[#1F2937]">{selectedOpt2}</span></p>
                <div className="flex flex-wrap gap-2">
                  {opt2.values.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setSelectedOpt2(val)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium border cursor-pointer transition-colors ${
                        selectedOpt2 === val ? 'border-[#1F2937] bg-[#1F2937] text-white' : 'border-[#E8E8E8] bg-white text-[#1F2937] hover:bg-[#F7F7F8]'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2 pt-2">
            <Button
              className="w-full"
              disabled={!activeVariant || !inStock}
              onClick={() => {
                if (!activeVariant) return;
                addToCart(quickViewProduct, activeVariant, 1, true);
                setQuickViewProduct(null);
              }}
            >
              {inStock ? t('addToBag') : t('soldOut')}
            </Button>
            <button
              type="button"
              onClick={() => {
                const slug = quickViewProduct.slug;
                setQuickViewProduct(null);
                navigate(`/products/${slug}`);
              }}
              className="w-full py-2 text-xs font-medium text-[#6B7280] hover:text-[#1F2937] underline underline-offset-4 cursor-pointer"
            >
              View full garment specifications →
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
