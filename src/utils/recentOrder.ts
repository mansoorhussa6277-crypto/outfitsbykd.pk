export interface RecentOrderRef {
  order_number: string;
  phone?: string;
  email?: string;
  placed_at: string;
  total?: number;
  payment_status?: string;
  payment_method?: string;
}

const STORAGE_KEY = 'obkd_last_placed_order_v1';

// Module-level flag resets on every new tab/open or browser hard/soft refresh,
// while staying true across client-side SPA route transitions.
let handledPopupThisLoad = false;

export function readRecentCustomerOrder(): RecentOrderRef | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.order_number) return null;
    return {
      order_number: String(parsed.order_number),
      phone: parsed.phone ? String(parsed.phone) : undefined,
      email: parsed.email ? String(parsed.email) : undefined,
      placed_at: parsed.placed_at ? String(parsed.placed_at) : new Date().toISOString(),
      total: Number.isFinite(Number(parsed.total)) ? Number(parsed.total) : undefined,
      payment_status: parsed.payment_status ? String(parsed.payment_status) : undefined,
      payment_method: parsed.payment_method ? String(parsed.payment_method) : undefined,
    };
  } catch {
    return null;
  }
}

export function saveRecentCustomerOrder(ref: RecentOrderRef): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (!ref?.order_number) return;
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        order_number: String(ref.order_number),
        phone: ref.phone ? String(ref.phone) : '',
        email: ref.email ? String(ref.email) : '',
        placed_at: ref.placed_at || new Date().toISOString(),
        total: Number.isFinite(Number(ref.total)) ? Number(ref.total) : undefined,
        payment_status: ref.payment_status ? String(ref.payment_status) : undefined,
        payment_method: ref.payment_method ? String(ref.payment_method) : undefined,
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function shouldShowReturningOrderPopup(): boolean {
  if (handledPopupThisLoad) return false;
  return Boolean(readRecentCustomerOrder());
}

export function markReturningOrderPopupHandled(): void {
  handledPopupThisLoad = true;
}
