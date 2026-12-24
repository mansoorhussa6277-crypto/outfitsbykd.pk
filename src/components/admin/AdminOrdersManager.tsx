import React, { useMemo, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  FileText,
  MessageCircle,
  PackageCheck,
  Printer,
  Search,
  Trash2,
  Truck,
} from 'lucide-react';
import { apiFetch, getAdminAuthHeaders } from '../../utils/api';
import { formatMoney } from '../../utils/format';
import { getPaymentStatusMeta } from '../../utils/paymentHelpers';
import { getOrderStatusBadgeMeta } from './adminOrderUtils';
import type { Order, SiteSettings } from '../../types/store';
import {
  AdminBadge,
  AdminButton,
  AdminCard,
  AdminConfirmDialog,
  AdminInput,
  AdminModal,
  AdminSectionHeader,
  AdminSelect,
} from './AdminUI';

interface AdminOrdersManagerProps {
  orders: Order[];
  returnsList: any[];
  settings: SiteSettings | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  statusFilter: string;
  onStatusFilterChange: (st: string) => void;
  onRefresh: () => Promise<void>;
  onApprovePayment: (order: Order) => void;
  onRejectPayment: (order: Order) => void;
  onViewProof: (url: string) => void;
  selectedOrderFromDashboard?: Order | null;
  onClearDashboardOrder?: () => void;
  showToast: (msg: string, tone?: 'neutral' | 'success' | 'error') => void;
}

const ORDER_STATUS_OPTIONS: Array<{ value: Order['order_status']; label: string }> = [
  { value: 'placed', label: 'New' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'packed', label: 'Packed' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'returned', label: 'Returned' },
  { value: 'cancelled', label: 'Cancelled' },
];

export { getOrderStatusBadgeMeta };

function buildWhatsAppHref(order: Order): string | null {
  const digits = String(order.phone || '').replace(/\D/g, '').replace(/^0/, '92');
  if (!digits) return null;
  const itemSummary = (order.items || [])
    .slice(0, 2)
    .map((it) => `${it.title}${it.variant_title ? ` (${it.variant_title})` : ''}`)
    .join(', ');
  const statusLabel = getOrderStatusBadgeMeta(order.order_status).label;
  const msg = `Assalam-o-Alaikum ${order.shipping_address?.name || ''}! Update on your Outfits By KD order ${order.order_number}${
    itemSummary ? ` (${itemSummary})` : ''
  }: Status is ${statusLabel.toUpperCase()}${order.courier ? ` via ${order.courier}` : ''}${
    order.tracking_number ? ` (Tracking: ${order.tracking_number})` : ''
  }. Total: ${formatMoney(order.total, 'PKR')}.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
}

function summarizeOrderDresses(order: Order): { primary: string; detail: string } {
  const items = order.items || [];
  if (items.length === 0) return { primary: 'Order items', detail: '' };
  const first = items[0];
  const restCount = items.length - 1;
  return {
    primary: `${first.title}${restCount > 0 ? ` +${restCount} more` : ''}`,
    detail: `${first.variant_title || 'Standard'} × ${first.quantity}`,
  };
}

export function AdminOrdersManager({
  orders,
  returnsList,
  settings,
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  onRefresh,
  onApprovePayment,
  onRejectPayment,
  onViewProof,
  selectedOrderFromDashboard,
  onClearDashboardOrder,
  showToast,
}: AdminOrdersManagerProps) {
  const [paymentFilter, setPaymentFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [activeOrderLocal, setActiveOrderLocal] = useState<Order | null>(null);
  const [printMode, setPrintMode] = useState<'invoice' | 'packing' | 'label' | null>(null);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [savingDetail, setSavingDetail] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [deletingOrder, setDeletingOrder] = useState<Order | null>(null);
  const [deletingBulk, setDeletingBulk] = useState(false);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const activeOrder = activeOrderLocal || selectedOrderFromDashboard || null;
  const closeActiveOrder = () => {
    setActiveOrderLocal(null);
    setPrintMode(null);
    onClearDashboardOrder?.();
  };

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter && o.order_status !== statusFilter) return false;
      if (paymentFilter && o.payment_status !== paymentFilter) return false;
      if (!q) return true;
      const inOrder =
        o.order_number.toLowerCase().includes(q) ||
        (o.email || '').toLowerCase().includes(q) ||
        (o.phone || '').toLowerCase().includes(q) ||
        (o.shipping_address?.name || '').toLowerCase().includes(q) ||
        (o.shipping_address?.city || '').toLowerCase().includes(q);
      const inItems = (o.items || []).some(
        (it) => it.title.toLowerCase().includes(q) || (it.variant_title || '').toLowerCase().includes(q)
      );
      return inOrder || inItems;
    });
  }, [orders, searchQuery, statusFilter, paymentFilter]);

  const handleInlineStatusUpdate = async (order: Order, nextStatus: Order['order_status']) => {
    if (order.order_status === nextStatus) return;
    setUpdatingId(order.id);
    try {
      await apiFetch(`/api/admin/orders/${order.id}`, {
        method: 'PATCH',
        authScope: 'admin',
        body: JSON.stringify({ order_status: nextStatus }),
      });
      showToast(`Order ${order.order_number} marked as ${getOrderStatusBadgeMeta(nextStatus).label}`, 'success');
      await onRefresh();
    } catch (err: any) {
      showToast(err?.message || 'Failed to update order status', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      const res = await fetch('/api/admin/orders/export/csv', {
        credentials: 'include',
        headers: getAdminAuthHeaders(),
      });
      if (!res.ok) throw new Error('Unable to export CSV');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `outfits-by-kd-orders-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Orders exported to CSV', 'success');
    } catch (err: any) {
      showToast(err?.message || 'CSV export failed', 'error');
    } finally {
      setExportingCsv(false);
    }
  };

  return (
    <div className="space-y-6 admin-fade-in">
      <AdminSectionHeader
        eyebrow="Fulfillment Desk"
        title={`Orders (${filteredOrders.length})`}
        subtitle="Manage customer orders, update delivery statuses inline, contact via WhatsApp, or print courier slips."
        actions={
          <AdminButton variant="outline" size="sm" onClick={handleExportCsv} disabled={exportingCsv}>
            <Download className="h-4 w-4" />
            <span>{exportingCsv ? 'Exporting...' : 'Export CSV'}</span>
          </AdminButton>
        }
      />

      {/* Filter & Search Toolbar */}
      <AdminCard className="p-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="md:col-span-6 relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#9CA3AF]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search order #, customer name, phone, city, or dress..."
              className="w-full min-h-[42px] rounded-lg border border-[#E8E8E8] bg-white pl-9 pr-3 text-sm text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <select
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value)}
              aria-label="Filter by order status"
              className="w-full min-h-[42px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-sm text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
            >
              <option value="">All Order Statuses</option>
              {ORDER_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <select
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
              aria-label="Filter by payment status"
              className="w-full min-h-[42px] rounded-lg border border-[#E8E8E8] bg-white px-3 text-sm text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
            >
              <option value="">All Payment Statuses</option>
              <option value="awaiting_verification">Awaiting Verification</option>
              <option value="pending">Pending Transfer</option>
              <option value="paid">Paid</option>
              <option value="cod">Cash on Delivery</option>
              <option value="failed">Rejected / Failed</option>
              <option value="refunded">Refunded</option>
            </select>
          </div>
        </div>
      </AdminCard>

      {/* Bulk Status Bar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-[#E8E8E8] bg-white px-4 py-3 text-xs shadow-xs">
          <span className="font-semibold text-[#1F2937]">{selectedIds.length} order(s) selected</span>
          {(['confirmed', 'packed', 'shipped', 'delivered', 'returned'] as const).map((st) => (
            <AdminButton
              key={st}
              size="sm"
              variant="outline"
              onClick={async () => {
                await apiFetch('/api/admin/orders/bulk', {
                  method: 'POST',
                  authScope: 'admin',
                  body: JSON.stringify({ ids: selectedIds, order_status: st }),
                });
                setSelectedIds([]);
                showToast(`Updated selected orders to ${getOrderStatusBadgeMeta(st).label}`, 'success');
                await onRefresh();
              }}
            >
              Mark {getOrderStatusBadgeMeta(st).label}
            </AdminButton>
          ))}
          <AdminButton
            size="sm"
            variant="danger"
            onClick={() => setDeletingBulk(true)}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete Selected</span>
          </AdminButton>
        </div>
      )}

      {/* Desktop Orders Table */}
      <AdminCard className="hidden md:block overflow-hidden">
        {filteredOrders.length === 0 ? (
          <div className="p-12 text-center text-sm text-[#6B7280]">
            No orders match your current search or filter criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-[#E8E8E8] bg-[#F7F7F8] text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">
                <tr>
                  <th className="p-3.5 w-9">
                    <input
                      type="checkbox"
                      checked={selectedIds.length === filteredOrders.length && filteredOrders.length > 0}
                      onChange={(e) => setSelectedIds(e.target.checked ? filteredOrders.map((o) => o.id) : [])}
                      className="h-4 w-4 rounded accent-[#1F2937]"
                    />
                  </th>
                  <th className="p-3.5">Order & Date</th>
                  <th className="p-3.5">Customer & Phone</th>
                  <th className="p-3.5">Dress & Size</th>
                  <th className="p-3.5">Total</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E8]">
                {filteredOrders.map((o) => {
                  const statusMeta = getOrderStatusBadgeMeta(o.order_status);
                  const payMeta = getPaymentStatusMeta(o.payment_status, o.payment_method);
                  const summary = summarizeOrderDresses(o);
                  const waHref = buildWhatsAppHref(o);
                  return (
                    <tr key={o.id} className="hover:bg-[#F7F7F8] transition-colors">
                      <td className="p-3.5">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(o.id)}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked ? [...prev, o.id] : prev.filter((id) => id !== o.id)
                            )
                          }
                          className="h-4 w-4 rounded accent-[#1F2937]"
                        />
                      </td>
                      <td className="p-3.5">
                        <p className="font-mono font-semibold text-[#1F2937]">{o.order_number}</p>
                        <p className="text-[11px] text-[#6B7280] mt-0.5">
                          {new Date(o.created_at).toLocaleDateString()}
                        </p>
                      </td>
                      <td className="p-3.5">
                        <p className="font-medium text-[#1F2937]">{o.shipping_address?.name || o.email}</p>
                        <p className="text-[#6B7280] mt-0.5">{o.phone || '—'} · {o.shipping_address?.city || ''}</p>
                      </td>
                      <td className="p-3.5 max-w-[220px]">
                        <p className="font-medium text-[#1F2937] truncate">{summary.primary}</p>
                        <p className="text-[#6B7280] mt-0.5 truncate">{summary.detail}</p>
                      </td>
                      <td className="p-3.5">
                        <p className="font-semibold text-[#1F2937]">{formatMoney(o.total, 'PKR')}</p>
                        <div className="mt-1">
                          <AdminBadge
                            tone={
                              payMeta.tone === 'success'
                                ? 'success'
                                : payMeta.tone === 'danger'
                                ? 'danger'
                                : payMeta.tone === 'accent'
                                ? 'dark'
                                : 'neutral'
                            }
                          >
                            {payMeta.label}
                          </AdminBadge>
                        </div>
                      </td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-2">
                          <AdminBadge tone={statusMeta.tone}>{statusMeta.label}</AdminBadge>
                          <select
                            value={o.order_status}
                            disabled={updatingId === o.id}
                            onChange={(e) => handleInlineStatusUpdate(o, e.target.value as Order['order_status'])}
                            aria-label={`Change status for ${o.order_number}`}
                            className="rounded-md border border-[#E8E8E8] bg-white px-2 py-1 text-[11px] text-[#1F2937] focus:border-[#1F2937] focus:outline-none cursor-pointer"
                          >
                            {ORDER_STATUS_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {waHref && (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#BBF7D0] bg-[#ECFDF5] px-2.5 py-1 text-[11px] font-medium text-[#15803D] hover:bg-[#DCFCE7] transition-colors"
                              title="Message customer on WhatsApp"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              <span>WhatsApp</span>
                            </a>
                          )}
                          <AdminButton size="sm" variant="outline" onClick={() => setActiveOrderLocal(o)}>
                            Manage
                          </AdminButton>
                          <button
                            type="button"
                            aria-label={`Delete order ${o.order_number}`}
                            title="Delete order"
                            onClick={() => setDeletingOrder(o)}
                            className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-[#E8E8E8] text-[#6B7280] hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#DC2626] transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </AdminCard>

      {/* Mobile Orders Card Stack */}
      <div className="md:hidden space-y-3">
        {filteredOrders.length === 0 ? (
          <AdminCard className="p-8 text-center text-sm text-[#6B7280]">
            No orders match your current search or filter criteria.
          </AdminCard>
        ) : (
          filteredOrders.map((o) => {
            const statusMeta = getOrderStatusBadgeMeta(o.order_status);
            const summary = summarizeOrderDresses(o);
            const waHref = buildWhatsAppHref(o);
            return (
              <AdminCard key={o.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-sm font-semibold text-[#1F2937]">{o.order_number}</p>
                    <p className="text-xs text-[#6B7280]">{new Date(o.created_at).toLocaleDateString()}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-sm text-[#1F2937] tabular-nums">{formatMoney(o.total, 'PKR')}</p>
                    <AdminBadge tone={statusMeta.tone} className="mt-1">
                      {statusMeta.label}
                    </AdminBadge>
                  </div>
                </div>

                <div className="rounded-lg bg-[#F7F7F8] border border-[#E8E8E8] p-3 text-xs space-y-1">
                  <p className="font-medium text-[#1F2937]">{o.shipping_address?.name || o.email}</p>
                  <p className="text-[#6B7280]">{o.phone} · {o.shipping_address?.city || ''}</p>
                  <p className="text-[#374151] pt-1 font-medium">{summary.primary} ({summary.detail})</p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={o.order_status}
                    disabled={updatingId === o.id}
                    onChange={(e) => handleInlineStatusUpdate(o, e.target.value as Order['order_status'])}
                    aria-label={`Change status for ${o.order_number}`}
                    className="min-h-[42px] rounded-lg border border-[#E8E8E8] bg-white px-2.5 text-xs font-medium text-[#1F2937] focus:border-[#1F2937] focus:outline-none"
                  >
                    {ORDER_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        Status: {opt.label}
                      </option>
                    ))}
                  </select>
                  <AdminButton variant="outline" size="sm" className="!min-h-[42px]" onClick={() => setActiveOrderLocal(o)}>
                    Details & Print
                  </AdminButton>
                </div>

                <div className="flex items-center gap-2">
                  {waHref && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex flex-1 min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[#BBF7D0] bg-[#ECFDF5] text-xs font-medium text-[#15803D]"
                    >
                      <MessageCircle className="h-4 w-4" />
                      <span>WhatsApp Customer</span>
                    </a>
                  )}
                  <AdminButton
                    size="sm"
                    variant="danger"
                    className="!min-h-[42px] shrink-0"
                    onClick={() => setDeletingOrder(o)}
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>Delete</span>
                  </AdminButton>
                </div>
              </AdminCard>
            );
          })
        )}
      </div>

      {/* Returns & Refund Requests Queue */}
      {returnsList.length > 0 && (
        <AdminCard className="p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-[#1F2937]">Return & Exchange Requests ({returnsList.length})</h3>
            <p className="text-xs text-[#6B7280]">Approve returns or issue store credit back to customer accounts.</p>
          </div>
          <div className="divide-y divide-[#E8E8E8] text-xs">
            {returnsList.map((r) => (
              <div key={r.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-mono font-semibold text-[#1F2937]">
                    {r.order_number} · {r.customer_email}
                  </p>
                  <p className="text-[#6B7280] mt-0.5">
                    {r.reason} · Refund Est: {formatMoney(r.refund_amount, 'PKR')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <AdminBadge tone={r.status === 'refunded' ? 'success' : r.status === 'approved' ? 'dark' : 'neutral'}>
                    {r.status}
                  </AdminBadge>
                  {r.status === 'requested' && (
                    <>
                      <AdminButton
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          await apiFetch(`/api/admin/returns/${r.id}`, {
                            method: 'PATCH',
                            authScope: 'admin',
                            body: JSON.stringify({ status: 'approved' }),
                          });
                          await onRefresh();
                        }}
                      >
                        Approve
                      </AdminButton>
                      <AdminButton
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          try {
                            await apiFetch(`/api/admin/returns/${r.id}`, {
                              method: 'PATCH',
                              authScope: 'admin',
                              body: JSON.stringify({ status: 'refunded', refund_to_credit: true }),
                            });
                            showToast('Credited customer Store Credit wallet', 'success');
                            await onRefresh();
                          } catch (err: any) {
                            showToast(err.message, 'error');
                          }
                        }}
                      >
                        Refund to Credit
                      </AdminButton>
                      <AdminButton
                        size="sm"
                        onClick={async () => {
                          await apiFetch(`/api/admin/returns/${r.id}`, {
                            method: 'PATCH',
                            authScope: 'admin',
                            body: JSON.stringify({ status: 'refunded' }),
                          });
                          await onRefresh();
                        }}
                      >
                        Mark Refunded
                      </AdminButton>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </AdminCard>
      )}

      {/* ORDER DETAIL & PRINTABLE INVOICE / PACKING SLIP / COURIER LABEL MODAL */}
      <AdminModal
        open={Boolean(activeOrder)}
        onClose={closeActiveOrder}
        title={activeOrder ? `Order ${activeOrder.order_number}` : ''}
        subtitle={activeOrder ? `Placed ${new Date(activeOrder.created_at).toLocaleString()}` : undefined}
        maxWidth="max-w-3xl"
      >
        {activeOrder && (
          <div className="space-y-6">
            {printMode === 'label' ? (
              <div className="space-y-4 bg-white text-[#1F2937] p-6 border border-[#E8E8E8] rounded-xl max-w-md mx-auto">
                <div className="flex items-start justify-between border-b border-[#E8E8E8] pb-3">
                  <div>
                    <p className="text-lg font-semibold tracking-wider text-[#1F2937] uppercase">
                      {settings?.store_name || 'OUTFITS BY KD'}
                    </p>
                    <p className="text-[11px] text-[#6B7280]">
                      {settings?.address || 'Lahore, Pakistan'} · {settings?.contact_phone || '+923709317114'}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="inline-block bg-[#1F2937] text-white px-2.5 py-1 rounded font-mono text-xs font-semibold">
                      {activeOrder.payment_method === 'cod' && activeOrder.payment_status !== 'paid'
                        ? 'COD PARCEL'
                        : 'PREPAID'}
                    </span>
                    <p className="font-mono text-xs mt-1 font-semibold">{activeOrder.order_number}</p>
                  </div>
                </div>

                <div className="space-y-1 text-xs border-b border-[#E8E8E8] pb-3">
                  <p className="text-[10px] uppercase tracking-wider text-[#6B7280]">Deliver To</p>
                  <p className="text-sm font-semibold">{activeOrder.shipping_address?.name}</p>
                  <p>{activeOrder.shipping_address?.address_line}</p>
                  <p className="font-semibold">
                    {activeOrder.shipping_address?.city}, {activeOrder.shipping_address?.province}{' '}
                    {activeOrder.shipping_address?.postal_code}
                  </p>
                  <p className="font-mono font-medium">Tel: {activeOrder.phone}</p>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs border-b border-[#E8E8E8] pb-3 tabular-nums">
                  <div>
                    <p className="text-[10px] uppercase text-[#6B7280]">Courier / Tracking</p>
                    <p className="font-semibold">{activeOrder.courier || 'Unassigned'}</p>
                    <p className="font-mono text-[11px]">{activeOrder.tracking_number || 'Assign tracking #'}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] uppercase text-[#6B7280]">COD Collect Amount</p>
                    <p className="font-mono text-base font-bold">
                      {activeOrder.payment_method === 'cod' && activeOrder.payment_status !== 'paid'
                        ? formatMoney(activeOrder.total, 'PKR')
                        : 'Rs. 0 (PAID)'}
                    </p>
                  </div>
                </div>

                <div className="text-[11px] text-[#4B5563]">
                  <p className="font-semibold text-[#1F2937] mb-1">
                    Contents ({(activeOrder.items || []).reduce((s, i) => s + i.quantity, 0)} piece(s)):
                  </p>
                  {(activeOrder.items || []).map((it) => (
                    <p key={it.id}>
                      • {it.title} ({it.variant_title}) × {it.quantity}
                    </p>
                  ))}
                </div>

                <div className="flex gap-2 no-print pt-2">
                  <AdminButton size="sm" onClick={() => window.print()}>
                    <Printer className="h-3.5 w-3.5" />
                    <span>Print Shipping Label</span>
                  </AdminButton>
                  <AdminButton size="sm" variant="outline" onClick={() => setPrintMode(null)}>
                    Back
                  </AdminButton>
                </div>
              </div>
            ) : printMode ? (
              <div className="space-y-6 bg-white text-[#1F2937] p-6 border border-[#E8E8E8] rounded-xl">
                <div className="flex justify-between items-start border-b border-[#E8E8E8] pb-4">
                  <div>
                    <h2 className="text-xl font-semibold uppercase">{settings?.store_name || 'OUTFITS BY KD'}</h2>
                    <p className="text-xs text-[#6B7280]">
                      {settings?.address || 'Lahore, Pakistan'} · {settings?.contact_email || ''}
                    </p>
                  </div>
                  <div className="text-right text-xs">
                    <p className="font-mono font-semibold text-sm">
                      {printMode === 'invoice' ? 'TAX INVOICE' : 'PACKING SLIP'}
                    </p>
                    <p className="font-mono">{activeOrder.order_number}</p>
                    <p className="text-[#6B7280]">{new Date(activeOrder.created_at).toLocaleDateString()}</p>
                  </div>
                </div>
                <div className="text-xs space-y-1">
                  <p className="font-semibold">Ship To: {activeOrder.shipping_address?.name}</p>
                  <p>{activeOrder.shipping_address?.address_line}</p>
                  <p>
                    {activeOrder.shipping_address?.city}, {activeOrder.shipping_address?.province}
                  </p>
                  <p className="text-[#6B7280]">Phone: {activeOrder.phone}</p>
                </div>
                <table className="w-full text-left text-xs border-collapse tabular-nums">
                  <thead>
                    <tr className="border-b border-[#E8E8E8] text-[#6B7280] uppercase text-[11px]">
                      <th className="py-2">Item</th>
                      <th className="py-2">SKU</th>
                      <th className="py-2">Qty</th>
                      {printMode === 'invoice' && <th className="py-2 text-right">Amount</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8E8E8]">
                    {(activeOrder.items || []).map((it) => (
                      <tr key={it.id}>
                        <td className="py-2">
                          {it.title} ({it.variant_title})
                        </td>
                        <td className="py-2 font-mono">{it.sku}</td>
                        <td className="py-2">{it.quantity}</td>
                        {printMode === 'invoice' && (
                          <td className="py-2 text-right font-medium">
                            {formatMoney(it.price * it.quantity, 'PKR')}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {printMode === 'invoice' && (
                  <div className="border-t border-[#E8E8E8] pt-3 text-xs space-y-1 text-right tabular-nums">
                    <p>Subtotal: {formatMoney(activeOrder.subtotal, 'PKR')}</p>
                    <p>Shipping: {formatMoney(activeOrder.shipping_total, 'PKR')}</p>
                    {activeOrder.discount_total > 0 && (
                      <p className="text-[#15803D]">Discount: -{formatMoney(activeOrder.discount_total, 'PKR')}</p>
                    )}
                    <p className="font-semibold text-sm pt-1">
                      Total: {formatMoney(activeOrder.total, 'PKR')} ({activeOrder.payment_method.toUpperCase()})
                    </p>
                  </div>
                )}
                <div className="flex gap-2 no-print pt-2">
                  <AdminButton size="sm" onClick={() => window.print()}>
                    <Printer className="h-3.5 w-3.5" />
                    <span>Print Document</span>
                  </AdminButton>
                  <AdminButton size="sm" variant="outline" onClick={() => setPrintMode(null)}>
                    Back
                  </AdminButton>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <AdminButton size="sm" variant="outline" onClick={() => setPrintMode('invoice')}>
                    <FileText className="h-3.5 w-3.5" />
                    <span>Tax Invoice</span>
                  </AdminButton>
                  <AdminButton size="sm" variant="outline" onClick={() => setPrintMode('packing')}>
                    <PackageCheck className="h-3.5 w-3.5" />
                    <span>Packing Slip</span>
                  </AdminButton>
                  <AdminButton size="sm" variant="outline" onClick={() => setPrintMode('label')}>
                    <Truck className="h-3.5 w-3.5" />
                    <span>Courier Label</span>
                  </AdminButton>
                  {(() => {
                    const waHref = buildWhatsAppHref(activeOrder);
                    return waHref ? (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#BBF7D0] bg-[#ECFDF5] px-3 py-1.5 text-xs font-medium text-[#15803D] hover:bg-[#DCFCE7] transition-colors"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>WhatsApp Customer</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : null;
                  })()}
                </div>

                {/* Items List inside modal */}
                <div className="rounded-xl border border-[#E8E8E8] overflow-hidden">
                  <div className="bg-[#F7F7F8] px-4 py-2.5 border-b border-[#E8E8E8] text-xs font-semibold text-[#1F2937]">
                    Ordered Items
                  </div>
                  <div className="divide-y divide-[#E8E8E8] text-xs">
                    {(activeOrder.items || []).map((it) => (
                      <div key={it.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                        <div>
                          <p className="font-medium text-[#1F2937]">{it.title}</p>
                          <p className="text-[#6B7280]">
                            Size/Variant: {it.variant_title} · SKU: {it.sku} · Qty {it.quantity}
                          </p>
                        </div>
                        <span className="font-semibold text-[#1F2937] tabular-nums">
                          {formatMoney(it.price * it.quantity, 'PKR')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-4">
                  <div className="space-y-1">
                    <p className="font-semibold text-[#1F2937] uppercase tracking-wider text-[10px]">
                      Customer & Delivery Address
                    </p>
                    <p className="text-[#1F2937] font-medium">{activeOrder.shipping_address?.name}</p>
                    <p className="text-[#4B5563]">
                      {activeOrder.shipping_address?.address_line}, {activeOrder.shipping_address?.city}
                    </p>
                    <p className="text-[#6B7280]">
                      {activeOrder.email} · {activeOrder.phone}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p className="font-semibold text-[#1F2937] uppercase tracking-wider text-[10px]">
                      Fulfillment & Payment
                    </p>
                    <p className="text-[#1F2937]">Courier: {activeOrder.courier || 'Unassigned'}</p>
                    <p className="text-[#6B7280]">Tracking: {activeOrder.tracking_number || 'Pending'}</p>
                    <p className="text-[#1F2937] font-semibold">
                      Total: {formatMoney(activeOrder.total, 'PKR')} ({activeOrder.payment_method.toUpperCase()})
                    </p>
                    {activeOrder.payment_reference && (
                      <p className="font-mono text-[#1F2937]">TID: {activeOrder.payment_reference}</p>
                    )}
                    {activeOrder.payment_proof_signed_url && (
                      <button
                        type="button"
                        onClick={() => onViewProof(activeOrder.payment_proof_signed_url!)}
                        className="mt-1 inline-block text-xs font-medium text-[#1F2937] underline hover:text-[#4B5563] cursor-pointer"
                      >
                        View Payment Screenshot ↗
                      </button>
                    )}
                  </div>
                </div>

                {activeOrder.payment_method !== 'cod' &&
                  ['pending', 'awaiting_verification', 'failed'].includes(activeOrder.payment_status) &&
                  activeOrder.order_status !== 'cancelled' && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E8E8E8] bg-[#F7F7F8] p-3.5 text-xs">
                      <span className="text-[#1F2937]">
                        Payment Status:{' '}
                        <strong>{getPaymentStatusMeta(activeOrder.payment_status, activeOrder.payment_method).label}</strong>
                      </span>
                      <div className="flex items-center gap-2">
                        <AdminButton size="sm" onClick={() => onApprovePayment(activeOrder)}>
                          <Check className="h-3.5 w-3.5" />
                          <span>Mark as Paid</span>
                        </AdminButton>
                        <AdminButton size="sm" variant="danger" onClick={() => onRejectPayment(activeOrder)}>
                          Reject
                        </AdminButton>
                      </div>
                    </div>
                  )}

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setSavingDetail(true);
                    try {
                      await apiFetch(`/api/admin/orders/${activeOrder.id}`, {
                        method: 'PATCH',
                        authScope: 'admin',
                        body: JSON.stringify({
                          order_status: activeOrder.order_status,
                          payment_status: activeOrder.payment_status,
                          courier: activeOrder.courier,
                          tracking_number: activeOrder.tracking_number,
                        }),
                      });
                      showToast('Saved successfully', 'success');
                      closeActiveOrder();
                      await onRefresh();
                    } catch (err: any) {
                      showToast(err?.message || 'Failed to update order', 'error');
                    } finally {
                      setSavingDetail(false);
                    }
                  }}
                  className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end pt-2 border-t border-[#E8E8E8]"
                >
                  <AdminSelect
                    label="Order Status"
                    value={activeOrder.order_status}
                    onChange={(e) => setActiveOrderLocal({ ...activeOrder, order_status: e.target.value as any })}
                  >
                    {ORDER_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </AdminSelect>
                  <AdminSelect
                    label="Payment Status"
                    value={activeOrder.payment_status}
                    onChange={(e) => setActiveOrderLocal({ ...activeOrder, payment_status: e.target.value as any })}
                  >
                    {['pending', 'awaiting_verification', 'paid', 'cod', 'failed', 'refunded'].map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </AdminSelect>
                  <AdminSelect
                    label="Courier"
                    value={activeOrder.courier || ''}
                    onChange={(e) => setActiveOrderLocal({ ...activeOrder, courier: e.target.value })}
                  >
                    <option value="">Select Courier</option>
                    <option value="Leopards">Leopards Courier</option>
                    <option value="TCS">TCS Express</option>
                    <option value="Trax">Trax Logistics</option>
                    <option value="PostEx">PostEx COD</option>
                  </AdminSelect>
                  <AdminInput
                    label="Tracking Number"
                    value={activeOrder.tracking_number || ''}
                    onChange={(e) => setActiveOrderLocal({ ...activeOrder, tracking_number: e.target.value })}
                    placeholder="LEP-88492011"
                  />
                  <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
                    <AdminButton type="button" variant="outline" onClick={closeActiveOrder}>
                      Cancel
                    </AdminButton>
                    <AdminButton type="submit" disabled={savingDetail}>
                      {savingDetail ? 'Saving...' : 'Save Order Update & Send Email'}
                    </AdminButton>
                  </div>
                </form>
              </>
            )}
          </div>
        )}
      </AdminModal>

      {/* Delete Single Order Confirmation */}
      <AdminConfirmDialog
        open={Boolean(deletingOrder)}
        onCancel={() => setDeletingOrder(null)}
        title={`Delete order ${deletingOrder?.order_number || ''}?`}
        message="This permanently removes this order and its history from your store."
        confirmLabel="Delete Order"
        tone="danger"
        loading={deletingBusy}
        onConfirm={async () => {
          if (!deletingOrder) return;
          setDeletingBusy(true);
          try {
            await apiFetch(`/api/admin/orders/${deletingOrder.id}`, {
              method: 'DELETE',
              authScope: 'admin',
            });
            setSelectedIds((prev) => prev.filter((id) => id !== deletingOrder.id));
            if (activeOrder?.id === deletingOrder.id) closeActiveOrder();
            showToast(`Deleted order ${deletingOrder.order_number}`, 'success');
            setDeletingOrder(null);
            await onRefresh();
          } catch (err: any) {
            showToast(err?.message || 'Failed to delete order', 'error');
          } finally {
            setDeletingBusy(false);
          }
        }}
      />

      {/* Delete Selected Orders Confirmation */}
      <AdminConfirmDialog
        open={deletingBulk && selectedIds.length > 0}
        onCancel={() => setDeletingBulk(false)}
        title={`Delete ${selectedIds.length} selected order(s)?`}
        message="This permanently removes all selected orders and their history from your store."
        confirmLabel="Delete Selected"
        tone="danger"
        loading={deletingBusy}
        onConfirm={async () => {
          setDeletingBusy(true);
          try {
            const idsToDelete = [...selectedIds];
            let deletedCount = 0;
            for (const id of idsToDelete) {
              await apiFetch(`/api/admin/orders/${id}`, {
                method: 'DELETE',
                authScope: 'admin',
              });
              deletedCount++;
            }
            if (activeOrder && idsToDelete.includes(activeOrder.id)) closeActiveOrder();
            setSelectedIds([]);
            setDeletingBulk(false);
            showToast(`Deleted ${deletedCount} order(s)`, 'success');
            await onRefresh();
          } catch (err: any) {
            showToast(err?.message || 'Failed to delete selected orders', 'error');
            await onRefresh();
          } finally {
            setDeletingBusy(false);
          }
        }}
      />
    </div>
  );
}
