import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Landmark,
  Lock,
  MessageCircle,
  Minus,
  Plus,
  ShieldCheck,
  Smartphone,
  Tag,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { apiFetch } from '../../utils/api';
import { formatMoney } from '../../utils/format';
import {
  getPaymentStatusMeta,
  isValidPkMobile,
  normalizePkMobile,
  saveOrderPaymentToken,
} from '../../utils/paymentHelpers';
import { trackAnalyticsEvent } from '../../utils/format';

export interface ExpressCheckoutItem {
  product_id: number;
  variant_id: number;
  title: string;
  variant_title: string;
  sku: string;
  price: number;
  quantity: number;
  image: string;
  weight?: number;
}

export interface ShopifyCheckoutModalProps {
  open: boolean;
  item: ExpressCheckoutItem | null;
  onClose: () => void;
  onOrderPlaced?: (orderNumber: string) => void;
}

type PaymentMethodKey = 'easypaisa' | 'jazzcash' | 'bank_transfer' | 'cod';

export function ShopifyCheckoutModal({
  open,
  item,
  onClose,
  onOrderPlaced,
}: ShopifyCheckoutModalProps) {
  const {
    settings,
    currency,
    shippingZones,
    customer,
    guestSessionId,
    refreshBootstrap,
    navigate,
    showToast,
  } = useStore();

  const [qty, setQty] = useState(1);
  const [name, setName] = useState(customer?.name || '');
  const [phone, setPhone] = useState(customer?.phone || '');
  const [email, setEmail] = useState(customer?.email || '');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState(shippingZones[0]?.city || 'Lahore');
  const [province, setProvince] = useState(shippingZones[0]?.province || 'Punjab');
  const [postalCode, setPostalCode] = useState('');
  const [notes, setNotes] = useState('');

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodKey>('easypaisa');
  const [transactionId, setTransactionId] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState('');
  const [copiedField, setCopiedField] = useState('');

  const [promoCode, setPromoCode] = useState('');
  const [appliedCode, setAppliedCode] = useState('');
  const [discountAmount, setDiscountAmount] = useState(0);
  const [freeShippingCode, setFreeShippingCode] = useState(false);
  const [promoBusy, setPromoBusy] = useState(false);
  const [summaryExpandedMobile, setSummaryExpandedMobile] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmedOrder, setConfirmedOrder] = useState<{
    order_number: string;
    total: number;
    payment_method: string;
    payment_status: string;
    payment_reference?: string;
    proofUploaded?: boolean;
    city: string;
    name: string;
    phone: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const idempotencyKeyRef = useRef('');

  // Reset modal form smoothly whenever a new item is opened
  useEffect(() => {
    if (!open || !item) return;
    setQty(Math.max(1, item.quantity || 1));
    setFormError('');
    setConfirmedOrder(null);
    setTransactionId('');
    setReceiptFile(null);
    setReceiptPreviewUrl('');
    setPromoCode('');
    setAppliedCode('');
    setDiscountAmount(0);
    setFreeShippingCode(false);
    setSummaryExpandedMobile(false);
    idempotencyKeyRef.current = `exp_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

    if (customer?.name && !name) setName(customer.name);
    if (customer?.phone && !phone) setPhone(customer.phone);
    if (customer?.email && !email) setEmail(customer.email);
  }, [open, item?.variant_id, item?.title]);

  // Body scroll lock + Escape key
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, submitting, onClose]);

  // Clean up object URL for receipt preview
  useEffect(() => {
    return () => {
      if (receiptPreviewUrl) URL.revokeObjectURL(receiptPreviewUrl);
    };
  }, [receiptPreviewUrl]);

  const selectedZone = useMemo(
    () => shippingZones.find((z) => z.city === city) || shippingZones[shippingZones.length - 1],
    [city, shippingZones]
  );

  useEffect(() => {
    if (selectedZone && selectedZone.province && selectedZone.province !== 'All Provinces') {
      setProvince(selectedZone.province);
    }
  }, [selectedZone]);

  // Sync abandoned checkout on phone/email blur so Admin distinguishes Cart-Only vs Paid
  const syncAbandoned = (overridePhone?: string, overrideEmail?: string) => {
    if (!item) return;
    const p = (overridePhone ?? phone).trim();
    const em = (overrideEmail ?? email).trim();
    const sid = guestSessionId || p || em || `guest_${idempotencyKeyRef.current}`;
    const lineSubtotal = item.price * qty;
    apiFetch('/api/cart/sync', {
      method: 'POST',
      body: JSON.stringify({
        session_id: sid,
        email: em || undefined,
        phone: p || undefined,
        subtotal: lineSubtotal,
        items: [{ ...item, quantity: qty }],
      }),
    }).catch(() => {});
  };

  if (!open || !item) return null;

  const subtotal = item.price * qty;
  const freeThreshold = selectedZone?.free_shipping_above ?? settings?.free_shipping_threshold ?? 5000;
  const weight = (item.weight || 0.6) * qty;
  const shippingCost =
    freeShippingCode || subtotal >= freeThreshold
      ? 0
      : (selectedZone?.base_rate ?? 250) + Math.floor(weight) * (selectedZone?.rate_per_kg ?? 50);
  const grandTotal = Math.max(0, subtotal - discountAmount) + shippingCost;

  const bank = settings?.bank_details;
  const pm = settings?.payment_methods;
  const whatsappNumber =
    (settings?.whatsapp_number || '923709317114').replace(/[^0-9]/g, '') || '923709317114';

  const accountOptions: Array<{
    id: PaymentMethodKey;
    label: string;
    subtitle: string;
    icon: React.ReactNode;
    enabled: boolean;
  }> = [
    {
      id: 'easypaisa',
      label: 'EasyPaisa Transfer',
      subtitle: 'Send directly to our EasyPaisa account',
      icon: <Smartphone className="h-4 w-4 text-[#15803D]" />,
      enabled: pm?.easypaisa !== false,
    },
    {
      id: 'jazzcash',
      label: 'JazzCash Transfer',
      subtitle: 'Send directly to our JazzCash wallet',
      icon: <Smartphone className="h-4 w-4 text-[#DC2626]" />,
      enabled: pm?.jazzcash !== false,
    },
    {
      id: 'bank_transfer',
      label: 'Credit / Debit Card · Bank Transfer',
      subtitle: 'Pay via Bank App, IBFT, Raast or Card Transfer',
      icon: <CreditCard className="h-4 w-4 text-[#1F2937]" />,
      enabled: pm?.bank_transfer !== false || Boolean(pm?.card),
    },
    {
      id: 'cod',
      label: 'Cash on Delivery (COD)',
      subtitle: 'Pay in cash when your parcel arrives',
      icon: <Landmark className="h-4 w-4 text-[#6B7280]" />,
      enabled: Boolean(pm?.cod),
    },
  ];
  const visiblePaymentOptions = accountOptions.filter((o) => o.enabled);

  const handleCopy = async (text: string, fieldKey: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(fieldKey);
      showToast('Copied to clipboard', 'success');
      window.setTimeout(() => setCopiedField(''), 1800);
    } catch {
      showToast('Unable to copy automatically', 'error');
    }
  };

  const handleReceiptPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      showToast('Screenshot must be under 5MB', 'error');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.type)) {
      showToast('Upload JPG, PNG, WebP, or PDF receipt only', 'error');
      return;
    }
    if (receiptPreviewUrl) URL.revokeObjectURL(receiptPreviewUrl);
    setReceiptFile(file);
    setReceiptPreviewUrl(file.type.startsWith('image/') ? URL.createObjectURL(file) : '');
  };

  const handleApplyPromo = async () => {
    const clean = promoCode.trim().toUpperCase();
    if (!clean) return;
    setPromoBusy(true);
    try {
      const res = await apiFetch<any>('/api/discounts/validate', {
        method: 'POST',
        body: JSON.stringify({
          code: clean,
          city,
          items: [{ variant_id: item.variant_id, quantity: qty, price: item.price }],
        }),
      });
      setAppliedCode(res.code || clean);
      setDiscountAmount(res.freeShipping ? 0 : Number(res.discountAmount || 0));
      setFreeShippingCode(Boolean(res.freeShipping));
      showToast(res.message || 'Discount applied', 'success');
    } catch (err: any) {
      setDiscountAmount(0);
      setFreeShippingCode(false);
      showToast(err?.message || 'Invalid discount code', 'error');
    } finally {
      setPromoBusy(false);
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!name.trim()) {
      setFormError('Please enter your full name.');
      return;
    }
    if (!isValidPkMobile(phone)) {
      setFormError('Enter a valid Pakistani WhatsApp / Mobile number (e.g. 03001234567).');
      return;
    }
    if (!address.trim()) {
      setFormError('Please enter your complete delivery address.');
      return;
    }

    const normalizedPhone = normalizePkMobile(phone);
    const trimmedRef = transactionId.trim();
    const isManualTransfer = paymentMethod !== 'cod';
    const hasSubmittedProof = isManualTransfer && (trimmedRef.length > 0 || Boolean(receiptFile));

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        order?: any;
        orderNumber?: string;
        order_number?: string;
        total?: number;
        payment_status?: string;
      }>('/api/checkout', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          phone: normalizedPhone,
          email: email.trim() || undefined,
          address: address.trim(),
          address_line: address.trim(),
          city,
          province,
          postal_code: postalCode.trim(),
          payment_method: paymentMethod,
          payment_reference: trimmedRef || undefined,
          payment_submitted: hasSubmittedProof,
          discount_code: appliedCode || undefined,
          discount_amount: discountAmount,
          shipping_cost: shippingCost,
          notes: notes.trim(),
          idempotency_key: idempotencyKeyRef.current,
          session_id: guestSessionId || normalizedPhone,
          items: [{ ...item, quantity: qty }],
        }),
      });

      const orderNumber = String(
        res?.order?.order_number || res?.orderNumber || res?.order_number || `KD-${Date.now().toString().slice(-6)}`
      );

      if (res?.order?.payment_token) {
        saveOrderPaymentToken(orderNumber, res.order.payment_token);
      }

      // Upload receipt screenshot immediately if customer attached one
      let proofUploaded = false;
      if (receiptFile && orderNumber) {
        try {
          const fd = new FormData();
          fd.append('proof', receiptFile);
          if (trimmedRef) fd.append('reference', trimmedRef);
          const upRes = await fetch(`/api/orders/${encodeURIComponent(orderNumber)}/payment-proof`, {
            method: 'POST',
            credentials: 'include',
            body: fd,
          });
          proofUploaded = upRes.ok;
        } catch {
          // non-blocking — order and TID are still saved
        }
      }

      const finalStatus =
        paymentMethod === 'cod'
          ? 'cod'
          : proofUploaded || hasSubmittedProof
          ? 'awaiting_verification'
          : res?.payment_status || 'awaiting_payment';

      trackAnalyticsEvent('purchase', {
        transaction_id: orderNumber,
        currency: 'PKR',
        value: grandTotal,
      });

      refreshBootstrap().catch(() => {});
      onOrderPlaced?.(orderNumber);

      setConfirmedOrder({
        order_number: orderNumber,
        total: grandTotal,
        payment_method: paymentMethod,
        payment_status: finalStatus,
        payment_reference: trimmedRef || undefined,
        proofUploaded,
        city,
        name: name.trim(),
        phone: normalizedPhone,
      });

      showToast(`Order ${orderNumber} placed successfully`, 'success');
    } catch (err: any) {
      const msg = err?.message || 'Unable to place order. Please try again.';
      setFormError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const renderTransferAccountBox = () => {
    if (paymentMethod === 'cod') return null;

    if (paymentMethod === 'easypaisa') {
      const epNo = bank?.easypaisa_no?.trim() || '';
      const epTitle = bank?.easypaisa_title?.trim() || bank?.account_title || settings?.store_name || 'Outfits By KD';
      return (
        <div className="rounded-xl border border-[#D1FAE5] bg-[#F0FDF4] p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[#166534]">EasyPaisa Account Details</span>
            <span className="text-[11px] font-semibold text-[#166534] tabular-nums">
              Send {formatMoney(grandTotal, currency)}
            </span>
          </div>
          {epNo ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="rounded-lg border border-[#BBF7D0] bg-white px-3 py-2">
                <span className="block text-[10px] uppercase tracking-wider text-[#6B7280]">Account Title</span>
                <span className="font-semibold text-[#1F2937]">{epTitle}</span>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#BBF7D0] bg-white px-3 py-2">
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-[#6B7280]">EasyPaisa Number</span>
                  <span className="font-mono font-semibold text-[#1F2937]">{epNo}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(epNo, 'easypaisa_no')}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E8E8E8] px-2 py-1 text-[11px] font-medium text-[#1F2937] hover:bg-[#F7F7F8] cursor-pointer"
                >
                  {copiedField === 'easypaisa_no' ? <Check className="h-3 w-3 text-[#15803D]" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedField === 'easypaisa_no' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          ) : (
            <p className="text-[#166534]/90 leading-relaxed">
              EasyPaisa number can be added in <strong>Admin → Settings</strong>. Meanwhile, transfer using the Bank account option or contact{' '}
              <span className="font-mono font-semibold">{settings?.contact_phone || '+923709317114'}</span>.
            </p>
          )}
        </div>
      );
    }

    if (paymentMethod === 'jazzcash') {
      const jcNo = bank?.jazzcash_no?.trim() || '';
      const jcTitle = bank?.jazzcash_title?.trim() || bank?.account_title || settings?.store_name || 'Outfits By KD';
      return (
        <div className="rounded-xl border border-[#FEE2E2] bg-[#FEF2F2] p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[#991B1B]">JazzCash Account Details</span>
            <span className="text-[11px] font-semibold text-[#991B1B] tabular-nums">
              Send {formatMoney(grandTotal, currency)}
            </span>
          </div>
          {jcNo ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="rounded-lg border border-[#FECACA] bg-white px-3 py-2">
                <span className="block text-[10px] uppercase tracking-wider text-[#6B7280]">Account Title</span>
                <span className="font-semibold text-[#1F2937]">{jcTitle}</span>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#FECACA] bg-white px-3 py-2">
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-[#6B7280]">JazzCash Number</span>
                  <span className="font-mono font-semibold text-[#1F2937]">{jcNo}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(jcNo, 'jazzcash_no')}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E8E8E8] px-2 py-1 text-[11px] font-medium text-[#1F2937] hover:bg-[#F7F7F8] cursor-pointer"
                >
                  {copiedField === 'jazzcash_no' ? <Check className="h-3 w-3 text-[#15803D]" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedField === 'jazzcash_no' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          ) : (
            <p className="text-[#991B1B]/90 leading-relaxed">
              JazzCash number can be added in <strong>Admin → Settings</strong>. Meanwhile, transfer using the Bank account option or contact{' '}
              <span className="font-mono font-semibold">{settings?.contact_phone || '+923709317114'}</span>.
            </p>
          )}
        </div>
      );
    }

    // Bank Transfer / Debit & Credit Card via IBFT/Raast
    const acctNo = bank?.account_no?.trim() || '';
    const iban = bank?.iban?.trim() || '';
    return (
      <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-4 space-y-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-[#1F2937]">{bank?.bank_name || 'Bank Account Details'}</span>
          <span className="text-[11px] font-semibold text-[#1F2937] tabular-nums">
            Send {formatMoney(grandTotal, currency)}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="rounded-lg border border-[#E8E8E8] bg-white px-3 py-2">
            <span className="block text-[10px] uppercase tracking-wider text-[#6B7280]">Account Title</span>
            <span className="font-semibold text-[#1F2937]">{bank?.account_title || settings?.store_name || 'Outfits By KD'}</span>
          </div>
          {acctNo && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E8E8E8] bg-white px-3 py-2">
              <div className="min-w-0">
                <span className="block text-[10px] uppercase tracking-wider text-[#6B7280]">Account Number</span>
                <span className="font-mono font-semibold text-[#1F2937] break-all">{acctNo}</span>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(acctNo, 'acct_no')}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#E8E8E8] px-2 py-1 text-[11px] font-medium text-[#1F2937] hover:bg-[#F7F7F8] cursor-pointer"
              >
                {copiedField === 'acct_no' ? <Check className="h-3 w-3 text-[#15803D]" /> : <Copy className="h-3 w-3" />}
                <span>{copiedField === 'acct_no' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}
        </div>
        {iban && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E8E8E8] bg-white px-3 py-2">
            <div className="min-w-0">
              <span className="block text-[10px] uppercase tracking-wider text-[#6B7280]">IBAN</span>
              <span className="font-mono font-semibold text-[#1F2937] break-all">{iban}</span>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(iban, 'iban')}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#E8E8E8] px-2 py-1 text-[11px] font-medium text-[#1F2937] hover:bg-[#F7F7F8] cursor-pointer"
            >
              {copiedField === 'iban' ? <Check className="h-3 w-3 text-[#15803D]" /> : <Copy className="h-3 w-3" />}
              <span>{copiedField === 'iban' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        )}
        {bank?.instructions && (
          <p className="text-[11px] text-[#6B7280] leading-relaxed">{bank.instructions}</p>
        )}
      </div>
    );
  };

  const renderOrderSummaryContent = () => (
    <div className="space-y-4">
      <div className="flex items-center gap-3.5 pb-4 border-b border-[#E8E8E8]">
        <div className="relative h-18 w-16 shrink-0 rounded-lg border border-[#E8E8E8] bg-white p-1 overflow-visible">
          <img
            src={item.image}
            alt={item.title}
            className="h-full w-full object-contain"
            referrerPolicy="no-referrer"
          />
          <span className="absolute -top-2 -right-2 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#1F2937] px-1 text-[10px] font-semibold text-white tabular-nums">
            {qty}
          </span>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-[#1F2937] truncate">{item.title}</p>
          <p className="text-xs text-[#6B7280] mt-0.5">{item.variant_title}</p>
          <div className="mt-2 inline-flex items-center rounded-lg border border-[#E8E8E8] bg-white">
            <button
              type="button"
              aria-label="Decrease quantity"
              onClick={() => setQty((q) => Math.max(1, q - 1))}
              className="px-2 py-1 text-[#1F2937] hover:bg-[#F7F7F8] cursor-pointer"
            >
              <Minus className="h-3 w-3" />
            </button>
            <span className="px-2.5 text-xs font-semibold tabular-nums text-[#1F2937]">{qty}</span>
            <button
              type="button"
              aria-label="Increase quantity"
              onClick={() => setQty((q) => Math.min(20, q + 1))}
              className="px-2 py-1 text-[#1F2937] hover:bg-[#F7F7F8] cursor-pointer"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
        </div>
        <span className="text-sm font-semibold text-[#1F2937] tabular-nums">
          {formatMoney(subtotal, currency)}
        </span>
      </div>

      {/* Discount Code */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Tag className="h-3.5 w-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={promoCode}
            onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
            placeholder="Discount code"
            className="w-full rounded-lg border border-[#E8E8E8] bg-white pl-8 pr-3 py-2 text-xs text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none"
          />
        </div>
        <button
          type="button"
          disabled={promoBusy || !promoCode.trim()}
          onClick={handleApplyPromo}
          className="rounded-lg border border-[#E8E8E8] bg-white px-4 py-2 text-xs font-semibold text-[#1F2937] hover:bg-[#F7F7F8] disabled:opacity-50 cursor-pointer"
        >
          {promoBusy ? '...' : 'Apply'}
        </button>
      </div>

      {/* Totals */}
      <div className="space-y-2 border-t border-[#E8E8E8] pt-4 text-xs sm:text-sm tabular-nums">
        <div className="flex justify-between text-[#6B7280]">
          <span>Subtotal</span>
          <span className="text-[#1F2937] font-medium">{formatMoney(subtotal, currency)}</span>
        </div>
        {discountAmount > 0 && (
          <div className="flex justify-between text-[#15803D]">
            <span>Discount ({appliedCode})</span>
            <span>-{formatMoney(discountAmount, currency)}</span>
          </div>
        )}
        <div className="flex justify-between text-[#6B7280]">
          <span>Shipping ({city})</span>
          <span className="text-[#1F2937] font-medium">
            {shippingCost === 0 ? 'FREE' : formatMoney(shippingCost, currency)}
          </span>
        </div>
        <div className="flex justify-between border-t border-[#E8E8E8] pt-3 text-base font-semibold text-[#1F2937]">
          <span>Total</span>
          <span>{formatMoney(grandTotal, currency)}</span>
        </div>
      </div>

      <div className="flex items-center gap-2 rounded-lg border border-[#E8E8E8] bg-white px-3 py-2.5 text-[11px] text-[#6B7280]">
        <ShieldCheck className="h-4 w-4 shrink-0 text-[#15803D]" />
        <span>Every order & payment receipt is verified directly in our store dashboard.</span>
      </div>
    </div>
  );

  const confirmedMeta = confirmedOrder
    ? getPaymentStatusMeta(confirmedOrder.payment_status, confirmedOrder.payment_method)
    : null;

  const manualWaUrl = confirmedOrder
    ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
        `Assalam-o-Alaikum Outfits By KD! My order is ${confirmedOrder.order_number} (${item.title}, ${item.variant_title} x${qty}) to ${confirmedOrder.city}. Total: ${formatMoney(confirmedOrder.total, currency)}.${
          confirmedOrder.payment_reference ? ` Payment TID: ${confirmedOrder.payment_reference}` : ''
        }`
      )}`
    : '#';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Express Checkout"
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="relative flex max-h-[94dvh] w-full max-w-[1040px] flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-[#E8E8E8] bg-white shadow-2xl">
        {/* Top Shopify-style Checkout Bar */}
        <div className="flex items-center justify-between gap-4 border-b border-[#E8E8E8] bg-white px-5 sm:px-7 py-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-sm sm:text-base font-semibold tracking-[0.14em] uppercase text-[#1F2937]">
              {settings?.logo_text || 'OUTFITS BY KD'}
            </span>
            <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-[#E8E8E8] bg-[#F7F7F8] px-2.5 py-0.5 text-[11px] font-medium text-[#6B7280]">
              <Lock className="h-3 w-3 text-[#15803D]" />
              Secure Checkout
            </span>
          </div>
          <button
            type="button"
            aria-label="Close checkout"
            disabled={submitting}
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E8E8E8] text-[#1F2937] hover:bg-[#F7F7F8] disabled:opacity-50 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto">
          {confirmedOrder && confirmedMeta ? (
            <div className="mx-auto max-w-lg px-6 py-10 text-center space-y-5">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#ECFDF5] border border-[#BBF7D0]">
                <CheckCircle2 className="h-7 w-7 text-[#15803D]" />
              </div>
              <div className="space-y-1.5">
                <p className="text-[11px] uppercase tracking-[0.2em] text-[#6B7280]">
                  Thank You, {confirmedOrder.name}
                </p>
                <h2 className="text-2xl font-semibold text-[#1F2937]">
                  Order {confirmedOrder.order_number} Confirmed
                </h2>
                <div className="pt-1">
                  <span
                    className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${
                      confirmedMeta.tone === 'success'
                        ? 'bg-[#ECFDF5] text-[#15803D] border border-[#BBF7D0]'
                        : 'bg-[#FEF9C3] text-[#854D0E] border border-[#FDE68A]'
                    }`}
                  >
                    {confirmedMeta.label}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-4 text-left text-xs space-y-2 tabular-nums">
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Item</span>
                  <span className="font-medium text-[#1F2937]">{item.title} ({item.variant_title}) × {qty}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">WhatsApp / Phone</span>
                  <span className="font-medium text-[#1F2937]">{confirmedOrder.phone}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Payment Method</span>
                  <span className="font-medium uppercase text-[#1F2937]">
                    {confirmedOrder.payment_method.replace('_', ' ')}
                  </span>
                </div>
                {confirmedOrder.payment_reference && (
                  <div className="flex justify-between">
                    <span className="text-[#6B7280]">Transaction ID (TID)</span>
                    <span className="font-mono font-semibold text-[#1F2937]">{confirmedOrder.payment_reference}</span>
                  </div>
                )}
                {confirmedOrder.proofUploaded && (
                  <div className="flex justify-between text-[#15803D]">
                    <span>Payment Receipt</span>
                    <span className="font-semibold">Screenshot Uploaded</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-[#E8E8E8] pt-2 text-sm font-semibold text-[#1F2937]">
                  <span>Total Amount</span>
                  <span>{formatMoney(confirmedOrder.total, currency)}</span>
                </div>
              </div>

              <p className="text-xs text-[#6B7280] leading-relaxed">
                {confirmedOrder.payment_status === 'awaiting_verification'
                  ? 'Your order and payment details are submitted. We will verify your transfer shortly and update your order status.'
                  : confirmedOrder.payment_status === 'cod'
                  ? 'Your Cash on Delivery order is confirmed. Pay when your parcel arrives.'
                  : 'Your order is reserved. Please complete transfer to our account or share your payment screenshot so we can dispatch your parcel.'}
              </p>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                <a
                  href={manualWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-[#E8E8E8] bg-white px-4 py-2.5 text-xs font-semibold text-[#1F2937] hover:bg-[#F7F7F8]"
                >
                  <MessageCircle className="h-4 w-4 text-[#15803D]" />
                  <span>Send on WhatsApp (Optional)</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate('/track-order');
                  }}
                  className="flex-1 min-h-[44px] rounded-lg border border-[#1F2937] bg-[#1F2937] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#374151] cursor-pointer"
                >
                  Track Order
                </button>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="text-xs font-medium text-[#6B7280] hover:text-[#1F2937] cursor-pointer"
              >
                Continue Shopping
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmitOrder} className="grid grid-cols-1 lg:grid-cols-12">
              {/* Mobile collapsible order summary */}
              <div className="lg:hidden border-b border-[#E8E8E8] bg-[#F7F7F8] px-5 py-3.5">
                <button
                  type="button"
                  onClick={() => setSummaryExpandedMobile((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-medium text-[#1F2937] cursor-pointer"
                >
                  <span>{summaryExpandedMobile ? 'Hide order summary' : 'Show order summary'}</span>
                  <span className="text-sm font-semibold tabular-nums">{formatMoney(grandTotal, currency)}</span>
                </button>
                {summaryExpandedMobile && (
                  <div className="pt-4">{renderOrderSummaryContent()}</div>
                )}
              </div>

              {/* Left Column: Customer Info, Address, Payment & Proof */}
              <div className="lg:col-span-7 px-5 sm:px-7 py-6 space-y-6">
                {/* 1. Contact */}
                <section className="space-y-3">
                  <h3 className="text-sm font-semibold text-[#1F2937]">1. Contact Details</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-[#374151]">Full Name *</span>
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Ali Raza"
                        className="w-full rounded-lg border border-[#E8E8E8] bg-white px-3 py-2.5 text-sm text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-[#374151]">WhatsApp / Mobile *</span>
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        onBlur={() => syncAbandoned()}
                        placeholder="03001234567"
                        className="w-full rounded-lg border border-[#E8E8E8] bg-white px-3 py-2.5 text-sm text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                      />
                      {phone.trim().length > 0 && !isValidPkMobile(phone) && (
                        <span className="block text-[11px] text-[#DC2626]">Format: 03XXXXXXXXX</span>
                      )}
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#374151]">Email (Optional)</span>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onBlur={() => syncAbandoned()}
                      placeholder="name@example.com"
                      className="w-full rounded-lg border border-[#E8E8E8] bg-white px-3 py-2.5 text-sm text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                    />
                  </label>
                </section>

                {/* 2. Shipping & Billing Address */}
                <section className="space-y-3 border-t border-[#E8E8E8] pt-5">
                  <h3 className="text-sm font-semibold text-[#1F2937]">2. Delivery & Billing Address</h3>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#374151]">Street Address, House / Flat *</span>
                    <input
                      type="text"
                      required
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="House 14, Street 6, Sector..."
                      className="w-full rounded-lg border border-[#E8E8E8] bg-white px-3 py-2.5 text-sm text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                    />
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-[#374151]">City *</span>
                      <select
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="w-full rounded-lg border border-[#E8E8E8] bg-white px-3 py-2.5 text-sm text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                      >
                        {shippingZones.map((z) => (
                          <option key={z.id} value={z.city}>
                            {z.city}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-[#374151]">Province</span>
                      <input
                        type="text"
                        value={province}
                        onChange={(e) => setProvince(e.target.value)}
                        className="w-full rounded-lg border border-[#E8E8E8] bg-white px-3 py-2.5 text-sm text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-[#374151]">Postal Code</span>
                      <input
                        type="text"
                        value={postalCode}
                        onChange={(e) => setPostalCode(e.target.value)}
                        placeholder="46000"
                        className="w-full rounded-lg border border-[#E8E8E8] bg-white px-3 py-2.5 text-sm text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                      />
                    </label>
                  </div>
                  {selectedZone && (
                    <div className="flex items-center justify-between rounded-lg border border-[#E8E8E8] bg-[#F7F7F8] px-3.5 py-2.5 text-xs">
                      <span className="flex items-center gap-2 text-[#1F2937]">
                        <Truck className="h-3.5 w-3.5" />
                        {selectedZone.name} ({selectedZone.estimated_days})
                      </span>
                      <span className="font-semibold tabular-nums text-[#1F2937]">
                        {shippingCost === 0 ? 'FREE' : formatMoney(shippingCost, currency)}
                      </span>
                    </div>
                  )}
                </section>

                {/* 3. Payment Method & Account Transfer Details */}
                <section className="space-y-3 border-t border-[#E8E8E8] pt-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#1F2937]">3. Payment</h3>
                    <span className="text-[11px] text-[#6B7280]">Transfer & verify directly</span>
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    {visiblePaymentOptions.map((opt) => {
                      const active = paymentMethod === opt.id;
                      return (
                        <label
                          key={opt.id}
                          className={`flex items-center gap-3 rounded-xl border px-3.5 py-3 transition-colors cursor-pointer ${
                            active
                              ? 'border-[#1F2937] bg-[#F7F7F8]'
                              : 'border-[#E8E8E8] bg-white hover:border-[#D1D5DB]'
                          }`}
                        >
                          <input
                            type="radio"
                            name="express_payment_method"
                            checked={active}
                            onChange={() => setPaymentMethod(opt.id)}
                            className="accent-[#1F2937]"
                          />
                          <div className="shrink-0">{opt.icon}</div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs sm:text-sm font-semibold text-[#1F2937]">{opt.label}</p>
                            <p className="text-[11px] text-[#6B7280]">{opt.subtitle}</p>
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  {renderTransferAccountBox()}

                  {/* Proof of Payment (TID + Screenshot) so Owner knows Paid vs Cart Only */}
                  {paymentMethod !== 'cod' && (
                    <div className="rounded-xl border border-[#E8E8E8] bg-white p-4 space-y-3">
                      <p className="text-xs font-semibold text-[#1F2937]">
                        Confirm Your Transfer (Optional now — recommended for fast dispatch)
                      </p>
                      <label className="block space-y-1">
                        <span className="text-[11px] text-[#6B7280]">
                          Transaction ID / Reference # (TID)
                        </span>
                        <input
                          type="text"
                          value={transactionId}
                          onChange={(e) => setTransactionId(e.target.value)}
                          placeholder="e.g. 8492019485 or IBFT Ref #"
                          className="w-full rounded-lg border border-[#E8E8E8] bg-white px-3 py-2 text-xs font-mono text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                        />
                      </label>

                      <div className="flex flex-wrap items-center gap-3">
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp,application/pdf"
                          onChange={handleReceiptPick}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-2 rounded-lg border border-dashed border-[#D1D5DB] bg-[#F7F7F8] px-3.5 py-2 text-xs font-medium text-[#1F2937] hover:border-[#1F2937] cursor-pointer"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          <span>{receiptFile ? 'Change Screenshot' : 'Upload Payment Screenshot'}</span>
                        </button>
                        {receiptFile && (
                          <div className="flex items-center gap-2 text-xs text-[#15803D]">
                            {receiptPreviewUrl && (
                              <img
                                src={receiptPreviewUrl}
                                alt="Receipt preview"
                                className="h-9 w-9 rounded border border-[#E8E8E8] object-cover"
                              />
                            )}
                            <span className="truncate max-w-[160px]">{receiptFile.name}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#374151]">Order Notes (Optional)</span>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Gate instructions or sizing note..."
                      className="w-full rounded-lg border border-[#E8E8E8] bg-white px-3 py-2 text-xs text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                    />
                  </label>
                </section>

                {formError && (
                  <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#DC2626]">
                    {formError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 rounded-lg border border-[#1F2937] bg-[#1F2937] px-6 py-3.5 text-xs font-semibold uppercase tracking-[0.14em] text-white hover:bg-[#374151] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Lock className="h-4 w-4" />
                  <span>
                    {submitting
                      ? 'Confirming Order...'
                      : paymentMethod === 'cod'
                      ? `Confirm COD Order · ${formatMoney(grandTotal, currency)}`
                      : transactionId.trim() || receiptFile
                      ? `Confirm Order & Submit Payment · ${formatMoney(grandTotal, currency)}`
                      : `Complete Order · ${formatMoney(grandTotal, currency)}`}
                  </span>
                </button>
              </div>

              {/* Right Column: Sticky Shopify Order Summary (Desktop) */}
              <aside className="hidden lg:block lg:col-span-5 border-l border-[#E8E8E8] bg-[#F7F7F8] px-7 py-6">
                <div className="sticky top-0 space-y-4">
                  <h3 className="text-sm font-semibold text-[#1F2937]">Order Summary</h3>
                  {renderOrderSummaryContent()}
                </div>
              </aside>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
