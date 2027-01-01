import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, CreditCard, Lock, MessageCircle, Minus, Plus, ShoppingBag, Tag, Trash2, Truck, Wallet, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { apiFetch } from '../utils/api';
import { formatMoney, trackAnalyticsEvent } from '../utils/format';
import { getReturnDays, getReturnPolicyStatement } from '../utils/returnPolicy';
import { canPayOrderNow, getPaymentStatusMeta, isValidPkMobile, normalizePkMobile, saveOrderPaymentToken } from '../utils/paymentHelpers';
import { Badge, Button, Input, ProductImage } from '../components/ui/DesignSystem';
import { readSavedCustomerDetails, writeSavedCustomerDetails } from '../components/showcase/ShopifyCheckoutModal';
import { markReturningOrderPopupHandled, saveRecentCustomerOrder } from '../utils/recentOrder';
import { OrderDetailsModal } from '../components/storefront/OrderDetailsModal';
import type { CustomerAddress } from '../types/store';

export function CartPage() {
  const {
    cart,
    cartSubtotal,
    updateCartQuantity,
    removeFromCart,
    cartNote,
    setCartNote,
    appliedDiscountCode,
    setAppliedDiscountCode,
    settings,
    currency,
    navigate,
    showToast,
    t,
  } = useStore();

  const [code, setCode] = useState(appliedDiscountCode);
  const [discountAmount, setDiscountAmount] = useState(0);

  const freeThreshold = settings?.free_shipping_threshold ?? 5000;
  const remaining = Math.max(0, freeThreshold - cartSubtotal);

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<any>('/api/discounts/validate', {
        method: 'POST',
        body: JSON.stringify({ code, items: cart.map((i) => ({ variant_id: i.variant_id, quantity: i.quantity })) }),
      });
      setAppliedDiscountCode(res.code);
      setDiscountAmount(res.discountAmount || 0);
      showToast(res.message, 'success');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  if (cart.length === 0) {
    return (
      <div className="w-full bg-[var(--ivory)]">
        <div className="mx-auto max-w-xl px-4 store-section text-center space-y-4">
          <ShoppingBag className="h-12 w-12 mx-auto text-[var(--text-muted)]" />
          <h1 className="text-3xl font-semibold text-[var(--text)]">Your Shopping Bag is Empty</h1>
          <p className="text-sm text-[var(--text-muted)]">Explore our tailored cotton kurtas, linen overshirts, and footwear.</p>
          <Button onClick={() => navigate('/shop')}>{t('continueShopping')}</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full bg-[var(--ivory)]">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 store-section space-y-8">
        <h1 className="text-3xl font-semibold text-[var(--text)]">Shopping Bag</h1>

        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] px-5 py-3.5 text-xs font-medium text-[var(--text)]">
          {remaining === 0
            ? 'Complimentary express delivery across Pakistan unlocked.'
            : `Add ${formatMoney(remaining, currency)} more to unlock free nationwide shipping.`}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-8 divide-y divide-[var(--border)] border-y border-[var(--border)]">
            {cart.map((item) => (
              <div key={item.variant_id} className="py-5 flex gap-5 items-center">
                <ProductImage src={item.image} alt={item.title} className="h-24 w-24 rounded-[var(--radius)] border border-[var(--border)] shrink-0" />
                <div className="flex-1 min-w-0 space-y-1">
                  <button
                    type="button"
                    onClick={() => navigate(`/product/${encodeURIComponent(item.slug)}`)}
                    className="font-semibold text-base text-[var(--text)] hover:text-[var(--text-muted)] text-left cursor-pointer"
                  >
                    {item.title}
                  </button>
                  <p className="text-xs text-[var(--text-muted)]">{item.variant_title} · SKU {item.sku}</p>
                  <p className="text-sm font-bold text-[var(--text)] tabular-nums">{formatMoney(item.price, currency)}</p>
                </div>
                <div className="flex items-center gap-4">
                  <div className="inline-flex items-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)]">
                    <button
                      type="button"
                      onClick={() => updateCartQuantity(item.variant_id, item.quantity - 1)}
                      className="p-2 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="px-3 text-xs font-medium text-[var(--text)] tabular-nums">{item.quantity}</span>
                    <button
                      type="button"
                      onClick={() => updateCartQuantity(item.variant_id, item.quantity + 1)}
                      className="p-2 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <span className="w-24 text-right font-bold text-[var(--text)] tabular-nums text-sm">
                    {formatMoney(item.price * item.quantity, currency)}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeFromCart(item.variant_id)}
                    aria-label="Remove"
                    className="p-2 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="lg:col-span-4 store-card p-6 space-y-5">
            <h2 className="text-xl font-semibold text-[var(--text)]">Order Summary</h2>
            <form onSubmit={handleApply} className="flex gap-2">
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="Discount or Gift Card"
                className="flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] text-[var(--text)] placeholder:text-[var(--text-muted)] px-3 py-2 text-xs focus:border-[var(--dark)] focus:outline-none"
              />
              <Button type="submit" size="sm" variant="outline">
                Apply
              </Button>
            </form>
            <div>
              <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">Order Note</label>
              <textarea
                rows={2}
                value={cartNote}
                onChange={(e) => setCartNote(e.target.value)}
                className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] text-[var(--text)] px-3 py-2 text-xs focus:border-[var(--dark)] focus:outline-none"
              />
            </div>
            <div className="space-y-2 border-t border-[var(--border)] pt-4 text-sm tabular-nums text-[var(--text)]">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">{t('subtotal')}</span>
                <span>{formatMoney(cartSubtotal, currency)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-[var(--text)] font-medium">
                  <span>{t('discount')}</span>
                  <span>-{formatMoney(discountAmount, currency)}</span>
                </div>
              )}
              <div className="flex justify-between text-xs text-[var(--text-muted)]">
                <span>Shipping</span>
                <span>Calculated at checkout</span>
              </div>
            </div>
            <Button className="w-full" size="lg" onClick={() => navigate('/checkout')}>
              {t('checkout')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function CheckoutPage({ onOrderComplete }: { onOrderComplete: (order: any) => void }) {
  const {
    cart,
    cartSubtotal,
    cartNote,
    appliedDiscountCode,
    setAppliedDiscountCode,
    shippingZones,
    customer,
    guestSessionId,
    settings,
    currency,
    clearCart,
    refreshBootstrap,
    navigate,
    showToast,
  } = useStore();

  const [savedAddresses, setSavedAddresses] = useState<CustomerAddress[]>([]);
  const [email, setEmail] = useState(customer?.email || '');
  const [phone, setPhone] = useState(customer?.phone || '');
  const [name, setName] = useState(customer?.name || '');
  const [addressLine, setAddressLine] = useState('');
  const [city, setCity] = useState('Lahore');
  const [province, setProvince] = useState('Punjab');
  const [postalCode, setPostalCode] = useState('');
  const [saveDetails, setSaveDetails] = useState(true);
  const [paymentMethod, setPaymentMethod] = useState<'' | 'cod' | 'jazzcash' | 'easypaisa' | 'bank_transfer' | 'card'>('');
  const [notes, setNotes] = useState(cartNote);
  const [honeypot, setHoneypot] = useState('');

  const [promoCode, setPromoCode] = useState(appliedDiscountCode);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [freeShippingCode, setFreeShippingCode] = useState(false);
  const [useStoreCredit, setUseStoreCredit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmedPopupOrder, setConfirmedPopupOrder] = useState<any | null>(null);
  const [detailsModalOpen, setDetailsModalOpen] = useState(false);

  const idempotencyKeyRef = useRef<string>('');
  useEffect(() => {
    idempotencyKeyRef.current = `chk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }, [cart]);

  useEffect(() => {
    const saved = readSavedCustomerDetails();
    if (saved) {
      if (saved.name) setName((prev) => prev || saved.name);
      if (saved.phone) setPhone((prev) => prev || saved.phone);
      if (saved.email) setEmail((prev) => prev || saved.email);
      if (saved.address) setAddressLine((prev) => prev || saved.address);
      if (saved.city) setCity(saved.city);
      if (saved.province) setProvince(saved.province);
      if (saved.postalCode) setPostalCode((prev) => prev || saved.postalCode);
    }
  }, []);

  useEffect(() => {
    trackAnalyticsEvent('begin_checkout', {
      currency: 'PKR',
      value: cartSubtotal,
      items: cart.map((i) => ({ item_id: i.sku, item_name: i.title, price: i.price, quantity: i.quantity })),
    });
  }, [cart, cartSubtotal]);

  useEffect(() => {
    if (!customer) return;
    apiFetch<{ addresses: CustomerAddress[] }>('/api/account/dashboard')
      .then((res) => {
        setSavedAddresses(res.addresses || []);
        const def = res.addresses?.find((a) => a.is_default) || res.addresses?.[0];
        if (def) {
          setName(def.name);
          setPhone(def.phone);
          setAddressLine(def.address_line);
          setCity(def.city);
          setProvince(def.province);
          setPostalCode(def.postal_code);
        }
      })
      .catch(() => {});
  }, [customer]);

  const totalWeight = useMemo(() => cart.reduce((s, i) => s + (i.weight || 0.5) * i.quantity, 0), [cart]);
  const selectedZone = useMemo(
    () => shippingZones.find((z) => z.city === city) || shippingZones[shippingZones.length - 1],
    [city, shippingZones]
  );

  useEffect(() => {
    if (
      selectedZone &&
      selectedZone.province &&
      selectedZone.province !== 'All Provinces' &&
      selectedZone.province !== 'Pakistan'
    ) {
      setProvince(selectedZone.province);
    }
  }, [selectedZone]);

  const gatewayMode = settings?.gateway_mode || 'coming_soon';
  const gatewayStatus = settings?.gateway_status;
  const paymentOptions = useMemo(() => {
    const pm = settings?.payment_methods;
    const isGatewayActive = (id: 'jazzcash' | 'easypaisa' | 'card') => {
      if (gatewayMode === 'sandbox') return true;
      if (gatewayMode === 'live') {
        if (id === 'jazzcash') return Boolean(gatewayStatus?.jazzcashConfigured);
        if (id === 'easypaisa') return Boolean(gatewayStatus?.easypaisaConfigured);
        return false;
      }
      return false;
    };

    const opts = [
      {
        id: 'bank_transfer' as const,
        label: 'Bank Transfer (Bank Alfalah)',
        sub: 'Place order now and complete IBFT / Raast transfer with screenshot within 24 hours',
        enabled: pm?.bank_transfer ?? true,
        selectable: true,
        badge: 'Recommended',
      },
      {
        id: 'cod' as const,
        label: 'Cash on Delivery (COD)',
        sub: 'Confirm order immediately and pay in cash when your parcel arrives',
        enabled: pm?.cod ?? true,
        selectable: true,
        badge: '',
      },
      {
        id: 'jazzcash' as const,
        label: 'JazzCash Mobile Wallet',
        sub:
          gatewayMode === 'sandbox'
            ? 'Pay via JazzCash test sandbox checkout'
            : gatewayMode === 'live' && isGatewayActive('jazzcash')
            ? 'Instant checkout via JazzCash mobile account'
            : 'Online wallet gateway coming soon — use Bank Transfer or COD',
        enabled: pm?.jazzcash ?? true,
        selectable: isGatewayActive('jazzcash'),
        badge: gatewayMode === 'sandbox' ? 'Sandbox Test' : !isGatewayActive('jazzcash') ? 'Coming Soon' : '',
      },
      {
        id: 'easypaisa' as const,
        label: 'Easypaisa Wallet',
        sub:
          gatewayMode === 'sandbox'
            ? 'Pay via Easypaisa test sandbox checkout'
            : gatewayMode === 'live' && isGatewayActive('easypaisa')
            ? 'Instant checkout via Easypaisa account'
            : 'Online wallet gateway coming soon — use Bank Transfer or COD',
        enabled: pm?.easypaisa ?? true,
        selectable: isGatewayActive('easypaisa'),
        badge: gatewayMode === 'sandbox' ? 'Sandbox Test' : !isGatewayActive('easypaisa') ? 'Coming Soon' : '',
      },
      {
        id: 'card' as const,
        label: 'Debit / Credit Card',
        sub: gatewayMode === 'sandbox' ? 'Card sandbox checkout' : 'Card gateway coming soon',
        enabled: Boolean(pm?.card),
        selectable: isGatewayActive('card'),
        badge: gatewayMode === 'sandbox' ? 'Sandbox Test' : !isGatewayActive('card') ? 'Coming Soon' : '',
      },
    ];
    return opts.filter((o) => o.enabled);
  }, [settings?.payment_methods, gatewayMode, gatewayStatus]);

  useEffect(() => {
    if (!paymentMethod) return;
    const match = paymentOptions.find((o) => o.id === paymentMethod);
    if (!match || !match.selectable) {
      setPaymentMethod('');
    }
  }, [paymentOptions, paymentMethod]);

  const freeThreshold = selectedZone?.free_shipping_above ?? settings?.free_shipping_threshold ?? 5000;
  const computedShipping =
    freeShippingCode || cartSubtotal >= freeThreshold
      ? 0
      : (selectedZone?.base_rate ?? 250) + Math.floor(totalWeight) * (selectedZone?.rate_per_kg ?? 50);

  const taxTotal = Math.round((Math.max(0, cartSubtotal - discountAmount) * (settings?.tax_percent || 0)) / 100);
  const preCreditTotal = Math.max(0, cartSubtotal - discountAmount) + computedShipping + taxTotal;
  const availableCredit = Math.max(0, customer?.store_credit || 0);
  const appliedCredit = useStoreCredit && availableCredit > 0 ? Math.min(availableCredit, preCreditTotal) : 0;
  const grandTotal = Math.max(0, preCreditTotal - appliedCredit);

  // Validate pre-applied discount
  useEffect(() => {
    if (!appliedDiscountCode || cart.length === 0) return;
    apiFetch<any>('/api/discounts/validate', {
      method: 'POST',
      body: JSON.stringify({
        code: appliedDiscountCode,
        subtotal: cartSubtotal,
        city,
        email: email.trim(),
        phone: normalizePkMobile(phone),
        items: cart.map((i) => ({ variant_id: i.variant_id, quantity: i.quantity, price: i.price })),
      }),
    })
      .then((res) => {
        setDiscountAmount(res.freeShipping ? 0 : res.discountAmount || 0);
        setFreeShippingCode(Boolean(res.freeShipping));
      })
      .catch(() => {
        setDiscountAmount(0);
        setFreeShippingCode(false);
      });
  }, [appliedDiscountCode, cart, cartSubtotal, city, email, phone]);

  const captureAbandonedCart = () => {
    if (!email && !phone) return;
    apiFetch('/api/cart/sync', {
      method: 'POST',
      body: JSON.stringify({
        session_id: guestSessionId || email,
        email,
        phone,
        items: cart,
      }),
    }).catch(() => {});
  };

  const applyPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<any>('/api/discounts/validate', {
        method: 'POST',
        body: JSON.stringify({
          code: promoCode,
          subtotal: cartSubtotal,
          city,
          email: email.trim(),
          phone: normalizePkMobile(phone),
          items: cart.map((i) => ({ variant_id: i.variant_id, quantity: i.quantity, price: i.price })),
        }),
      });
      setAppliedDiscountCode(res.code);
      setDiscountAmount(res.freeShipping ? 0 : res.discountAmount || 0);
      setFreeShippingCode(Boolean(res.freeShipping));
      showToast(res.message, 'success');
    } catch (err: any) {
      setDiscountAmount(0);
      setFreeShippingCode(false);
      showToast(err.message, 'error');
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!isValidPkMobile(phone)) {
      const msg = 'Enter a valid Pakistani mobile number in 03XXXXXXXXX format (e.g. 03001234567).';
      setFormError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!paymentMethod) {
      const msg = 'Please select a payment method before placing your order.';
      setFormError(msg);
      showToast(msg, 'error');
      return;
    }

    const normalizedPhone = normalizePkMobile(phone);
    if (saveDetails) {
      writeSavedCustomerDetails({
        name: name.trim(),
        phone: normalizedPhone,
        email: email.trim(),
        address: addressLine.trim(),
        city,
        province,
        postalCode: postalCode.trim(),
      });
    } else {
      writeSavedCustomerDetails(null);
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ order: any }>('/api/checkout', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          phone: normalizedPhone,
          name: name.trim(),
          address: addressLine.trim(),
          address_line: addressLine.trim(),
          city,
          province,
          postal_code: postalCode.trim(),
          save_address: saveDetails,
          payment_method: paymentMethod,
          discount_code: appliedDiscountCode || undefined,
          discount_total: discountAmount,
          shipping_total: computedShipping,
          shipping_cost: computedShipping,
          tax_total: taxTotal,
          notes,
          use_store_credit: useStoreCredit,
          idempotency_key: idempotencyKeyRef.current,
          session_id: guestSessionId || '',
          website_hp: honeypot,
          items: cart.map((i) => ({
            product_id: i.product_id,
            variant_id: i.variant_id,
            title: i.title,
            variant_title: i.variant_title,
            sku: i.sku,
            price: i.price,
            quantity: i.quantity,
            weight: i.weight,
            image: i.image,
          })),
        }),
      });
      if (res.order?.payment_token) {
        saveOrderPaymentToken(res.order.order_number, res.order.payment_token);
      }
      trackAnalyticsEvent('purchase', {
        transaction_id: res.order.order_number,
        currency: 'PKR',
        value: res.order.total,
      });
      clearCart();
      saveRecentCustomerOrder({
        order_number: res.order.order_number,
        phone: normalizedPhone,
        email: email.trim() || undefined,
        placed_at: new Date().toISOString(),
        total: Number(res.order.total || grandTotal),
        payment_status: res.order.payment_status || 'pending',
        payment_method: res.order.payment_method || paymentMethod,
      });
      markReturningOrderPopupHandled();
      await refreshBootstrap();
      onOrderComplete(res.order);
      setConfirmedPopupOrder({
        ...res.order,
        email: email.trim() || res.order?.email,
        phone: normalizedPhone,
        shipping_address: res.order?.shipping_address || {
          name: name.trim(),
          phone: normalizedPhone,
          address_line: addressLine.trim(),
          city,
          province,
          postal_code: postalCode.trim(),
        },
        items: cart,
      });
      showToast(`Order ${res.order.order_number} placed successfully`, 'success');
    } catch (err: any) {
      const msg = err.message || 'Unable to place order.';
      setFormError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmedPopupOrder) {
    const addr = confirmedPopupOrder.shipping_address || {};
    const status = String(confirmedPopupOrder.payment_status || 'pending');
    const isPaid = status === 'paid';
    const isPendingVerify = status === 'awaiting_verification';
    const waNum = (settings?.whatsapp_number || '923709317114').replace(/[^0-9]/g, '') || '923709317114';
    const waUrl = `https://wa.me/${waNum}?text=${encodeURIComponent(
      `Assalam-o-Alaikum Outfits By KD! Order ${confirmedPopupOrder.order_number} to ${addr.address_line || ''}, ${addr.city || ''}. Total: ${formatMoney(confirmedPopupOrder.total, currency)}.`
    )}`;
    return (
      <div className="fixed inset-0 z-[95] flex items-center justify-center bg-[#171717]/45 md:backdrop-blur-[2px] p-4">
        <div className="relative w-full max-w-[390px] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] p-5 sm:p-6 shadow-[var(--shadow-hover)] space-y-4">
          <button
            type="button"
            aria-label="Close"
            onClick={() => {
              const target =
                confirmedPopupOrder.payment_method === 'cod' || isPaid
                  ? `/thank-you?order=${encodeURIComponent(confirmedPopupOrder.order_number)}`
                  : `/payment/${encodeURIComponent(confirmedPopupOrder.order_number)}`;
              setConfirmedPopupOrder(null);
              navigate(target);
            }}
            className="keep-round absolute right-3.5 top-3.5 flex h-8 w-8 items-center justify-center border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--off-white)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="flex flex-col items-center text-center gap-2">
            <div className="keep-round flex h-11 w-11 items-center justify-center bg-[var(--beige)] border border-[var(--border)]">
              <CheckCircle2 className="h-6 w-6 text-[var(--dark)]" />
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-[0.16em] text-[var(--text-muted)]">Order Placed</p>
              <h2 className="text-lg font-semibold text-[var(--text)]">{confirmedPopupOrder.order_number}</h2>
            </div>
            <span
              className={`inline-flex items-center rounded-[var(--radius)] px-2.5 py-0.5 text-[11px] font-semibold border ${
                isPaid || isPendingVerify
                  ? 'bg-[var(--dark)] text-[var(--white)] border-[var(--dark)]'
                  : 'bg-[var(--beige)] text-[var(--text)] border-[var(--border)]'
              }`}
            >
              {confirmedPopupOrder.payment_method === 'cod'
                ? 'Confirmed · COD (Pending Delivery)'
                : isPaid
                ? 'Paid'
                : isPendingVerify
                ? 'Paid · Verification Pending'
                : 'Payment Pending'}
            </span>
          </div>

          <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-3.5 text-xs space-y-1.5 tabular-nums">
            <div className="flex justify-between gap-2">
              <span className="text-[var(--text-muted)]">Name</span>
              <span className="font-medium text-[var(--text)] text-right truncate">{addr.name || name}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--text-muted)]">Phone</span>
              <span className="font-medium text-[var(--text)] text-right">{confirmedPopupOrder.phone || phone}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--text-muted)] shrink-0">Location</span>
              <span className="font-medium text-[var(--text)] text-right line-clamp-2">
                {addr.address_line || addressLine}, {addr.city || city}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--text-muted)]">Shipping</span>
              <span className="font-medium text-[var(--text)]">
                {Number(confirmedPopupOrder.shipping_total || 0) === 0
                  ? 'FREE'
                  : formatMoney(Number(confirmedPopupOrder.shipping_total || 0), currency)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--text-muted)]">Method</span>
              <span className="font-medium uppercase text-[var(--text)]">
                {String(confirmedPopupOrder.payment_method || '').replace('_', ' ')}
              </span>
            </div>
            <div className="flex justify-between gap-2 border-t border-[var(--border)] pt-2 text-sm font-bold text-[var(--text)]">
              <span>Total</span>
              <span>{formatMoney(Number(confirmedPopupOrder.total || 0), currency)}</span>
            </div>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setDetailsModalOpen(true)}
              className="w-full min-h-[42px] rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--dark)] px-3 text-xs font-semibold text-[var(--white)] hover:bg-[#2a2a2a] cursor-pointer"
            >
              View Details
            </button>
            <div className="grid grid-cols-2 gap-2">
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-[var(--radius)] border border-[var(--dark)] bg-transparent px-3 text-xs font-semibold text-[var(--dark)] hover:bg-[var(--off-white)]"
              >
                <MessageCircle className="h-3.5 w-3.5 text-[var(--dark)]" />
                <span>WhatsApp</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  const target =
                    confirmedPopupOrder.payment_method === 'cod' || isPaid
                      ? `/thank-you?order=${encodeURIComponent(confirmedPopupOrder.order_number)}`
                      : `/payment/${encodeURIComponent(confirmedPopupOrder.order_number)}`;
                  setConfirmedPopupOrder(null);
                  setDetailsModalOpen(false);
                  navigate(target);
                }}
                className="min-h-[40px] rounded-[var(--radius)] border border-[var(--dark)] bg-transparent px-3 text-xs font-semibold text-[var(--dark)] hover:bg-[var(--off-white)] cursor-pointer"
              >
                {confirmedPopupOrder.payment_method === 'cod' || isPaid ? 'Done' : 'Pay Now'}
              </button>
            </div>
          </div>
        </div>
        <OrderDetailsModal
          open={detailsModalOpen}
          orderRef={{
            order_number: confirmedPopupOrder.order_number,
            phone: confirmedPopupOrder.phone || phone,
            email: confirmedPopupOrder.email || email,
          }}
          fallbackOrder={confirmedPopupOrder}
          onClose={() => setDetailsModalOpen(false)}
        />
      </div>
    );
  }

  if (cart.length === 0) {
    return (
      <div className="w-full bg-[var(--ivory)]">
        <div className="mx-auto max-w-md px-4 store-section text-center space-y-4">
          <h1 className="text-2xl font-semibold text-[var(--text)]">Nothing in Checkout</h1>
          <p className="text-sm text-[var(--text-muted)]">Add items to your shopping bag before proceeding to checkout.</p>
          <Button onClick={() => navigate('/shop')}>Browse Collection</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full bg-[var(--ivory)]">
      <div className="mx-auto max-w-[600px] px-4 store-section">
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-4 mb-6">
          <div>
            <h1 className="text-2xl font-semibold text-[var(--text)]">Checkout</h1>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">Fast, secure checkout across Pakistan</p>
          </div>
          {!customer && (
            <button
              type="button"
              onClick={() => navigate('/account')}
              className="text-xs font-medium text-[var(--text)] hover:underline cursor-pointer"
            >
              Sign in →
            </button>
          )}
        </div>

        <form onSubmit={handlePlaceOrder} className="space-y-5">
          {savedAddresses.length > 0 && (
            <div className="store-card p-4 space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Saved Addresses</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {savedAddresses.map((addr) => (
                  <button
                    key={addr.id}
                    type="button"
                    onClick={() => {
                      setName(addr.name);
                      setPhone(addr.phone);
                      setAddressLine(addr.address_line);
                      setCity(addr.city);
                      setProvince(addr.province);
                      setPostalCode(addr.postal_code);
                    }}
                    className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-2.5 text-left text-xs hover:border-[var(--dark)] cursor-pointer transition-colors"
                  >
                    <p className="font-semibold text-[var(--text)]">{addr.name}</p>
                    <p className="text-[var(--text-muted)] mt-0.5 truncate">{addr.address_line}, {addr.city}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 1. Contact */}
          <div className="store-card p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--text-muted)]">1. Contact Details</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Email Address"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={captureAbandonedCart}
                placeholder="name@example.com"
              />
              <div>
                <Input
                  label="Mobile Number (03XXXXXXXXX)"
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  onBlur={captureAbandonedCart}
                  placeholder="03001234567"
                />
                {phone.trim().length > 0 && !isValidPkMobile(phone) && (
                  <p className="text-[11px] text-[var(--text)] underline mt-1">Format: 03XXXXXXXXX</p>
                )}
              </div>
            </div>
          </div>

          {/* 2. Delivery Location */}
          <div className="store-card p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--text-muted)]">2. Delivery Location</h2>
            <Input label="Full Name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Your Name" />
            <Input
              label="Street Address, House / Apartment & Sector"
              required
              value={addressLine}
              onChange={(e) => setAddressLine(e.target.value)}
              placeholder="House 14, Street 6, DHA Phase 5"
            />
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <Input label="Province" required value={province} onChange={(e) => setProvince(e.target.value)} />
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text)]">City</label>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] text-[var(--text)] px-3 py-2.5 text-sm min-h-[42px] focus:border-[var(--dark)] focus:outline-none"
                >
                  {shippingZones.map((z) => (
                    <option key={z.id} value={z.city} className="bg-[var(--white)] text-[var(--text)]">
                      {z.city}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <Input label="Postal Code" value={postalCode} onChange={(e) => setPostalCode(e.target.value)} placeholder="54000" />
              </div>
            </div>

            {selectedZone && (
              <div className="flex items-center justify-between rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] px-3.5 py-2.5 text-xs">
                <span className="flex items-center gap-2 font-medium text-[var(--text)]">
                  <Truck className="h-3.5 w-3.5 text-[var(--dark)]" />
                  {selectedZone.name} ({selectedZone.estimated_days})
                </span>
                <span className="font-bold text-[var(--text)] tabular-nums">
                  {computedShipping === 0 ? 'FREE' : formatMoney(computedShipping, currency)}
                </span>
              </div>
            )}

            {/* Save customer details permanently */}
            <label className="flex items-center gap-2.5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-3 py-2.5 text-xs text-[var(--text)] cursor-pointer hover:bg-[var(--off-white)]">
              <input
                type="checkbox"
                checked={saveDetails}
                onChange={(e) => setSaveDetails(e.target.checked)}
                className="h-4 w-4 rounded accent-[var(--dark)] cursor-pointer"
              />
              <span>Save my details permanently for future orders</span>
            </label>
          </div>

          {/* 3. Payment Method */}
          <div className="store-card p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--text-muted)]">3. Payment Method *</h2>
            <div className="space-y-2">
              {paymentOptions.map((m) => (
                <label
                  key={m.id}
                  className={`flex items-start gap-3 rounded-[var(--radius)] border p-3 transition-colors ${
                    !m.selectable
                      ? 'border-[var(--border)] bg-[var(--off-white)] opacity-60 cursor-not-allowed'
                      : paymentMethod === m.id
                      ? 'border-[var(--dark)] bg-[var(--off-white)] cursor-pointer'
                      : 'border-[var(--border)] bg-[var(--white)] hover:border-[var(--dark)] cursor-pointer'
                  }`}
                >
                  <input
                    type="radio"
                    name="payment_method"
                    disabled={!m.selectable}
                    checked={paymentMethod === m.id}
                    onChange={() => m.selectable && setPaymentMethod(m.id)}
                    className="mt-1 accent-[var(--dark)]"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium text-[var(--text)]">{m.label}</p>
                      {m.badge && (
                        <Badge tone={m.selectable ? 'success' : 'neutral'}>{m.badge}</Badge>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">{m.sub}</p>
                  </div>
                </label>
              ))}
            </div>

            <Input label="Order Notes (Optional)" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Delivery gate instructions..." />
            <input
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
              className="hidden"
              aria-hidden="true"
            />
          </div>

          {/* Compact Promo & Totals Inline (No bloated side panel) */}
          <div className="store-card p-4 sm:p-5 space-y-3">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Tag className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  placeholder="Discount or Gift Card code"
                  className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] text-[var(--text)] placeholder:text-[var(--text-muted)] pl-8 pr-3 py-2 text-xs focus:border-[var(--dark)] focus:outline-none"
                />
              </div>
              <Button type="button" variant="outline" size="sm" onClick={applyPromo}>
                Apply
              </Button>
            </div>

            {availableCredit > 0 && (
              <label className="flex items-center justify-between gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--beige)] px-3 py-2 text-xs cursor-pointer">
                <span className="flex items-center gap-2 font-medium text-[var(--text)]">
                  <Wallet className="h-4 w-4 text-[var(--dark)]" />
                  Apply Store Credit ({formatMoney(availableCredit, currency)})
                </span>
                <input
                  type="checkbox"
                  checked={useStoreCredit}
                  onChange={(e) => setUseStoreCredit(e.target.checked)}
                  className="accent-[var(--dark)]"
                />
              </label>
            )}

            <div className="space-y-1.5 text-xs sm:text-sm tabular-nums pt-1">
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>Subtotal ({cart.length} {cart.length === 1 ? 'item' : 'items'})</span>
                <span className="text-[var(--text)]">{formatMoney(cartSubtotal, currency)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-[var(--text)] font-medium">
                  <span>Discount ({appliedDiscountCode})</span>
                  <span>-{formatMoney(discountAmount, currency)}</span>
                </div>
              )}
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>Shipping ({city})</span>
                <span className="text-[var(--text)]">{computedShipping === 0 ? 'FREE' : formatMoney(computedShipping, currency)}</span>
              </div>
              {taxTotal > 0 && (
                <div className="flex justify-between text-[var(--text-muted)]">
                  <span>Tax</span>
                  <span className="text-[var(--text)]">{formatMoney(taxTotal, currency)}</span>
                </div>
              )}
              {appliedCredit > 0 && (
                <div className="flex justify-between text-[var(--text)] font-medium">
                  <span>Store Credit</span>
                  <span>-{formatMoney(appliedCredit, currency)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-[var(--border)] pt-2.5 text-base font-bold text-[var(--text)]">
                <span>Total</span>
                <span>{formatMoney(grandTotal, currency)}</span>
              </div>
            </div>
            <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
              {getReturnPolicyStatement(getReturnDays(settings))}
            </p>
          </div>

          {formError && (
            <div className="rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--beige)] px-4 py-3 text-xs text-[var(--text)]">
              {formError}
            </div>
          )}

          <Button type="submit" size="lg" className="w-full" disabled={submitting}>
            <Lock className="h-4 w-4" />
            <span>
              {submitting
                ? 'Placing Order...'
                : `Complete Order · ${formatMoney(grandTotal, currency)}`}
            </span>
          </Button>
        </form>
      </div>
    </div>
  );
}

export function ThankYouPage({ lastOrder }: { lastOrder: any }) {
  const { navigate, currency, settings } = useStore();
  if (!lastOrder) {
    return (
      <div className="w-full bg-[var(--ivory)]">
        <div className="mx-auto max-w-xl px-4 store-section text-center space-y-4">
          <CheckCircle2 className="h-12 w-12 mx-auto text-[var(--dark)]" />
          <h1 className="text-3xl font-semibold text-[var(--text)]">Thank You for Your Order</h1>
          <p className="text-sm text-[var(--text-muted)]">You can check live courier status anytime on our Order Tracking page.</p>
          <div className="flex justify-center gap-3">
            <Button onClick={() => navigate('/track-order')}>Track Order</Button>
            <Button variant="outline" onClick={() => navigate('/')}>
              Back to Store
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const returnDays = getReturnDays(settings);
  const policyText = getReturnPolicyStatement(returnDays);
  const paymentMeta = getPaymentStatusMeta(lastOrder.payment_status, lastOrder.payment_method);
  const payRequired = canPayOrderNow(lastOrder);
  const itemSummary = (lastOrder.items || []).map((it: any) => `${it.title} (${it.variant_title}) x${it.quantity}`).join(', ');
  const waConfirmText = encodeURIComponent(
    `Assalam-o-Alaikum Outfits By KD! Please confirm my order ${lastOrder.order_number} for ${itemSummary} to ${lastOrder.shipping_address?.city}. Total payable: ${formatMoney(lastOrder.total, 'PKR')}. Policy: ${policyText}`
  );

  return (
    <div className="w-full bg-[var(--ivory)]">
      <div className="mx-auto max-w-2xl px-4 store-section space-y-8">
        <div className="store-card p-8 space-y-6">
          <div className="flex items-start gap-4">
            <CheckCircle2 className="h-10 w-10 text-[var(--dark)] shrink-0" />
            <div>
              <p className="text-xs font-mono uppercase tracking-wider text-[var(--text-muted)]">
                {lastOrder.payment_method === 'cod' ? 'Confirmed (COD)' : paymentMeta.label}
              </p>
              <h1 className="text-3xl font-semibold text-[var(--text)]">
                Thank you, {lastOrder.shipping_address?.name}!
              </h1>
              <p className="text-sm text-[var(--text-muted)] mt-1">
                Order <strong className="font-mono text-[var(--text)]">{lastOrder.order_number}</strong> has been received and recorded.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-4 text-xs">
            <div>
              <p className="font-semibold text-[var(--text)]">Shipping To</p>
              <p className="text-[var(--text-muted)] mt-1">{lastOrder.shipping_address?.address_line}</p>
              <p className="text-[var(--text-muted)]">
                {lastOrder.shipping_address?.city}, {lastOrder.shipping_address?.province}
              </p>
              <p className="text-[var(--text-muted)]">{lastOrder.shipping_address?.phone}</p>
            </div>
            <div className="space-y-1.5">
              <p className="font-semibold text-[var(--text)]">Payment Summary</p>
              <p className="text-[var(--text-muted)] uppercase">Method: {lastOrder.payment_method}</p>
              <div className="flex items-center gap-2">
                <span className="text-[var(--text-muted)]">Status:</span>
                <Badge tone={paymentMeta.tone}>{paymentMeta.label}</Badge>
              </div>
              {lastOrder.credit_used > 0 && (
                <p className="text-[var(--text)] tabular-nums">Store Credit: -{formatMoney(lastOrder.credit_used, currency)}</p>
              )}
              <p className="font-bold text-[var(--text)] pt-0.5 tabular-nums">Total: {formatMoney(lastOrder.total, currency)}</p>
            </div>
          </div>

          {payRequired && (
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs space-y-0.5">
                <p className="font-semibold text-[var(--text)]">Payment Pending</p>
                <p className="text-[var(--text-muted)]">Complete your payment within 24 hours so we can dispatch your order.</p>
              </div>
              <Button onClick={() => navigate(`/payment/${encodeURIComponent(lastOrder.order_number)}`)}>
                <CreditCard className="h-4 w-4" />
                <span>Pay Now</span>
              </Button>
            </div>
          )}

          <div className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
            {(lastOrder.items || []).map((item: any, idx: number) => (
              <div key={idx} className="py-3 flex items-center justify-between text-sm">
                <div>
                  <p className="font-medium text-[var(--text)]">{item.title}</p>
                  <p className="text-xs text-[var(--text-muted)]">
                    {item.variant_title} × {item.quantity}
                  </p>
                </div>
                <span className="font-bold text-[var(--text)] tabular-nums">{formatMoney(item.price * item.quantity, currency)}</span>
              </div>
            ))}
          </div>

          <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs space-y-0.5">
              <p className="font-semibold text-[var(--text)]">Fast-Track Order Confirmation via WhatsApp</p>
              <p className="text-[var(--text-muted)]">Send a 1-tap verification message for delivery all over Pakistan.</p>
            </div>
            <a
              href={`https://wa.me/${settings?.whatsapp_number || '923709317114'}?text=${waConfirmText}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--dark)] px-4 py-2 text-xs font-semibold uppercase tracking-wider text-[var(--white)] hover:bg-[#2a2a2a] shrink-0 transition-colors"
            >
              <MessageCircle className="h-4 w-4" />
              <span>Confirm on WhatsApp</span>
            </a>
          </div>

          <p className="text-xs text-[var(--text-muted)]">{policyText}</p>

          <div className="flex flex-wrap gap-3">
            <Button onClick={() => navigate('/track-order')}>Track Order Status</Button>
            <Button variant="outline" onClick={() => navigate('/shop')}>
              Continue Shopping
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
