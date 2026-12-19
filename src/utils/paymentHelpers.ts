export function normalizeOrderNumberKey(orderNumber: string): string {
  const clean = String(orderNumber || '').trim();
  if (!clean) return '';
  return clean.startsWith('#') ? clean : `#${clean}`;
}

export function saveOrderPaymentToken(orderNumber: string, token: string | null | undefined) {
  if (!orderNumber || !token) return;
  try {
    const key = `obkd_pay_tok_${normalizeOrderNumberKey(orderNumber)}`;
    sessionStorage.setItem(key, token);
  } catch {
    // ignore storage limits
  }
}

export function getOrderPaymentToken(orderNumber: string): string {
  if (!orderNumber) return '';
  try {
    const key = `obkd_pay_tok_${normalizeOrderNumberKey(orderNumber)}`;
    return sessionStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

export function normalizePkMobile(raw: string): string {
  let digits = String(raw || '').replace(/[^\d+]/g, '');
  if (digits.startsWith('+92')) digits = '0' + digits.slice(3);
  else if (digits.startsWith('92') && digits.length === 12) digits = '0' + digits.slice(2);
  return digits;
}

export function isValidPkMobile(raw: string): boolean {
  return /^03\d{9}$/.test(normalizePkMobile(raw));
}

export function getPaymentStatusMeta(
  paymentStatus: string | undefined,
  paymentMethod?: string | undefined
): { label: string; tone: 'accent' | 'success' | 'danger' | 'neutral' } {
  const st = String(paymentStatus || 'pending').toLowerCase();
  if (st === 'paid') return { label: 'Paid & Verified', tone: 'success' };
  if (st === 'cod' || (paymentMethod === 'cod' && st === 'pending')) {
    return { label: 'Confirmed (COD)', tone: 'success' };
  }
  if (st === 'awaiting_verification' || st === 'proof_submitted') {
    return { label: 'Paid · Verification Pending', tone: 'accent' };
  }
  if (st === 'failed' || st === 'rejected') return { label: 'Payment Failed', tone: 'danger' };
  if (st === 'refunded') return { label: 'Refunded', tone: 'neutral' };
  return { label: 'Pending Payment', tone: 'accent' };
}

export function canPayOrderNow(order: {
  payment_method?: string;
  payment_status?: string;
  order_status?: string;
} | null | undefined): boolean {
  if (!order) return false;
  if (order.order_status === 'cancelled') return false;
  if (order.payment_method === 'cod') return false;
  return order.payment_status === 'pending' || order.payment_status === 'failed';
}

export function formatDeadlineCountdown(deadlineIso: string | null | undefined, nowMs = Date.now()): {
  expired: boolean;
  label: string;
} {
  if (!deadlineIso) return { expired: false, label: '' };
  const target = Date.parse(deadlineIso);
  if (!Number.isFinite(target)) return { expired: false, label: '' };
  const diff = target - nowMs;
  if (diff <= 0) return { expired: true, label: 'Expired' };
  const hrs = Math.floor(diff / 3_600_000);
  const mins = Math.floor((diff % 3_600_000) / 60_000);
  const secs = Math.floor((diff % 60_000) / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return { expired: false, label: `${pad(hrs)}h : ${pad(mins)}m : ${pad(secs)}s` };
}
