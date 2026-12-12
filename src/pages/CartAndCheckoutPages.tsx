import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, CreditCard, Lock, MessageCircle, Minus, Plus, ShoppingBag, Tag, Trash2, Truck, Wallet } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { apiFetch } from '../utils/api';
import { formatMoney, trackAnalyticsEvent } from '../utils/format';
import { getReturnDays, getReturnPolicyStatement } from '../utils/returnPolicy';
import { canPayOrderNow, getPaymentStatusMeta, isValidPkMobile, normalizePkMobile, saveOrderPaymentToken } from '../utils/paymentHelpers';
import { Badge, Button, Input, ProductImage } from '../components/ui/DesignSystem';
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
      <div className="mx-auto max-w-xl px-4 py-24 text-center space-y-4">
        <ShoppingBag className="h-12 w-12 mx-auto text-[#9CA3AF]" />
        <h1 className="text-3xl font-semibold text-[#1F2937]">Your Shopping Bag is Empty</h1>
        <p className="text-sm text-[#6B7280]">Explore our tailored cotton kurtas, linen overshirts, and footwear.</p>
        <Button onClick={() => navigate('/collections/all')}>{t('continueShopping')}</Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <h1 className="text-3xl font-semibold text-[#1F2937]">Shopping Bag</h1>

      <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] px-5 py-3.5 text-xs font-medium text-[#1F2937]">
        {remaining === 0
          ? 'Complimentary express delivery across Pakistan unlocked.'
          : `Add ${formatMoney(remaining, currency)} more to unlock free nationwide shipping.`}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        <div className="lg:col-span-8 divide-y divide-[#E8E8E8] border-y border-[#E8E8E8]">
          {cart.map((item) => (
            <div key={item.variant_id} className="py-5 flex gap-5 items-center">
              <ProductImage src={item.image} alt={item.title} className="h-24 w-24 rounded-lg border border-[#E8E8E8] shrink-0" />
              <div className="flex-1 min-w-0 space-y-1">
                <button
                  type="button"
                  onClick={() => navigate(`/products/${item.slug}`)}
                  className="font-semibold text-base text-[#1F2937] hover:text-[#4B5563] text-left cursor-pointer"
                >
                  {item.title}
                </button>
                <p className="text-xs text-[#6B7280]">{item.variant_title} · SKU {item.sku}</p>
                <p className="text-sm font-medium text-[#1F2937] tabular-nums">{formatMoney(item.price, currency)}</p>
              </div>
              <div className="flex items-center gap-4">
                <div className="inline-flex items-center rounded-lg border border-[#E8E8E8] bg-white">
                  <button
                    type="button"
                    onClick={() => updateCartQuantity(item.variant_id, item.quantity - 1)}
                    className="p-2 text-[#6B7280] hover:text-[#1F2937] cursor-pointer"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="px-3 text-xs font-medium text-[#1F2937] tabular-nums">{item.quantity}</span>
                  <button
                    type="button"
                    onClick={() => updateCartQuantity(item.variant_id, item.quantity + 1)}
                    className="p-2 text-[#6B7280] hover:text-[#1F2937] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
                <span className="w-24 text-right font-semibold text-[#1F2937] tabular-nums text-sm">
                  {formatMoney(item.price * item.quantity, currency)}
                </span>
                <button
                  type="button"
                  onClick={() => removeFromCart(item.variant_id)}
                  aria-label="Remove"
                  className="p-2 text-[#6B7280] hover:text-[#DC2626] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="lg:col-span-4 rounded-xl border border-[#E8E8E8] bg-white p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <h2 className="text-xl font-semibold text-[#1F2937]">Order Summary</h2>
          <form onSubmit={handleApply} className="flex gap-2">
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Discount or Gift Card"
              className="flex-1 rounded-lg border border-[#E8E8E8] bg-white text-[#1F2937] placeholder:text-[#9CA3AF] px-3 py-2 text-xs focus:border-[#1F2937] focus:outline-none"
            />
            <Button type="submit" size="sm" variant="outline">
              Apply
            </Button>
          </form>
          <div>
            <label className="block text-xs font-medium text-[#6B7280] mb-1">Order Note</label>
            <textarea
              rows={2}
              value={cartNote}
              onChange={(e) => setCartNote(e.target.value)}
              className="w-full rounded-lg border border-[#E8E8E8] bg-white text-[#1F2937] px-3 py-2 text-xs focus:border-[#1F2937] focus:outline-none"
            />
          </div>
          <div className="space-y-2 border-t border-[#E8E8E8] pt-4 text-sm tabular-nums text-[#1F2937]">
            <div className="flex justify-between">
              <span className="text-[#6B7280]">{t('subtotal')}</span>
              <span>{formatMoney(cartSubtotal, currency)}</span>
            </div>
            {discountAmount > 0 && (
              <div className="flex justify-between text-[#15803D]">
                <span>{t('discount')}</span>
                <span>-{formatMoney(discountAmount, currency)}</span>
              </div>
            )}
            <div className="flex justify-between text-xs text-[#6B7280]">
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
  const [paymentMethod, setPaymentMethod] = useState<'' | 'cod' | 'jazzcash' | 'easypaisa' | 'bank_transfer' | 'card'>('');
  const [notes, setNotes] = useState(cartNote);
  const [honeypot, setHoneypot] = useState('');

  const [promoCode, setPromoCode] = useState(appliedDiscountCode);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [freeShippingCode, setFreeShippingCode] = useState(false);
  const [useStoreCredit, setUseStoreCredit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const idempotencyKeyRef = useRef<string>('');
  useEffect(() => {
    idempotencyKeyRef.current = `chk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }, [cart]);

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
    if (selectedZone && selectedZone.province !== 'All Provinces') {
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
        city,
        items: cart.map((i) => ({ variant_id: i.variant_id, quantity: i.quantity })),
      }),
    })
      .then((res) => {
        setDiscountAmount(res.freeShipping ? 0 : res.discountAmount || 0);
        setFreeShippingCode(Boolean(res.freeShipping));
      })
      .catch(() => {});
  }, [appliedDiscountCode, cart, city]);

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
          city,
          items: cart.map((i) => ({ variant_id: i.variant_id, quantity: i.quantity })),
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

    setSubmitting(true);
    try {
      const res = await apiFetch<{ order: any }>('/api/checkout', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          phone: normalizePkMobile(phone),
          name: name.trim(),
          address_line: addressLine.trim(),
          city,
          province,
          postal_code: postalCode.trim(),
          payment_method: paymentMethod,
          discount_code: appliedDiscountCode,
          notes,
          use_store_credit: useStoreCredit,
          idempotency_key: idempotencyKeyRef.current,
          session_id: guestSessionId || '',
          website_hp: honeypot,
          items: cart.map((i) => ({ variant_id: i.variant_id, quantity: i.quantity })),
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
      await refreshBootstrap();
      onOrderComplete(res.order);

      if (res.order.payment_method === 'cod' || res.order.payment_status === 'paid') {
        navigate(`/thank-you?order=${encodeURIComponent(res.order.order_number)}`);
      } else {
        navigate(`/payment/${encodeURIComponent(res.order.order_number)}`);
      }
    } catch (err: any) {
      const msg = err.message || 'Unable to place order.';
      setFormError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (cart.length === 0) {
    return (
      <div className="mx-auto max-w-xl px-4 py-24 text-center space-y-4">
        <h1 className="text-3xl font-semibold text-[#1F2937]">Nothing in Checkout</h1>
        <p className="text-sm text-[#6B7280]">Add items to your shopping bag before proceeding to checkout.</p>
        <Button onClick={() => navigate('/collections/all')}>Browse Collection</Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-10">
      <div className="flex items-center justify-between border-b border-[#E8E8E8] pb-5 mb-8">
        <div>
          <h1 className="text-3xl font-semibold text-[#1F2937]">Checkout</h1>
          <p className="text-xs text-[#6B7280] mt-1">Express Checkout &amp; Local Payments across Pakistan</p>
        </div>
        {!customer && (
          <button
            type="button"
            onClick={() => navigate('/account')}
            className="text-xs font-medium text-[#1F2937] hover:underline cursor-pointer"
          >
            Already have an account? Sign in →
          </button>
        )}
      </div>

      <form onSubmit={handlePlaceOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        {/* Left: Form */}
        <div className="lg:col-span-7 space-y-8">
          {savedAddresses.length > 0 && (
            <div className="rounded-xl border border-[#E8E8E8] bg-white p-5 space-y-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">Saved Addresses</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                    className="rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] p-3 text-left text-xs hover:border-[#1F2937] cursor-pointer transition-colors"
                  >
                    <p className="font-semibold text-[#1F2937]">{addr.name}</p>
                    <p className="text-[#6B7280] mt-0.5">{addr.address_line}, {addr.city}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Contact */}
          <div className="rounded-xl border border-[#E8E8E8] bg-white p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
            <h2 className="text-xl font-semibold text-[#1F2937]">1. Contact Information</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Email Address"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={captureAbandonedCart}
                placeholder="ayesha@example.pk"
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
                  <p className="text-[11px] text-[#DC2626] mt-1">Use valid format: 03XXXXXXXXX (11 digits starting with 03)</p>
                )}
              </div>
            </div>
          </div>

          {/* Shipping Address */}
          <div className="rounded-xl border border-[#E8E8E8] bg-white p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
            <h2 className="text-xl font-semibold text-[#1F2937]">2. Delivery Address</h2>
            <Input label="Full Name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Ayesha Khan" />
            <Input
              label="Street Address, House / Apartment & Sector"
              required
              value={addressLine}
              onChange={(e) => setAddressLine(e.target.value)}
              placeholder="House 14, Street 6, DHA Phase 5"
            />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#374151]">City</label>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-lg border border-[#E8E8E8] bg-white text-[#1F2937] px-3 py-2.5 text-sm min-h-[42px] focus:border-[#1F2937] focus:outline-none"
                >
                  {shippingZones.map((z) => (
                    <option key={z.id} value={z.city} className="bg-white text-[#1F2937]">
                      {z.city}
                    </option>
                  ))}
                </select>
              </div>
              <Input label="Province" required value={province} onChange={(e) => setProvince(e.target.value)} />
              <Input label="Postal Code" value={postalCode} onChange={(e) => setPostalCode(e.target.value)} placeholder="54000" />
            </div>

            {selectedZone && (
              <div className="flex items-center justify-between rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] px-4 py-3 text-xs">
                <span className="flex items-center gap-2 font-medium text-[#1F2937]">
                  <Truck className="h-4 w-4 text-[#1F2937]" />
                  {selectedZone.name} ({selectedZone.estimated_days})
                </span>
                <span className="font-semibold text-[#1F2937] tabular-nums">
                  {computedShipping === 0 ? 'FREE' : formatMoney(computedShipping, currency)}
                </span>
              </div>
            )}
          </div>

          {/* Payment Method */}
          <div className="rounded-xl border border-[#E8E8E8] bg-white p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xl font-semibold text-[#1F2937]">3. Payment Method *</h2>
              <span className="text-[11px] uppercase tracking-wider text-[#6B7280]">Select one to continue</span>
            </div>
            <div className="space-y-2.5">
              {paymentOptions.map((m) => (
                <label
                  key={m.id}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 transition-colors ${
                    !m.selectable
                      ? 'border-[#E8E8E8] bg-[#F7F7F8] opacity-60 cursor-not-allowed'
                      : paymentMethod === m.id
                      ? 'border-[#1F2937] bg-[#F7F7F8] cursor-pointer'
                      : 'border-[#E8E8E8] bg-white hover:border-[#D1D5DB] cursor-pointer'
                  }`}
                >
                  <input
                    type="radio"
                    name="payment_method"
                    disabled={!m.selectable}
                    checked={paymentMethod === m.id}
                    onChange={() => m.selectable && setPaymentMethod(m.id)}
                    className="mt-1 accent-[#1F2937]"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium text-[#1F2937]">{m.label}</p>
                      {m.badge && (
                        <Badge tone={m.selectable ? 'success' : 'neutral'}>{m.badge}</Badge>
                      )}
                    </div>
                    <p className="text-xs text-[#6B7280] mt-0.5">{m.sub}</p>
                  </div>
                </label>
              ))}
            </div>

            {paymentMethod && paymentMethod !== 'cod' && (
              <div className="rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] px-3.5 py-2.5 text-xs text-[#1F2937]">
                {paymentMethod === 'bank_transfer'
                  ? 'Bank account details & screenshot upload will open immediately after placing your order.'
                  : 'You will be taken directly to the payment completion step after placing your order.'}
              </div>
            )}

            <Input label="Order Notes (Optional)" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Delivery gate instructions..." />
            {/* Anti-spam honeypot */}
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

          {formError && (
            <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#DC2626]">
              {formError}
            </div>
          )}

          <Button type="submit" size="lg" className="w-full" disabled={submitting}>
            <Lock className="h-4 w-4" />
            <span>
              {submitting
                ? 'Creating Order...'
                : paymentMethod === 'cod'
                ? `Place COD Order · ${formatMoney(grandTotal, currency)}`
                : `Continue to Payment · ${formatMoney(grandTotal, currency)}`}
            </span>
          </Button>
        </div>

        {/* Right: Order Summary */}
        <aside className="lg:col-span-5 lg:sticky lg:top-24 rounded-xl border border-[#E8E8E8] bg-white p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <h2 className="text-xl font-semibold text-[#1F2937]">Order Summary</h2>
          <div className="divide-y divide-[#E8E8E8] max-h-80 overflow-y-auto">
            {cart.map((item) => (
              <div key={item.variant_id} className="py-3 flex items-center gap-3">
                <ProductImage src={item.image} alt={item.title} className="h-14 w-14 rounded-lg border border-[#E8E8E8] shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-[#1F2937] truncate">{item.title}</p>
                  <p className="text-xs text-[#6B7280]">
                    {item.variant_title} × {item.quantity}
                  </p>
                </div>
                <span className="text-sm font-medium text-[#1F2937] tabular-nums">{formatMoney(item.price * item.quantity, currency)}</span>
              </div>
            ))}
          </div>

          <div className="flex gap-2">
            <div className="relative flex-1">
              <Tag className="h-3.5 w-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                placeholder="Discount or Gift Card code"
                className="w-full rounded-lg border border-[#E8E8E8] bg-white text-[#1F2937] placeholder:text-[#9CA3AF] pl-8 pr-3 py-2 text-xs focus:border-[#1F2937] focus:outline-none"
              />
            </div>
            <Button type="button" variant="outline" size="sm" onClick={applyPromo}>
              Apply
            </Button>
          </div>

          {availableCredit > 0 && (
            <label className="flex items-center justify-between gap-3 rounded-lg border border-[#BBF7D0] bg-[#ECFDF5] px-3.5 py-2.5 text-xs cursor-pointer">
              <span className="flex items-center gap-2 font-medium text-[#1F2937]">
                <Wallet className="h-4 w-4 text-[#15803D]" />
                Apply Store Credit ({formatMoney(availableCredit, currency)} available)
              </span>
              <input
                type="checkbox"
                checked={useStoreCredit}
                onChange={(e) => setUseStoreCredit(e.target.checked)}
                className="accent-[#1F2937]"
              />
            </label>
          )}

          <div className="space-y-2 border-t border-[#E8E8E8] pt-4 text-sm tabular-nums">
            <div className="flex justify-between text-[#6B7280]">
              <span>Subtotal</span>
              <span className="text-[#1F2937]">{formatMoney(cartSubtotal, currency)}</span>
            </div>
            {discountAmount > 0 && (
              <div className="flex justify-between text-[#15803D]">
                <span>Discount ({appliedDiscountCode})</span>
                <span>-{formatMoney(discountAmount, currency)}</span>
              </div>
            )}
            <div className="flex justify-between text-[#6B7280]">
              <span>Shipping ({city})</span>
              <span className="text-[#1F2937]">{computedShipping === 0 ? 'FREE' : formatMoney(computedShipping, currency)}</span>
            </div>
            {taxTotal > 0 && (
              <div className="flex justify-between text-[#6B7280]">
                <span>Tax</span>
                <span className="text-[#1F2937]">{formatMoney(taxTotal, currency)}</span>
              </div>
            )}
            {appliedCredit > 0 && (
              <div className="flex justify-between text-[#15803D]">
                <span>Store Credit Applied</span>
                <span>-{formatMoney(appliedCredit, currency)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-[#E8E8E8] pt-3 text-base font-semibold text-[#1F2937]">
              <span>Total</span>
              <span>{formatMoney(grandTotal, currency)}</span>
            </div>
          </div>
          <p className="rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] px-3 py-2 text-[11px] text-[#6B7280] leading-relaxed">
            {getReturnPolicyStatement(getReturnDays(settings))}
          </p>
        </aside>
      </form>
    </div>
  );
}

export function ThankYouPage({ lastOrder }: { lastOrder: any }) {
  const { navigate, currency, settings } = useStore();
  if (!lastOrder) {
    return (
      <div className="mx-auto max-w-xl px-4 py-24 text-center space-y-4">
        <CheckCircle2 className="h-12 w-12 mx-auto text-[#15803D]" />
        <h1 className="text-3xl font-semibold text-[#1F2937]">Thank You for Your Order</h1>
        <p className="text-sm text-[#6B7280]">You can check live courier status anytime on our Order Tracking page.</p>
        <div className="flex justify-center gap-3">
          <Button onClick={() => navigate('/track')}>Track Order</Button>
          <Button variant="outline" onClick={() => navigate('/')}>
            Back to Store
          </Button>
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
    <div className="mx-auto max-w-2xl px-4 py-14 space-y-8">
      <div className="rounded-2xl border border-[#E8E8E8] bg-white p-8 space-y-6 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
        <div className="flex items-start gap-4">
          <CheckCircle2 className="h-10 w-10 text-[#15803D] shrink-0" />
          <div>
            <p className="text-xs font-mono uppercase tracking-wider text-[#15803D]">
              {lastOrder.payment_method === 'cod' ? 'Confirmed (COD)' : paymentMeta.label}
            </p>
            <h1 className="text-3xl font-semibold text-[#1F2937]">
              Thank you, {lastOrder.shipping_address?.name}!
            </h1>
            <p className="text-sm text-[#6B7280] mt-1">
              Order <strong className="font-mono text-[#1F2937]">{lastOrder.order_number}</strong> has been received and recorded.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-4 text-xs">
          <div>
            <p className="font-semibold text-[#1F2937]">Shipping To</p>
            <p className="text-[#6B7280] mt-1">{lastOrder.shipping_address?.address_line}</p>
            <p className="text-[#6B7280]">
              {lastOrder.shipping_address?.city}, {lastOrder.shipping_address?.province}
            </p>
            <p className="text-[#6B7280]">{lastOrder.shipping_address?.phone}</p>
          </div>
          <div className="space-y-1.5">
            <p className="font-semibold text-[#1F2937]">Payment Summary</p>
            <p className="text-[#6B7280] uppercase">Method: {lastOrder.payment_method}</p>
            <div className="flex items-center gap-2">
              <span className="text-[#6B7280]">Status:</span>
              <Badge tone={paymentMeta.tone}>{paymentMeta.label}</Badge>
            </div>
            {lastOrder.credit_used > 0 && (
              <p className="text-[#15803D] tabular-nums">Store Credit: -{formatMoney(lastOrder.credit_used, currency)}</p>
            )}
            <p className="font-semibold text-[#1F2937] pt-0.5 tabular-nums">Total: {formatMoney(lastOrder.total, currency)}</p>
          </div>
        </div>

        {payRequired && (
          <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs space-y-0.5">
              <p className="font-semibold text-[#1F2937]">Payment Pending</p>
              <p className="text-[#6B7280]">Complete your payment within 24 hours so we can dispatch your order.</p>
            </div>
            <Button onClick={() => navigate(`/payment/${encodeURIComponent(lastOrder.order_number)}`)}>
              <CreditCard className="h-4 w-4" />
              <span>Pay Now</span>
            </Button>
          </div>
        )}

        <div className="divide-y divide-[#E8E8E8] border-y border-[#E8E8E8]">
          {(lastOrder.items || []).map((item: any, idx: number) => (
            <div key={idx} className="py-3 flex items-center justify-between text-sm">
              <div>
                <p className="font-medium text-[#1F2937]">{item.title}</p>
                <p className="text-xs text-[#6B7280]">
                  {item.variant_title} × {item.quantity}
                </p>
              </div>
              <span className="font-medium text-[#1F2937] tabular-nums">{formatMoney(item.price * item.quantity, currency)}</span>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs space-y-0.5">
            <p className="font-semibold text-[#1F2937]">Fast-Track Order Confirmation via WhatsApp</p>
            <p className="text-[#6B7280]">Send a 1-tap verification message for delivery all over Pakistan.</p>
          </div>
          <a
            href={`https://wa.me/${settings?.whatsapp_number || '923709317114'}?text=${waConfirmText}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#1F2937] bg-[#1F2937] px-4 py-2 text-xs font-semibold uppercase tracking-wider text-white hover:bg-[#374151] shrink-0 transition-colors"
          >
            <MessageCircle className="h-4 w-4" />
            <span>Confirm on WhatsApp</span>
          </a>
        </div>

        <p className="text-xs text-[#6B7280]">{policyText}</p>

        <div className="flex flex-wrap gap-3">
          <Button onClick={() => navigate('/track')}>Track Order Status</Button>
          <Button variant="outline" onClick={() => navigate('/collections/all')}>
            Continue Shopping
          </Button>
        </div>
      </div>
    </div>
  );
}
