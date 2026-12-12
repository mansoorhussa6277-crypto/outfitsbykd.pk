import type { SiteSettings } from '../types/store';

export const RETURN_DAYS = 7;

export function getReturnDays(settings?: Pick<SiteSettings, 'return_days'> | null): number {
  const n = Number(settings?.return_days);
  if (Number.isFinite(n) && n >= 1) {
    return Math.round(n);
  }
  return RETURN_DAYS;
}

export function getReturnPolicyStatement(days: number = RETURN_DAYS): string {
  const d = Math.max(1, Math.round(Number(days) || RETURN_DAYS));
  return `Exchange or return is allowed within ${d} days of delivery only. No exchange or return after ${d} days.`;
}
