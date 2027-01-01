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
  Smartphone,
  Tag,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { apiFetch } from '../../utils/api';
import { formatMoney, trackAnalyticsEvent } from '../../utils/format';
import { buildImageSrcSet } from '../../utils/imageOptimize';
import {
  getPaymentStatusMeta,
  isValidPkMobile,
  normalizePkMobile,
  saveOrderPaymentToken,
} from '../../utils/paymentHelpers';
import { markReturningOrderPopupHandled, saveRecentCustomerOrder } from '../../utils/recentOrder';
import { OrderDetailsModal } from '../storefront/OrderDetailsModal';

export const SAVED_CUSTOMER_DETAILS_KEY = 'obkd_saved_customer_details_v1';

export interface SavedCustomerDetails {
  name: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  province: string;
  postalCode: string;
}

export function readSavedCustomerDetails(): SavedCustomerDetails | null {
  try {
    const raw = window.localStorage.getItem(SAVED_CUSTOMER_DETAILS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      name: String(parsed.name || ''),
      phone: String(parsed.phone || ''),
      email: String(parsed.email || ''),
      address: String(parsed.address || ''),
      city: String(parsed.city || ''),
      province: String(parsed.province || ''),
      postalCode: String(parsed.postalCode || ''),
    };
  } catch {
    return null;
  }
}

export function writeSavedCustomerDetails(details: SavedCustomerDetails | null): void {
  try {
    if (!details) {
      window.localStorage.removeItem(SAVED_CUSTOMER_DETAILS_KEY);
    } else {
      window.localStorage.setItem(SAVED_CUSTOMER_DETAILS_KEY, JSON.stringify(details));
    }
  } catch {
    // ignore quota errors
  }
}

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
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState(shippingZones[0]?.city || 'Lahore');
  const [province, setProvince] = useState(shippingZones[0]?.province || 'Punjab');
  const [postalCode, setPostalCode] = useState('');
  const [notes, setNotes] = useState('');
  const [saveDetails, setSaveDetails] = useState(true);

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

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [detailsModalOpen, setDetailsModalOpen] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<{
    order_number: string;
    subtotal: number;
    shipping_total: number;
    discount_total: number;
    total: number;
    payment_method: string;
    payment_status: string;
    payment_reference?: string;
    proofUploaded?: boolean;
    address: string;
    city: string;
    province: string;
    name: string;
    phone: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const idempotencyKeyRef = useRef('');

  // Load saved details & reset state when opening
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
    idempotencyKeyRef.current = `exp_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

    const saved = readSavedCustomerDetails();
    if (saved) {
      if (saved.name) setName(saved.name);
      if (saved.phone) setPhone(saved.phone);
      if (saved.email) setEmail(saved.email);
      if (saved.address) setAddress(saved.address);
      if (saved.city) setCity(saved.city);
      if (saved.province) setProvince(saved.province);
      if (saved.postalCode) setPostalCode(saved.postalCode);
      setSaveDetails(true);
    } else {
      if (customer?.name) setName(customer.name);
      if (customer?.phone) setPhone(customer.phone);
      if (customer?.email) setEmail(customer.email);
    }
  }, [open, item?.variant_id, item?.title, customer]);

  // Body scroll lock + Escape key
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, submitting, onClose]);

  useEffect(() => {
    return () => {
      if (receiptPreviewUrl) URL.revokeObjectURL(receiptPreviewUrl);
    };
  }, [receiptPreviewUrl]);

  const selectedZone = useMemo(() => {
    const cityLc = city.trim().toLowerCase();
    return (
      shippingZones.find((z) => String(z.city || '').trim().toLowerCase() === cityLc) ||
      shippingZones.find((z) => ['all', 'other', 'nationwide'].includes(String(z.city || '').trim().toLowerCase())) ||
      shippingZones[shippingZones.length - 1]
    );
  }, [city, shippingZones]);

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

  const syncAbandoned = (overridePhone?: string, overrideEmail?: string) => {
    if (!item) return;
    const p = (overridePhone ?? phone).trim();
    const em = (overrideEmail ?? email).trim();
    const sid = guestSessionId || p || em || `guest_${idempotencyKeyRef.current}`;
    apiFetch('/api/cart/sync', {
      method: 'POST',
      body: JSON.stringify({
        session_id: sid,
        email: em || undefined,
        phone: p || undefined,
        subtotal: item.price * qty,
        items: [{ ...item, quantity: qty }],
      }),
    }).catch(() => {});
  };

  if (!open || !item) return null;

  const subtotal = item.price * qty;
  const freeThreshold = Number(selectedZone?.free_shipping_above ?? settings?.free_shipping_threshold ?? 5000);
  const weight = (item.weight || 0.6) * qty;
  const shippingCost =
    freeShippingCode || (freeThreshold > 0 && subtotal >= freeThreshold)
      ? 0
      : Math.round((selectedZone?.base_rate ?? 250) + Math.max(0, Math.ceil(weight - 1)) * (selectedZone?.rate_per_kg ?? 50));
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
      label: 'EasyPaisa',
      subtitle: 'Direct mobile wallet transfer',
      icon: <Smartphone className="h-4 w-4 text-[var(--text)]" />,
      enabled: pm?.easypaisa !== false,
    },
    {
      id: 'jazzcash',
      label: 'JazzCash',
      subtitle: 'Direct mobile wallet transfer',
      icon: <Smartphone className="h-4 w-4 text-[var(--text)]" />,
      enabled: pm?.jazzcash !== false,
    },
    {
      id: 'bank_transfer',
      label: 'Bank / IBFT / Raast',
      subtitle: 'Pay via Bank App or Card Transfer',
      icon: <CreditCard className="h-4 w-4 text-[var(--text)]" />,
      enabled: pm?.bank_transfer !== false || Boolean(pm?.card),
    },
    {
      id: 'cod',
      label: 'Cash on Delivery',
      subtitle: 'Pay when your parcel arrives',
      icon: <Landmark className="h-4 w-4 text-[var(--text-muted)]" />,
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
          subtotal,
          city,
          email: email.trim(),
          phone: normalizePkMobile(phone),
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

    if (saveDetails) {
      writeSavedCustomerDetails({
        name: name.trim(),
        phone: normalizedPhone,
        email: email.trim(),
        address: address.trim(),
        city,
        province,
        postalCode: postalCode.trim(),
      });
    } else {
      writeSavedCustomerDetails(null);
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        order?: any;
        orderNumber?: string;
        order_number?: string;
        subtotal?: number;
        shipping_total?: number;
        discount_total?: number;
        total?: number;
        payment_status?: string;
        payment_token?: string;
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
          save_address: saveDetails,
          payment_method: paymentMethod,
          payment_reference: trimmedRef || undefined,
          payment_submitted: hasSubmittedProof,
          discount_code: appliedCode || undefined,
          discount_total: discountAmount,
          shipping_total: shippingCost,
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
      const token = res?.order?.payment_token || res?.payment_token;
      if (token) saveOrderPaymentToken(orderNumber, token);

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
          // non-blocking
        }
      }

      const finalStatus =
        paymentMethod === 'cod'
          ? 'cod'
          : proofUploaded || hasSubmittedProof
          ? 'awaiting_verification'
          : res?.payment_status || 'pending';

      const finalShipping = Number(res?.shipping_total ?? res?.order?.shipping_total ?? shippingCost);
      const finalDiscount = Number(res?.discount_total ?? res?.order?.discount_total ?? discountAmount);
      const finalTotal = Number(res?.total ?? res?.order?.total ?? Math.max(0, subtotal - finalDiscount) + finalShipping);

      trackAnalyticsEvent('purchase', {
        transaction_id: orderNumber,
        currency: 'PKR',
        value: finalTotal,
      });

      saveRecentCustomerOrder({
        order_number: orderNumber,
        phone: normalizedPhone,
        email: email.trim() || undefined,
        placed_at: new Date().toISOString(),
        total: finalTotal,
        payment_status: finalStatus,
        payment_method: paymentMethod,
      });
      markReturningOrderPopupHandled();

      refreshBootstrap().catch(() => {});
      onOrderPlaced?.(orderNumber);

      setConfirmedOrder({
        order_number: orderNumber,
        subtotal,
        shipping_total: finalShipping,
        discount_total: finalDiscount,
        total: finalTotal,
        payment_method: paymentMethod,
        payment_status: finalStatus,
        payment_reference: trimmedRef || undefined,
        proofUploaded,
        address: address.trim(),
        city,
        province,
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
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[var(--text)]">EasyPaisa Account</span>
            <span className="font-bold text-[var(--text)] tabular-nums">{formatMoney(grandTotal, currency)}</span>
          </div>
          {epNo ? (
            <div className="flex items-center justify-between gap-2 rounded-[calc(var(--radius)-4px)] border border-[var(--border)] bg-[var(--white)] px-2.5 py-1.5">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[var(--text)] truncate">{epTitle}</p>
                <p className="font-mono text-[var(--text)]">{epNo}</p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(epNo, 'easypaisa_no')}
                className="inline-flex items-center gap-1 rounded-[calc(var(--radius)-4px)] border border-[var(--border)] px-2 py-1 text-[10px] font-medium text-[var(--text)] hover:bg-[var(--off-white)] cursor-pointer"
              >
                {copiedField === 'easypaisa_no' ? <Check className="h-3 w-3 text-[var(--text)]" /> : <Copy className="h-3 w-3" />}
                <span>{copiedField === 'easypaisa_no' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          ) : (
            <p className="text-[11px] text-[var(--text-muted)]">
              Send via Bank Transfer or contact <span className="font-mono font-semibold text-[var(--text)]">{settings?.contact_phone || '+923709317114'}</span>.
            </p>
          )}
        </div>
      );
    }

    if (paymentMethod === 'jazzcash') {
      const jcNo = bank?.jazzcash_no?.trim() || '';
      const jcTitle = bank?.jazzcash_title?.trim() || bank?.account_title || settings?.store_name || 'Outfits By KD';
      return (
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[var(--text)]">JazzCash Account</span>
            <span className="font-bold text-[var(--text)] tabular-nums">{formatMoney(grandTotal, currency)}</span>
          </div>
          {jcNo ? (
            <div className="flex items-center justify-between gap-2 rounded-[calc(var(--radius)-4px)] border border-[var(--border)] bg-[var(--white)] px-2.5 py-1.5">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[var(--text)] truncate">{jcTitle}</p>
                <p className="font-mono text-[var(--text)]">{jcNo}</p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(jcNo, 'jazzcash_no')}
                className="inline-flex items-center gap-1 rounded-[calc(var(--radius)-4px)] border border-[var(--border)] px-2 py-1 text-[10px] font-medium text-[var(--text)] hover:bg-[var(--off-white)] cursor-pointer"
              >
                {copiedField === 'jazzcash_no' ? <Check className="h-3 w-3 text-[var(--text)]" /> : <Copy className="h-3 w-3" />}
                <span>{copiedField === 'jazzcash_no' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          ) : (
            <p className="text-[11px] text-[var(--text-muted)]">
              Send via Bank Transfer or contact <span className="font-mono font-semibold text-[var(--text)]">{settings?.contact_phone || '+923709317114'}</span>.
            </p>
          )}
        </div>
      );
    }

    const acctNo = bank?.account_no?.trim() || '';
    const iban = bank?.iban?.trim() || '';
    return (
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-3 space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-[var(--text)]">{bank?.bank_name || 'Bank Account'}</span>
          <span className="font-bold text-[var(--text)] tabular-nums">{formatMoney(grandTotal, currency)}</span>
        </div>
        <div className="flex items-center justify-between gap-2 rounded-[calc(var(--radius)-4px)] border border-[var(--border)] bg-[var(--white)] px-2.5 py-1.5">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[var(--text)] truncate">{bank?.account_title || settings?.store_name || 'Outfits By KD'}</p>
            {acctNo && <p className="font-mono text-[var(--text)] break-all">{acctNo}</p>}
          </div>
          {acctNo && (
            <button
              type="button"
              onClick={() => handleCopy(acctNo, 'acct_no')}
              className="inline-flex shrink-0 items-center gap-1 rounded-[calc(var(--radius)-4px)] border border-[var(--border)] px-2 py-1 text-[10px] font-medium text-[var(--text)] hover:bg-[var(--off-white)] cursor-pointer"
            >
              {copiedField === 'acct_no' ? <Check className="h-3 w-3 text-[var(--text)]" /> : <Copy className="h-3 w-3" />}
              <span>{copiedField === 'acct_no' ? 'Copied' : 'Copy'}</span>
            </button>
          )}
        </div>
        {iban && (
          <div className="flex items-center justify-between gap-2 rounded-[calc(var(--radius)-4px)] border border-[var(--border)] bg-[var(--white)] px-2.5 py-1.5">
            <span className="font-mono text-[11px] text-[var(--text)] break-all">{iban}</span>
            <button
              type="button"
              onClick={() => handleCopy(iban, 'iban')}
              className="inline-flex shrink-0 items-center gap-1 rounded-[calc(var(--radius)-4px)] border border-[var(--border)] px-2 py-1 text-[10px] font-medium text-[var(--text)] hover:bg-[var(--off-white)] cursor-pointer"
            >
              {copiedField === 'iban' ? <Check className="h-3 w-3 text-[var(--text)]" /> : <Copy className="h-3 w-3" />}
              <span>{copiedField === 'iban' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  const confirmedMeta = confirmedOrder
    ? getPaymentStatusMeta(confirmedOrder.payment_status, confirmedOrder.payment_method)
    : null;

  const isPaidLike =
    confirmedOrder &&
    (confirmedOrder.payment_status === 'paid' ||
      confirmedOrder.payment_status === 'awaiting_verification' ||
      Boolean(confirmedOrder.payment_reference) ||
      Boolean(confirmedOrder.proofUploaded));

  const manualWaUrl = confirmedOrder
    ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
        `Assalam-o-Alaikum Outfits By KD! Order ${confirmedOrder.order_number} (${item.title}, ${item.variant_title} x${qty}) to ${confirmedOrder.address}, ${confirmedOrder.city}. Total: ${formatMoney(confirmedOrder.total, currency)}.${
          confirmedOrder.payment_reference ? ` Payment TID: ${confirmedOrder.payment_reference}` : ''
        }`
      )}`
    : '#';

  // Compact Order Confirmation Popup (small centered modal on laptop, standard on mobile)
  if (confirmedOrder && confirmedMeta) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Order Confirmation"
        className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 md:backdrop-blur-[2px] p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="relative w-full max-w-[390px] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] p-5 sm:p-6 shadow-[var(--shadow-hover)] space-y-4">
          <button
            type="button"
            aria-label="Close confirmation"
            onClick={onClose}
            className="keep-round absolute right-3.5 top-3.5 flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--off-white)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="flex flex-col items-center text-center gap-2">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--beige)] border border-[var(--border)]">
              <CheckCircle2 className="h-6 w-6 text-[var(--text)]" />
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-[0.16em] text-[var(--text-muted)]">Order Placed</p>
              <h2 className="text-lg font-semibold text-[var(--text)]">{confirmedOrder.order_number}</h2>
            </div>
            <span
              className={`inline-flex items-center rounded-[var(--radius)] px-2.5 py-0.5 text-[11px] font-semibold border ${
                confirmedOrder.payment_status === 'paid' || isPaidLike
                  ? 'bg-[var(--off-white)] text-[var(--text)] border-[var(--border)]'
                  : 'bg-[var(--beige)] text-[var(--text)] border-[var(--border)]'
              }`}
            >
              {confirmedOrder.payment_status === 'cod'
                ? 'Confirmed · COD (Pending Delivery)'
                : confirmedOrder.payment_status === 'paid'
                ? 'Paid'
                : confirmedOrder.payment_status === 'awaiting_verification'
                ? 'Paid · Verification Pending'
                : 'Payment Pending'}
            </span>
          </div>

          <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-3.5 text-xs space-y-1.5 tabular-nums">
            <div className="flex justify-between gap-2">
              <span className="text-[var(--text-muted)]">Name</span>
              <span className="font-medium text-[var(--text)] text-right truncate">{confirmedOrder.name}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--text-muted)]">Phone</span>
              <span className="font-medium text-[var(--text)] text-right">{confirmedOrder.phone}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--text-muted)] shrink-0">Location</span>
              <span className="font-medium text-[var(--text)] text-right line-clamp-2">
                {confirmedOrder.address}, {confirmedOrder.city}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--text-muted)]">Item</span>
              <span className="font-medium text-[var(--text)] text-right truncate">
                {item.title} × {qty}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--text-muted)]">Shipping</span>
              <span className="font-medium text-[var(--text)]">
                {confirmedOrder.shipping_total === 0 ? 'FREE' : formatMoney(confirmedOrder.shipping_total, currency)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--text-muted)]">Method</span>
              <span className="font-medium uppercase text-[var(--text)]">
                {confirmedOrder.payment_method.replace('_', ' ')}
              </span>
            </div>
            <div className="flex justify-between gap-2 border-t border-[var(--border)] pt-2 text-sm font-bold text-[var(--text)]">
              <span>Total</span>
              <span>{formatMoney(confirmedOrder.total, currency)}</span>
            </div>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setDetailsModalOpen(true)}
              className="w-full min-h-[42px] rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--dark)] px-3 text-xs font-semibold text-[var(--white)] hover:opacity-90 cursor-pointer"
            >
              View Details
            </button>
            <div className="grid grid-cols-2 gap-2">
              <a
                href={manualWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-[var(--radius)] border border-[var(--dark)] bg-transparent px-3 text-xs font-semibold text-[var(--text)] hover:bg-[var(--off-white)]"
              >
                <MessageCircle className="h-3.5 w-3.5 text-[var(--text)]" />
                <span>WhatsApp</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  setDetailsModalOpen(false);
                  onClose();
                }}
                className="min-h-[40px] rounded-[var(--radius)] border border-[var(--dark)] bg-transparent px-3 text-xs font-semibold text-[var(--text)] hover:bg-[var(--off-white)] cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
        <OrderDetailsModal
          open={detailsModalOpen}
          orderRef={{
            order_number: confirmedOrder.order_number,
            phone: confirmedOrder.phone,
            email: email.trim() || undefined,
          }}
          fallbackOrder={{
            ...confirmedOrder,
            shipping_address: {
              name: confirmedOrder.name,
              phone: confirmedOrder.phone,
              address_line: confirmedOrder.address,
              city: confirmedOrder.city,
              province: confirmedOrder.province,
            },
            items: [
              {
                title: item.title,
                variant_title: item.variant_title,
                price: item.price,
                quantity: qty,
                image: item.image,
              },
            ],
          }}
          onClose={() => setDetailsModalOpen(false)}
        />
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Express Checkout"
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/50 md:backdrop-blur-[2px] p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      {/* Compact Centered Checkout Modal (full-width sheet on mobile, compact 480px card on desktop) */}
      <div className="relative flex max-h-[92dvh] w-full sm:max-w-[480px] flex-col overflow-hidden rounded-t-[var(--radius)] sm:rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] shadow-[var(--shadow-hover)]">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--white)] px-4 sm:px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Lock className="h-3.5 w-3.5 text-[var(--text)] shrink-0" />
            <span className="text-sm font-semibold tracking-[0.06em] uppercase text-[var(--text)] truncate">
              Quick Checkout
            </span>
          </div>
          <button
            type="button"
            aria-label="Close checkout"
            disabled={submitting}
            onClick={onClose}
            className="keep-round inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text)] hover:bg-[var(--off-white)] disabled:opacity-50 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Compact Single-Column Scrollable Form */}
        <form onSubmit={handleSubmitOrder} className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {/* Compact Selected Item Row */}
          <div className="flex items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-2.5">
            <div className="h-12 w-12 shrink-0 rounded-[calc(var(--radius)-4px)] border border-[var(--border)] bg-[var(--white)] p-0.5 flex items-center justify-center">
              {item.image ? (
                <img
                  src={item.image}
                  srcSet={buildImageSrcSet(item.image)}
                  sizes="48px"
                  alt={item.title}
                  width={48}
                  height={48}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-contain"
                  referrerPolicy="no-referrer"
                />
              ) : null}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-[var(--text)] truncate">{item.title}</p>
              <p className="text-[11px] text-[var(--text-muted)] truncate">{item.variant_title}</p>
            </div>
            <div className="inline-flex items-center rounded-[calc(var(--radius)-4px)] border border-[var(--border)] bg-[var(--white)] shrink-0">
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                className="px-1.5 py-1 text-[var(--text)] hover:bg-[var(--off-white)] cursor-pointer"
              >
                <Minus className="h-3 w-3" />
              </button>
              <span className="px-2 text-xs font-semibold tabular-nums text-[var(--text)]">{qty}</span>
              <button
                type="button"
                aria-label="Increase quantity"
                onClick={() => setQty((q) => Math.min(20, q + 1))}
                className="px-1.5 py-1 text-[var(--text)] hover:bg-[var(--off-white)] cursor-pointer"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
          </div>

          {/* 1. Contact Details */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">Contact Details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--text)]">Full Name *</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your Name"
                  className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-3 py-2 text-sm text-[var(--text)] focus:border-[var(--dark)] focus:outline-none"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--text)]">WhatsApp / Phone *</span>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  onBlur={() => syncAbandoned()}
                  placeholder="03001234567"
                  className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-3 py-2 text-sm text-[var(--text)] focus:border-[var(--dark)] focus:outline-none"
                />
                {phone.trim().length > 0 && !isValidPkMobile(phone) && (
                  <span className="block text-[10px] font-medium text-[var(--text)]">Format: 03XXXXXXXXX</span>
                )}
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--text)]">Email (Optional)</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={() => syncAbandoned()}
                placeholder="name@example.com"
                className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-3 py-2 text-sm text-[var(--text)] focus:border-[var(--dark)] focus:outline-none"
              />
            </label>
          </section>

          {/* 2. Delivery Location */}
          <section className="space-y-2.5 border-t border-[var(--border)] pt-3.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">Delivery Location</h3>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--text)]">Street Address, House / Flat *</span>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="House 14, Street 6, Sector..."
                className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-3 py-2 text-sm text-[var(--text)] focus:border-[var(--dark)] focus:outline-none"
              />
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--text)]">Province</span>
                <input
                  type="text"
                  value={province}
                  onChange={(e) => setProvince(e.target.value)}
                  className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-2.5 py-2 text-sm text-[var(--text)] focus:border-[var(--dark)] focus:outline-none"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--text)]">City *</span>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-2.5 py-2 text-sm text-[var(--text)] focus:border-[var(--dark)] focus:outline-none"
                >
                  {shippingZones.map((z) => (
                    <option key={z.id} value={z.city}>
                      {z.city}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1 col-span-2 sm:col-span-1">
                <span className="text-[11px] font-medium text-[var(--text)]">Postal Code</span>
                <input
                  type="text"
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  placeholder="46000"
                  className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-2.5 py-2 text-sm text-[var(--text)] focus:border-[var(--dark)] focus:outline-none"
                />
              </label>
            </div>

            {selectedZone && (
              <div className="flex items-center justify-between rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] px-3 py-2 text-xs">
                <span className="flex items-center gap-1.5 text-[var(--text)] truncate">
                  <Truck className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Shipping · {city} ({selectedZone.estimated_days})</span>
                </span>
                <span className="font-bold tabular-nums text-[var(--text)] shrink-0">
                  {shippingCost === 0 ? 'FREE' : formatMoney(shippingCost, currency)}
                </span>
              </div>
            )}

            {/* Permanent save details checkbox */}
            <label className="flex items-center gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-3 py-2 text-xs text-[var(--text)] cursor-pointer hover:bg-[var(--off-white)]">
              <input
                type="checkbox"
                checked={saveDetails}
                onChange={(e) => setSaveDetails(e.target.checked)}
                className="h-4 w-4 rounded accent-[var(--dark)] cursor-pointer"
              />
              <span>Save my details permanently for future orders</span>
            </label>
          </section>

          {/* 3. Payment Method */}
          <section className="space-y-2.5 border-t border-[var(--border)] pt-3.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">Payment Method</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {visiblePaymentOptions.map((opt) => {
                const active = paymentMethod === opt.id;
                return (
                  <label
                    key={opt.id}
                    className={`flex items-center gap-2.5 rounded-[var(--radius)] border px-3 py-2.5 transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--dark)] bg-[var(--off-white)]'
                        : 'border-[var(--border)] bg-[var(--white)] hover:border-[var(--dark)]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="express_payment_method"
                      checked={active}
                      onChange={() => setPaymentMethod(opt.id)}
                      className="accent-[var(--dark)]"
                    />
                    <div className="shrink-0">{opt.icon}</div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--text)] truncate">{opt.label}</p>
                      <p className="text-[10px] text-[var(--text-muted)] truncate">{opt.subtitle}</p>
                    </div>
                  </label>
                );
              })}
            </div>

            {renderTransferAccountBox()}

            {paymentMethod !== 'cod' && (
              <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] p-3 space-y-2.5">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--text)]">
                    Transaction ID / Ref # (Optional now)
                  </span>
                  <input
                    type="text"
                    value={transactionId}
                    onChange={(e) => setTransactionId(e.target.value)}
                    placeholder="e.g. 8492019485"
                    className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-3 py-2 text-xs font-mono text-[var(--text)] focus:border-[var(--dark)] focus:outline-none"
                  />
                </label>

                <div className="flex flex-wrap items-center gap-2.5">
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
                    className="inline-flex items-center gap-1.5 rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--off-white)] px-3 py-1.5 text-[11px] font-medium text-[var(--text)] hover:border-[var(--dark)] cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{receiptFile ? 'Change Screenshot' : 'Upload Payment Proof'}</span>
                  </button>
                  {receiptFile && (
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--text)] font-medium">
                      {receiptPreviewUrl && (
                        <img
                          src={receiptPreviewUrl}
                          alt="Receipt preview"
                          width={28}
                          height={28}
                          loading="lazy"
                          decoding="async"
                          className="h-7 w-7 rounded border border-[var(--border)] object-cover"
                        />
                      )}
                      <span className="truncate max-w-[140px]">{receiptFile.name}</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--text)]">Order Note (Optional)</span>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Gate instructions or sizing note..."
                className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-3 py-2 text-xs text-[var(--text)] focus:border-[var(--dark)] focus:outline-none"
              />
            </label>
          </section>

          {/* Compact Promo + Inline Price Breakdown (No bloated sidebar summary) */}
          <div className="border-t border-[var(--border)] pt-3.5 space-y-2.5">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Tag className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  placeholder="Promo code"
                  className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] pl-8 pr-2.5 py-1.5 text-xs text-[var(--text)] focus:border-[var(--dark)] focus:outline-none"
                />
              </div>
              <button
                type="button"
                disabled={promoBusy || !promoCode.trim()}
                onClick={handleApplyPromo}
                className="rounded-[var(--radius)] border border-[var(--dark)] bg-transparent px-3 py-1.5 text-xs font-semibold text-[var(--text)] hover:bg-[var(--off-white)] disabled:opacity-50 cursor-pointer"
              >
                {promoBusy ? '...' : 'Apply'}
              </button>
            </div>

            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] px-3 py-2.5 space-y-1 text-xs tabular-nums">
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>Item Total</span>
                <span className="text-[var(--text)]">{formatMoney(subtotal, currency)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-[var(--text)] font-medium">
                  <span>Discount ({appliedCode})</span>
                  <span>-{formatMoney(discountAmount, currency)}</span>
                </div>
              )}
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>Shipping ({city})</span>
                <span className="text-[var(--text)]">
                  {shippingCost === 0 ? 'FREE' : formatMoney(shippingCost, currency)}
                </span>
              </div>
              <div className="flex justify-between border-t border-[var(--border)] pt-1.5 text-sm font-bold text-[var(--text)]">
                <span>Total</span>
                <span>{formatMoney(grandTotal, currency)}</span>
              </div>
            </div>
          </div>

          {formError && (
            <div className="rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--beige)] px-3 py-2.5 text-xs font-medium text-[var(--text)]">
              {formError}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--dark)] px-5 py-3 text-xs font-semibold uppercase tracking-[0.12em] text-[var(--white)] hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed transition-opacity cursor-pointer"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>
              {submitting
                ? 'Placing Order...'
                : `Complete Order · ${formatMoney(grandTotal, currency)}`}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
