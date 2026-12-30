import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Landmark,
  Lock,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { apiFetch } from '../utils/api';
import { formatMoney } from '../utils/format';
import {
  formatDeadlineCountdown,
  getOrderPaymentToken,
  getPaymentStatusMeta,
  saveOrderPaymentToken,
} from '../utils/paymentHelpers';
import { Badge, Button, Input, Skeleton } from '../components/ui/DesignSystem';
import type { Order } from '../types/store';

interface BankDetails {
  bank_name: string;
  account_title: string;
  account_no: string;
  iban: string;
  instructions: string;
}

interface PaymentPagePayload {
  order: Order;
  bank_details: BankDetails;
  gateway_mode: 'coming_soon' | 'sandbox' | 'live';
  gateway_status: {
    jazzcashConfigured: boolean;
    easypaisaConfigured: boolean;
  };
  whatsapp_number: string;
}

export function PaymentPage({ orderNumberParam }: { orderNumberParam: string }) {
  const { currency, navigate, showToast, refreshBootstrap } = useStore();
  const decodedOrderNumber = decodeURIComponent(orderNumberParam || '').trim();
  const displayOrderNumber = decodedOrderNumber.startsWith('#') ? decodedOrderNumber : `#${decodedOrderNumber}`;

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PaymentPagePayload | null>(null);
  const [authState, setAuthState] = useState<'ok' | 'verify' | 'forbidden' | 'not_found'>('ok');
  const [errorMessage, setErrorMessage] = useState('');

  // Guest ownership verification inputs
  const [verifyEmail, setVerifyEmail] = useState('');
  const [verifyPhone, setVerifyPhone] = useState('');
  const [verifyingAccess, setVerifyingAccess] = useState(false);

  // Bank transfer form state
  const [useBankTransferMode, setUseBankTransferMode] = useState(false);
  const [transactionId, setTransactionId] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState('');
  const [screenshotName, setScreenshotName] = useState('');
  const [submittingProof, setSubmittingProof] = useState(false);

  // Gateway state
  const [initiatingGateway, setInitiatingGateway] = useState(false);
  const [sandboxSession, setSandboxSession] = useState<{
    gateway: 'jazzcash' | 'easypaisa' | 'card';
    order_number: string;
    amount: number;
    gateway_transaction_id: string;
    signature_preview: string;
  } | null>(null);
  const [completingSandbox, setCompletingSandbox] = useState(false);

  // Copy feedback + live 24h timer
  const [copiedField, setCopiedField] = useState('');
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const getTokenForRequest = useCallback(() => {
    const params = new URLSearchParams(window.location.search);
    const qTok = params.get('token') || '';
    if (qTok) {
      saveOrderPaymentToken(displayOrderNumber, qTok);
      return qTok;
    }
    return getOrderPaymentToken(displayOrderNumber);
  }, [displayOrderNumber]);

  const loadPaymentDetails = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const token = getTokenForRequest();
      const headers: Record<string, string> = {};
      if (token) headers['X-Payment-Token'] = token;

      const res = await fetch(`/api/orders/${encodeURIComponent(displayOrderNumber)}/payment`, {
        credentials: 'include',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...headers,
        },
      });
      const json = await res.json();
      if (!res.ok) {
        if (res.status === 401 && json?.needsVerification) {
          setAuthState('verify');
          setLoading(false);
          return;
        }
        if (res.status === 403) {
          setAuthState('forbidden');
          setErrorMessage(json?.error || 'You are not authorized to view this payment page.');
          setLoading(false);
          return;
        }
        setAuthState('not_found');
        setErrorMessage(json?.error || 'Order not found.');
        setLoading(false);
        return;
      }

      setAuthState('ok');
      setData(json as PaymentPagePayload);
      if (json.order?.payment_method === 'bank_transfer') {
        setUseBankTransferMode(true);
      }
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('result') === 'failed') {
        setErrorMessage('Gateway payment did not complete. Please retry or complete payment via Bank Transfer.');
      }
    } catch (err: any) {
      setAuthState('not_found');
      setErrorMessage(err.message || 'Unable to load payment page.');
    } finally {
      setLoading(false);
    }
  }, [displayOrderNumber, getTokenForRequest]);

  useEffect(() => {
    loadPaymentDetails();
  }, [loadPaymentDetails]);

  const handleVerifyAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyingAccess(true);
    try {
      const res = await apiFetch<{ ok: boolean; payment_token: string }>(
        `/api/orders/${encodeURIComponent(displayOrderNumber)}/verify-access`,
        {
          method: 'POST',
          body: JSON.stringify({ email: verifyEmail.trim(), phone: verifyPhone.trim() }),
        }
      );
      if (res.payment_token) {
        saveOrderPaymentToken(displayOrderNumber, res.payment_token);
      }
      showToast('Order verified', 'success');
      await loadPaymentDetails();
    } catch (err: any) {
      showToast(err.message || 'Verification failed', 'error');
    } finally {
      setVerifyingAccess(false);
    }
  };

  const handleCopy = async (label: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      showToast(`${label} copied`, 'success');
      setTimeout(() => setCopiedField((prev) => (prev === label ? '' : prev)), 2000);
    } catch {
      showToast('Could not copy automatically', 'error');
    }
  };

  const handleScreenshotSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      showToast('Please upload a JPG, PNG, or WebP payment receipt image.', 'error');
      return;
    }
    setScreenshotName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxDim = 1600;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setScreenshotDataUrl(raw);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.85);
        setScreenshotDataUrl(compressed);
      };
      img.onerror = () => showToast('Invalid image file.', 'error');
      img.src = raw;
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transactionId.trim() || transactionId.trim().length < 4) {
      showToast('Please enter a valid Transaction ID (minimum 4 characters).', 'error');
      return;
    }
    if (!screenshotDataUrl) {
      showToast('Please upload your payment receipt screenshot.', 'error');
      return;
    }
    setSubmittingProof(true);
    try {
      const token = getTokenForRequest();
      await apiFetch(`/api/orders/${encodeURIComponent(displayOrderNumber)}/payment-proof`, {
        method: 'POST',
        headers: token ? { 'X-Payment-Token': token } : undefined,
        body: JSON.stringify({
          transaction_id: transactionId.trim(),
          screenshot: screenshotDataUrl,
        }),
      });
      showToast('Payment proof submitted for verification!', 'success');
      setTransactionId('');
      setScreenshotDataUrl('');
      setScreenshotName('');
      await refreshBootstrap();
      await loadPaymentDetails();
    } catch (err: any) {
      showToast(err.message || 'Unable to submit payment proof.', 'error');
    } finally {
      setSubmittingProof(false);
    }
  };

  const handleInitiateGateway = async (gateway: 'jazzcash' | 'easypaisa' | 'card') => {
    setInitiatingGateway(true);
    setErrorMessage('');
    try {
      const token = getTokenForRequest();
      const res = await apiFetch<any>('/api/gateway/initiate', {
        method: 'POST',
        headers: token ? { 'X-Payment-Token': token } : undefined,
        body: JSON.stringify({
          order_number: displayOrderNumber,
          gateway,
        }),
      });

      if (res.mode === 'sandbox') {
        setSandboxSession({
          gateway: res.gateway,
          order_number: res.order_number,
          amount: res.amount,
          gateway_transaction_id: res.gateway_transaction_id,
          signature_preview: res.signature_preview,
        });
      } else if (res.mode === 'redirect' && res.actionUrl && res.fields) {
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = res.actionUrl;
        Object.entries(res.fields).forEach(([k, v]) => {
          const input = document.createElement('input');
          input.type = 'hidden';
          input.name = k;
          input.value = String(v);
          form.appendChild(input);
        });
        document.body.appendChild(form);
        form.submit();
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Unable to start gateway payment.');
      showToast(err.message || 'Gateway error', 'error');
    } finally {
      setInitiatingGateway(false);
    }
  };

  const handleSandboxOutcome = async (outcome: 'success' | 'failure') => {
    if (!sandboxSession) return;
    setCompletingSandbox(true);
    try {
      const token = getTokenForRequest();
      const res = await apiFetch<{ ok: boolean; order: Order }>('/api/gateway/sandbox/complete', {
        method: 'POST',
        headers: token ? { 'X-Payment-Token': token } : undefined,
        body: JSON.stringify({
          order_number: sandboxSession.order_number,
          gateway: sandboxSession.gateway,
          outcome,
        }),
      });
      setSandboxSession(null);
      if (res.ok) {
        showToast('Payment completed and verified!', 'success');
      } else {
        setErrorMessage('Payment was declined in test gateway. You can retry or pay via Bank Transfer (Bank Alfalah).');
        showToast('Payment failed — please retry or use Bank Transfer.', 'error');
      }
      await refreshBootstrap();
      await loadPaymentDetails();
    } catch (err: any) {
      showToast(err.message || 'Sandbox completion failed', 'error');
    } finally {
      setCompletingSandbox(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-[var(--white)]">
        <div className="mx-auto max-w-3xl px-4 store-section space-y-6">
          <Skeleton className="h-10 w-64 border border-[var(--border)]" />
          <Skeleton className="h-56 w-full rounded-[var(--radius)] border border-[var(--border)]" />
          <Skeleton className="h-64 w-full rounded-[var(--radius)] border border-[var(--border)]" />
        </div>
      </div>
    );
  }

  if (authState === 'verify') {
    return (
      <div className="bg-[var(--white)]">
        <div className="mx-auto max-w-md px-4 store-section">
          <div className="store-card p-7 space-y-5">
            <div className="space-y-1.5">
              <p className="text-[11px] uppercase tracking-[0.2em] text-[var(--text-muted)]">Order Verification</p>
              <h1 className="text-2xl font-semibold text-[var(--text)]">Complete Your Payment</h1>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                For your security, verify the email and mobile number used when placing order{' '}
                <strong className="font-mono text-[var(--text)]">{displayOrderNumber}</strong>.
              </p>
            </div>
            <form onSubmit={handleVerifyAccess} className="space-y-4">
              <Input
                label="Order Email Address"
                type="email"
                required
                value={verifyEmail}
                onChange={(e) => setVerifyEmail(e.target.value)}
                placeholder="name@example.com"
              />
              <Input
                label="Mobile Number (03XXXXXXXXX)"
                type="tel"
                required
                value={verifyPhone}
                onChange={(e) => setVerifyPhone(e.target.value)}
                placeholder="03001234567"
              />
              <Button type="submit" className="w-full" disabled={verifyingAccess}>
                <Lock className="h-4 w-4" />
                <span>{verifyingAccess ? 'Verifying...' : 'Verify & Open Payment Page'}</span>
              </Button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  if (authState === 'forbidden' || authState === 'not_found' || !data) {
    return (
      <div className="bg-[var(--white)]">
        <div className="mx-auto max-w-lg px-4 store-section">
          <div className="store-card text-center space-y-4 p-8">
            <AlertTriangle className="h-10 w-10 text-[var(--dark)] mx-auto" />
            <h1 className="text-2xl font-semibold text-[var(--text)]">
              {authState === 'forbidden' ? 'Unauthorized Access' : 'Order Not Found'}
            </h1>
            <p className="text-sm text-[var(--text-muted)]">{errorMessage || 'Unable to access payment details for this order.'}</p>
            <div className="flex justify-center gap-3 pt-2">
              <Button onClick={() => navigate('/track-order')}>Track Order</Button>
              <Button variant="outline" onClick={() => navigate('/')}>
                Return Home
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const { order, bank_details: bank, gateway_mode: gatewayMode, whatsapp_number: whatsappNumber } = data;
  const statusMeta = getPaymentStatusMeta(order.payment_status, order.payment_method);
  const countdown = formatDeadlineCountdown(order.payment_deadline, nowMs);
  const canSubmitOrRetry =
    order.order_status !== 'cancelled' &&
    order.payment_method !== 'cod' &&
    (order.payment_status === 'pending' || order.payment_status === 'failed') &&
    !countdown.expired;

  const isBankView = useBankTransferMode || order.payment_method === 'bank_transfer';
  const waConfirmMsg = encodeURIComponent(
    `Assalam-o-Alaikum Outfits By KD! Regarding Order ${order.order_number} (Total: ${formatMoney(order.total, 'PKR')}). Status: ${statusMeta.label}.`
  );

  return (
    <div className="bg-[var(--white)]">
      <div className="mx-auto max-w-3xl px-4 store-section space-y-6">
        {/* Header Card */}
        <div className="store-card p-6 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] pb-5">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[var(--text-muted)]">Order Payment</p>
              <h1 className="text-2xl sm:text-3xl font-semibold text-[var(--text)] mt-1">
                Complete Your Payment
              </h1>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                Order Reference: <strong className="font-mono text-[var(--text)]">{order.order_number}</strong> · Customer:{' '}
                <span className="text-[var(--text)]">{order.shipping_address?.name || order.email}</span>
              </p>
            </div>
            <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-4 space-y-1">
              <span className="uppercase tracking-wider text-[var(--text-muted)]">Total Payable</span>
              <div className="flex items-center justify-between gap-2">
                <strong className="text-lg font-semibold text-[var(--text)] tabular-nums">
                  {formatMoney(order.total, currency)}
                </strong>
                <button
                  type="button"
                  onClick={() => handleCopy('Amount', String(order.total))}
                  className="inline-flex items-center gap-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-2 py-1 text-[11px] font-medium text-[var(--text)] hover:border-[var(--dark)] cursor-pointer"
                >
                  {copiedField === 'Amount' ? <Check className="h-3 w-3 text-[var(--dark)]" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedField === 'Amount' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-4 space-y-1">
              <span className="uppercase tracking-wider text-[var(--text-muted)]">Order Reference</span>
              <div className="flex items-center justify-between gap-2">
                <strong className="font-mono text-base font-semibold text-[var(--text)]">{order.order_number}</strong>
                <button
                  type="button"
                  onClick={() => handleCopy('Order Number', order.order_number)}
                  className="inline-flex items-center gap-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] px-2 py-1 text-[11px] font-medium text-[var(--text)] hover:border-[var(--dark)] cursor-pointer"
                >
                  {copiedField === 'Order Number' ? <Check className="h-3 w-3 text-[var(--dark)]" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedField === 'Order Number' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-4 space-y-1">
              <span className="uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-[var(--dark)]" />
                24h Payment Window
              </span>
              <p className={`font-mono text-sm font-semibold ${countdown.expired ? 'text-[var(--text-muted)] underline' : 'text-[var(--text)]'}`}>
                {order.payment_status === 'paid'
                  ? 'Completed'
                  : order.payment_status === 'cod'
                  ? 'Pay on Delivery'
                  : countdown.label || '24 Hours'}
              </p>
            </div>
          </div>

          {(order.payment_rejected_reason || errorMessage) && (
            <div className="rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--beige)] p-4 text-xs text-[var(--text)] space-y-1">
              <p className="font-semibold uppercase tracking-wider">Payment Attention Required</p>
              <p>{errorMessage || order.payment_rejected_reason}</p>
            </div>
          )}

          {/* Paid State */}
          {order.payment_status === 'paid' && (
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--beige)] p-6 space-y-3">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-7 w-7 text-[var(--dark)] shrink-0" />
                <div>
                  <h2 className="text-xl font-semibold text-[var(--text)]">Payment Verified &amp; Confirmed</h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Reference: <strong className="font-mono text-[var(--text)]">{order.payment_reference || order.gateway_transaction_id || 'Verified'}</strong>
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-3 pt-2">
                <Button onClick={() => navigate('/track-order')}>Track Order Status</Button>
                <Button variant="outline" onClick={() => navigate('/shop')}>
                  Continue Shopping
                </Button>
              </div>
            </div>
          )}

          {/* Awaiting Admin Verification State */}
          {order.payment_status === 'awaiting_verification' && (
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-6 space-y-4">
              <div className="flex items-start gap-3">
                <ShieldCheck className="h-6 w-6 text-[var(--dark)] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="text-xl font-semibold text-[var(--text)]">Payment Proof Submitted</h2>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    We have received your Bank Transfer proof (Transaction ID:{' '}
                    <strong className="font-mono text-[var(--text)]">{order.payment_reference}</strong>). Our team is verifying your transfer and will confirm your order shortly.
                  </p>
                </div>
              </div>
              {order.payment_proof_signed_url && (
                <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] p-3 space-y-2 max-w-xs">
                  <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">Uploaded Receipt</p>
                  <img
                    src={order.payment_proof_signed_url}
                    alt="Uploaded payment receipt"
                    width={320}
                    height={224}
                    loading="lazy"
                    decoding="async"
                    className="w-full max-h-56 object-contain rounded-[var(--radius)] border border-[var(--border)]"
                  />
                </div>
              )}
              <div className="flex flex-wrap gap-3">
                <a
                  href={`https://wa.me/${whatsappNumber}?text=${waConfirmMsg}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--dark)] px-4 py-2 text-xs font-semibold uppercase tracking-wider text-[var(--white)] hover:bg-[#2a2a2a] transition-colors"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>Message Support on WhatsApp</span>
                </a>
                <Button variant="outline" onClick={() => navigate('/track-order')}>
                  Track Order
                </Button>
              </div>
            </div>
          )}

          {/* Cancelled / Expired State */}
          {(order.order_status === 'cancelled' || (countdown.expired && canSubmitOrRetry === false && order.payment_status !== 'paid' && order.payment_status !== 'awaiting_verification' && order.payment_status !== 'cod')) && (
            <div className="rounded-[var(--radius)] border border-[var(--dark)] bg-[var(--beige)] p-5 text-xs space-y-3">
              <p className="font-semibold text-[var(--text)] uppercase tracking-wider">Order Cancelled / Window Expired</p>
              <p className="text-[var(--text-muted)]">
                This order is no longer active because the 24-hour payment deadline passed or the order was cancelled. Please place a fresh order if you still wish to purchase.
              </p>
              <Button onClick={() => navigate('/shop')}>Browse Collection</Button>
            </div>
          )}

          {/* Active Payment Completion Step */}
          {canSubmitOrRetry && (
            <>
              {isBankView ? (
                <div className="space-y-6">
                  {/* Bank Account Details Box (NEVER shown anywhere outside this authorized payment page & Admin Settings) */}
                  <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] p-5 sm:p-6 space-y-4">
                    <div className="flex items-center gap-2.5 border-b border-[var(--border)] pb-3">
                      <Landmark className="h-5 w-5 text-[var(--dark)]" />
                      <div>
                        <h2 className="text-lg font-semibold text-[var(--text)]">
                          Bank Transfer Instructions ({bank.bank_name || 'Bank Transfer'})
                        </h2>
                        <p className="text-[11px] text-[var(--text-muted)]">{bank.instructions}</p>
                      </div>
                    </div>

                    <div className="divide-y divide-[var(--border)] text-xs">
                      {[
                        { label: 'Bank', value: bank.bank_name },
                        { label: 'Account Title', value: bank.account_title },
                        { label: 'Account No', value: bank.account_no },
                        ...(bank.iban ? [{ label: 'IBAN', value: bank.iban }] : []),
                        { label: 'Amount to Transfer', value: formatMoney(order.total, 'PKR'), copyVal: String(order.total) },
                        { label: 'Order Reference', value: order.order_number },
                      ].map((row) => (
                        <div key={row.label} className="py-3 flex items-center justify-between gap-4">
                          <span className="text-[var(--text-muted)] uppercase tracking-wider">{row.label}</span>
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="font-mono text-sm font-semibold text-[var(--text)] truncate">
                              {row.value || '—'}
                            </span>
                            {row.value && (
                              <button
                                type="button"
                                onClick={() => handleCopy(row.label, row.copyVal || row.value)}
                                className="inline-flex items-center gap-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)] hover:border-[var(--dark)] shrink-0 cursor-pointer"
                              >
                                {copiedField === row.label ? <Check className="h-3 w-3 text-[var(--dark)]" /> : <Copy className="h-3 w-3" />}
                                <span>{copiedField === row.label ? 'Copied' : 'Copy'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Mandatory Transaction ID + Screenshot Proof Form */}
                  <form onSubmit={handleSubmitProof} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-5 sm:p-6 space-y-4">
                    <div>
                      <h3 className="text-lg font-semibold text-[var(--text)]">Submit Payment Proof</h3>
                      <p className="text-xs text-[var(--text-muted)] mt-0.5">
                        Both Transaction ID and payment receipt screenshot are required to confirm your order.
                      </p>
                    </div>

                    <Input
                      label="Transaction ID / Reference Number *"
                      required
                      value={transactionId}
                      onChange={(e) => setTransactionId(e.target.value)}
                      placeholder="e.g. FT2509812345 or RAAST-99812"
                    />

                    <div className="space-y-2">
                      <label className="block text-xs font-medium text-[var(--text)]">
                        Upload Payment Screenshot (JPG / PNG / WebP) *
                      </label>
                      <label className="flex flex-col items-center justify-center gap-2 rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--white)] p-5 text-center cursor-pointer hover:border-[var(--dark)] transition-colors">
                        <Upload className="h-5 w-5 text-[var(--dark)]" />
                        <span className="text-xs text-[var(--text)]">
                          {screenshotName ? `Selected: ${screenshotName}` : 'Tap to choose bank transfer receipt screenshot'}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">Max 5 MB · Private verification upload</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={handleScreenshotSelect}
                          className="hidden"
                        />
                      </label>

                      {screenshotDataUrl && (
                        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--white)] p-3 max-w-xs space-y-1.5">
                          <p className="text-[11px] font-medium text-[var(--text)]">Receipt image ready to upload</p>
                          <img
                            src={screenshotDataUrl}
                            alt="Payment screenshot preview"
                            width={320}
                            height={192}
                            loading="lazy"
                            decoding="async"
                            className="w-full max-h-48 object-contain rounded-[var(--radius)] border border-[var(--border)]"
                          />
                        </div>
                      )}
                    </div>

                    <Button type="submit" size="lg" className="w-full" disabled={submittingProof}>
                      <ShieldCheck className="h-4 w-4" />
                      <span>{submittingProof ? 'Submitting Proof...' : 'Submit Payment Proof for Verification'}</span>
                    </Button>
                  </form>
                </div>
              ) : (
                /* Gateway Checkout Step (JazzCash / Easypaisa / Card) */
                <div className="space-y-5">
                  {sandboxSession ? (
                    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-6 space-y-5">
                      <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] pb-4">
                        <div>
                          <p className="text-[11px] font-mono uppercase tracking-widest text-[var(--text-muted)]">
                            Sandbox Test Gateway · {sandboxSession.gateway.toUpperCase()}
                          </p>
                          <h2 className="text-xl font-semibold text-[var(--text)] mt-1">
                            Test Payment Session
                          </h2>
                          <p className="text-xs text-[var(--text-muted)] mt-1">
                            Txn Ref: <span className="font-mono text-[var(--text)]">{sandboxSession.gateway_transaction_id}</span> · Hash:{' '}
                            <span className="font-mono text-[var(--text)]">{sandboxSession.signature_preview}...</span>
                          </p>
                        </div>
                        <strong className="font-mono text-lg text-[var(--text)]">
                          {formatMoney(sandboxSession.amount, 'PKR')}
                        </strong>
                      </div>

                      <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                        Sandbox mode is active for end-to-end testing without live merchant credentials. Choose a signed callback outcome below:
                      </p>

                      <div className="flex flex-wrap gap-3">
                        <Button
                          type="button"
                          disabled={completingSandbox}
                          onClick={() => handleSandboxOutcome('success')}
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          <span>{completingSandbox ? 'Processing...' : 'Complete Test Payment (Paid)'}</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={completingSandbox}
                          onClick={() => handleSandboxOutcome('failure')}
                        >
                          <AlertTriangle className="h-4 w-4 text-[var(--dark)]" />
                          <span>Simulate Payment Failure</span>
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--off-white)] p-6 space-y-4">
                      <div className="flex items-center gap-3">
                        <CreditCard className="h-6 w-6 text-[var(--dark)]" />
                        <div>
                          <h2 className="text-xl font-semibold text-[var(--text)] uppercase">
                            Pay with {order.payment_method}
                          </h2>
                          <p className="text-xs text-[var(--text-muted)]">
                            {gatewayMode === 'sandbox'
                              ? 'Sandbox test flow enabled — securely signed test verification.'
                              : gatewayMode === 'live'
                              ? 'You will be redirected securely to complete payment.'
                              : 'Online wallet gateway is currently coming soon. Switch to Bank Transfer (Bank Alfalah) below.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-3">
                        {gatewayMode !== 'coming_soon' && (
                          <Button
                            type="button"
                            size="lg"
                            disabled={initiatingGateway}
                            onClick={() => handleInitiateGateway((order.payment_method as any) || 'jazzcash')}
                          >
                            <RefreshCw className="h-4 w-4" />
                            <span>
                              {initiatingGateway
                                ? 'Connecting...'
                                : order.payment_status === 'failed'
                                ? `Retry ${order.payment_method.toUpperCase()} Payment`
                                : `Proceed to ${order.payment_method.toUpperCase()}`}
                            </span>
                          </Button>
                        )}

                        <Button
                          type="button"
                          variant="outline"
                          size="lg"
                          onClick={() => setUseBankTransferMode(true)}
                        >
                          <Landmark className="h-4 w-4" />
                          <span>Pay via Bank Transfer ({bank.bank_name || 'Bank Alfalah'})</span>
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Order Items Summary */}
        <div className="store-card p-6 space-y-4">
          <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">Order Items</h2>
          <div className="divide-y divide-[var(--border)]">
            {(order.items || []).map((item, idx) => (
              <div key={idx} className="py-3 flex items-center justify-between text-xs">
                <div>
                  <p className="font-medium text-[var(--text)]">{item.title}</p>
                  <p className="text-[var(--text-muted)]">
                    {item.variant_title} × {item.quantity}
                  </p>
                </div>
                <span className="font-semibold text-[var(--text)] tabular-nums">
                  {formatMoney(item.price * item.quantity, currency)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
