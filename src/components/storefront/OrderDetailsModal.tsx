import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Check,
  Loader2,
  MapPin,
  MessageCircle,
  Package,
  RefreshCw,
  Truck,
  X,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatMoney } from '../../utils/format';

export interface OrderDetailsRef {
  order_number: string;
  phone?: string;
  email?: string;
}

interface OrderDetailsModalProps {
  open: boolean;
  orderRef: OrderDetailsRef | null;
  fallbackOrder?: any;
  onClose: () => void;
}

const TRACK_STEPS = ['placed', 'confirmed', 'packed', 'shipped', 'delivered'] as const;

function normalizeStatusStep(status?: string): number {
  const s = String(status || 'placed').toLowerCase();
  if (s === 'cancelled' || s === 'refunded') return -1;
  if (s === 'delivered' || s === 'completed') return 4;
  if (s === 'shipped' || s === 'in_transit' || s === 'out_for_delivery') return 3;
  if (s === 'packed' || s === 'processing') return 2;
  if (s === 'confirmed') return 1;
  return 0;
}

function getPaymentBadge(paymentStatus?: string, paymentMethod?: string) {
  const st = String(paymentStatus || '').toLowerCase();
  const method = String(paymentMethod || '').toLowerCase();
  if (st === 'paid') {
    return { label: 'Paid', className: 'bg-[var(--dark)] text-[var(--white)] border-[var(--dark)]' };
  }
  if (st === 'awaiting_verification') {
    return { label: 'Pending Verification', className: 'bg-[var(--beige)] text-[var(--text)] border-[var(--border)]' };
  }
  if (st === 'failed' || st === 'rejected') {
    return { label: 'Failed', className: 'bg-[var(--beige)] text-[var(--text)] border-[var(--dark)]' };
  }
  if (st === 'refunded') {
    return { label: 'Refunded', className: 'bg-[var(--off-white)] text-[var(--text-muted)] border-[var(--border)]' };
  }
  if (method === 'cod') {
    return { label: 'COD (Pending Delivery)', className: 'bg-[var(--beige)] text-[var(--text)] border-[var(--border)]' };
  }
  return { label: 'Pending', className: 'bg-[var(--beige)] text-[var(--text)] border-[var(--border)]' };
}

function parseAddress(raw: any): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw)) || {};
  } catch {
    return { address_line: String(raw) };
  }
}

export function OrderDetailsModal({ open, orderRef, fallbackOrder, onClose }: OrderDetailsModalProps) {
  const { settings, currency, navigate } = useStore();
  const [liveOrder, setLiveOrder] = useState<any | null>(null);
  const [items, setItems] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedTracking, setCopiedTracking] = useState(false);

  const fetchLive = useCallback(async () => {
    if (!orderRef?.order_number) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/orders/track', {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-cache',
        },
        body: JSON.stringify({
          order_number: orderRef.order_number,
          phone: orderRef.phone || undefined,
          email: orderRef.email || undefined,
          contact: orderRef.phone || orderRef.email || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Could not refresh live order status.');
      }
      const orderData = data?.order || data;
      setLiveOrder(orderData);
      setItems(Array.isArray(data?.items) ? data.items : Array.isArray(orderData?.items) ? orderData.items : []);
      setEvents(Array.isArray(data?.events) ? data.events : Array.isArray(orderData?.events) ? orderData.events : []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load latest status.');
    } finally {
      setLoading(false);
    }
  }, [orderRef?.order_number, orderRef?.phone, orderRef?.email]);

  useEffect(() => {
    if (!open || !orderRef?.order_number) return;
    setLiveOrder(null);
    setItems([]);
    setEvents([]);
    setError('');
    fetchLive();
  }, [open, orderRef?.order_number, fetchLive]);

  if (!open || !orderRef?.order_number) return null;

  const order = liveOrder || fallbackOrder || { order_number: orderRef.order_number };
  const addr = parseAddress(order.shipping_address);
  const displayItems =
    items.length > 0 ? items : Array.isArray(fallbackOrder?.items) ? fallbackOrder.items : [];
  const paymentBadge = getPaymentBadge(order.payment_status, order.payment_method);
  const orderStatus = String(order.order_status || 'placed').toLowerCase();
  const isCancelled = orderStatus === 'cancelled' || orderStatus === 'refunded';
  const stepIndex = normalizeStatusStep(order.order_status);
  const trackingNumber = String(order.tracking_number || '').trim();
  const courier = String(order.courier || '').trim();
  const customerName = addr.name || order.customer_name || fallbackOrder?.name || 'Customer';
  const customerPhone = order.phone || addr.phone || orderRef.phone || '';
  const customerEmail =
    order.email && !String(order.email).endsWith('@outfitsbykd.local')
      ? String(order.email)
      : orderRef.email && !String(orderRef.email).endsWith('@outfitsbykd.local')
      ? String(orderRef.email)
      : '';
  const addressLine = addr.address_line || addr.address || fallbackOrder?.address || '';
  const cityProvince = [addr.city || fallbackOrder?.city, addr.province || fallbackOrder?.province]
    .filter(Boolean)
    .join(', ');
  const isUnpaidNonCod =
    String(order.payment_method || '').toLowerCase() !== 'cod' &&
    String(order.payment_status || 'pending').toLowerCase() === 'pending';

  const waNum = (settings?.whatsapp_number || '923709317114').replace(/[^0-9]/g, '') || '923709317114';
  const waUrl = `https://wa.me/${waNum}?text=${encodeURIComponent(
    `Assalam-o-Alaikum Outfits By KD! Checking on my order ${order.order_number}.`
  )}`;

  const handleCopyTracking = () => {
    if (!trackingNumber) return;
    navigator.clipboard?.writeText(trackingNumber).catch(() => {});
    setCopiedTracking(true);
    setTimeout(() => setCopiedTracking(false), 1800);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Order Details and Tracking"
      className="fixed inset-0 z-[105] flex items-end sm:items-center justify-center bg-[#171717]/45 md:backdrop-blur-[2px] p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative flex max-h-[92vh] w-full sm:max-w-[520px] flex-col rounded-t-[var(--radius)] sm:rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] shadow-[var(--shadow-hover)] overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--text-muted)]">Order Details &amp; Tracking</p>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[var(--text)] font-mono">{order.order_number}</h2>
              <span className={`inline-flex items-center rounded-[var(--radius)] border px-2.5 py-0.5 text-[11px] font-semibold ${paymentBadge.className}`}>
                {paymentBadge.label}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={fetchLive}
              disabled={loading}
              aria-label="Refresh order status"
              title="Refresh live status"
              className="keep-round flex h-8 w-8 items-center justify-center border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--off-white)] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close order details"
              className="keep-round flex h-8 w-8 items-center justify-center border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--off-white)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {loading && !liveOrder && (
            <div className="flex items-center gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] px-3 py-2 text-xs text-[var(--text-muted)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Checking latest payment &amp; tracking status…</span>
            </div>
          )}

          {error && (
            <div className="rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--beige)] px-3 py-2 text-xs text-[var(--text)]">
              {error}
            </div>
          )}

          {/* Tracking Progress */}
          <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                <Truck className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                Order Tracking
              </span>
              <span className="text-[11px] font-medium capitalize text-[var(--text-muted)]">
                {orderStatus.replace(/_/g, ' ')}
              </span>
            </div>

            {isCancelled ? (
              <p className="rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--beige)] px-3 py-2 text-xs font-medium text-[var(--text)] capitalize">
                This order is currently {orderStatus}.
              </p>
            ) : (
              <div className="grid grid-cols-5 gap-1">
                {TRACK_STEPS.map((step, idx) => {
                  const done = idx <= stepIndex;
                  return (
                    <div key={step} className="flex flex-col items-center gap-1 text-center">
                      <div
                        className={`keep-round flex h-6 w-6 items-center justify-center border text-[10px] font-semibold ${
                          done
                            ? 'border-[var(--dark)] bg-[var(--dark)] text-[var(--white)]'
                            : 'border-[var(--border)] bg-[var(--white)] text-[var(--text-muted)]'
                        }`}
                      >
                        {done ? <Check className="h-3 w-3" /> : idx + 1}
                      </div>
                      <span className={`text-[10px] capitalize leading-tight ${done ? 'font-semibold text-[var(--text)]' : 'text-[var(--text-muted)]'}`}>
                        {step}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {(courier || trackingNumber) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-3 py-2 text-xs">
                <div className="min-w-0">
                  {courier && <p className="text-[11px] text-[var(--text-muted)]">Courier: <span className="font-medium text-[var(--text)]">{courier}</span></p>}
                  {trackingNumber && (
                    <p className="font-mono font-semibold text-[var(--text)] break-all">{trackingNumber}</p>
                  )}
                </div>
                {trackingNumber && (
                  <button
                    type="button"
                    onClick={handleCopyTracking}
                    className="inline-flex items-center gap-1 rounded-[var(--radius)] border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-[var(--text)] hover:border-[var(--dark)] cursor-pointer"
                  >
                    {copiedTracking ? <Check className="h-3 w-3 text-[var(--dark)]" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedTracking ? 'Copied' : 'Copy'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Customer & Delivery Details */}
          <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] p-3.5 text-xs space-y-1.5">
            <p className="inline-flex items-center gap-1.5 font-semibold text-[var(--text)] pb-1">
              <MapPin className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              Customer &amp; Delivery
            </p>
            <div className="flex justify-between gap-3">
              <span className="text-[var(--text-muted)]">Name</span>
              <span className="font-medium text-[var(--text)] text-right">{customerName}</span>
            </div>
            {customerPhone && (
              <div className="flex justify-between gap-3">
                <span className="text-[var(--text-muted)]">Phone</span>
                <span className="font-medium text-[var(--text)] text-right">{customerPhone}</span>
              </div>
            )}
            {customerEmail && (
              <div className="flex justify-between gap-3">
                <span className="text-[var(--text-muted)]">Email</span>
                <span className="font-medium text-[var(--text)] text-right break-all">{customerEmail}</span>
              </div>
            )}
            {(addressLine || cityProvince) && (
              <div className="flex justify-between gap-3">
                <span className="text-[var(--text-muted)] shrink-0">Address</span>
                <span className="font-medium text-[var(--text)] text-right">
                  {[addressLine, cityProvince].filter(Boolean).join(', ')}
                </span>
              </div>
            )}
            <div className="flex justify-between gap-3">
              <span className="text-[var(--text-muted)]">Payment Method</span>
              <span className="font-medium uppercase text-[var(--text)]">
                {String(order.payment_method || 'cod').replace(/_/g, ' ')}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[var(--text-muted)]">Payment Status</span>
              <span className="font-semibold text-[var(--text)]">{paymentBadge.label}</span>
            </div>
          </div>

          {/* Items & Totals */}
          <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] p-3.5 text-xs space-y-2.5 tabular-nums">
            <p className="inline-flex items-center gap-1.5 font-semibold text-[var(--text)]">
              <Package className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              Order Items
            </p>
            {displayItems.length > 0 ? (
              <div className="divide-y divide-[var(--border)]">
                {displayItems.map((it: any, idx: number) => (
                  <div key={it.id || `${it.title}-${idx}`} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {it.image && (
                        <img
                          src={it.image}
                          alt={it.title || 'Item'}
                          width={40}
                          height={40}
                          loading="lazy"
                          decoding="async"
                          className="h-10 w-10 rounded-[var(--radius)] border border-[var(--border)] object-cover shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="font-medium text-[var(--text)] truncate">{it.title || 'Product'}</p>
                        <p className="text-[11px] text-[var(--text-muted)] truncate">
                          {[it.variant_title, `Qty ${it.quantity || 1}`].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                    </div>
                    <span className="font-bold text-[var(--text)] shrink-0">
                      {formatMoney(Number(it.line_total ?? Number(it.price || 0) * Number(it.quantity || 1)), currency)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[var(--text-muted)]">Items summary synced with order.</p>
            )}

            <div className="space-y-1 border-t border-[var(--border)] pt-2.5">
              {Number(order.subtotal ?? 0) > 0 && (
                <div className="flex justify-between gap-2 text-[var(--text-muted)]">
                  <span>Subtotal</span>
                  <span>{formatMoney(Number(order.subtotal || 0), currency)}</span>
                </div>
              )}
              {Number(order.discount_total ?? order.discount_amount ?? 0) > 0 && (
                <div className="flex justify-between gap-2 text-[var(--text)] font-medium">
                  <span>Discount</span>
                  <span>-{formatMoney(Number(order.discount_total ?? order.discount_amount ?? 0), currency)}</span>
                </div>
              )}
              <div className="flex justify-between gap-2 text-[var(--text-muted)]">
                <span>Shipping</span>
                <span>
                  {Number(order.shipping_total || 0) === 0
                    ? 'FREE'
                    : formatMoney(Number(order.shipping_total || 0), currency)}
                </span>
              </div>
              <div className="flex justify-between gap-2 border-t border-[var(--border)] pt-2 text-sm font-bold text-[var(--text)]">
                <span>Total</span>
                <span>{formatMoney(Number(order.total || 0), currency)}</span>
              </div>
            </div>
          </div>

          {/* Tracking Timeline */}
          {events.length > 0 && (
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] p-3.5 space-y-2.5">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                <Clock className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                Tracking Timeline
              </p>
              <div className="space-y-2.5">
                {events.map((ev: any, idx: number) => (
                  <div key={ev.id || idx} className="flex items-start gap-2.5 text-xs">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--dark)]" />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-[var(--text)]">{ev.message || ev.status || 'Update'}</p>
                      {ev.created_at && (
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {new Date(ev.created_at).toLocaleString()}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="border-t border-[var(--border)] bg-[var(--off-white)] px-5 py-3 flex flex-wrap items-center justify-between gap-2">
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-[var(--radius)] border border-[var(--dark)] bg-transparent px-3 text-xs font-semibold text-[var(--dark)] hover:bg-[var(--white)]"
          >
            <MessageCircle className="h-3.5 w-3.5 text-[var(--dark)]" />
            <span>WhatsApp Support</span>
          </a>
          <div className="flex items-center gap-2">
            {isUnpaidNonCod && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate(`/payment/${encodeURIComponent(order.order_number)}`);
                }}
                className="min-h-[38px] rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--dark)] px-3.5 text-xs font-semibold text-[var(--white)] hover:bg-[#2a2a2a] cursor-pointer"
              >
                Pay Now
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] rounded-[var(--radius)] border border-[var(--dark)] bg-transparent px-3.5 text-xs font-semibold text-[var(--dark)] hover:bg-[var(--white)] cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
