import type { ShowcaseConfig, ShowcaseDress } from '../types/store';

export interface ShowcasePayload {
  dresses: ShowcaseDress[];
  shoes: any[];
  rotateCards: any[];
  defaultCenterIndex: number;
  config: Partial<ShowcaseConfig>;
  degraded?: boolean;
  fetchedAt: number;
}

let cachedPayload: ShowcasePayload | null = null;
let inFlightPromise: Promise<ShowcasePayload | null> | null = null;

function normalizePayload(raw: any): ShowcasePayload {
  const dresses = Array.isArray(raw?.dresses) ? raw.dresses.slice(0, 50) : [];
  const shoes = Array.isArray(raw?.shoes) ? raw.shoes : [];
  const rotateCards = Array.isArray(raw?.rotateCards) ? raw.rotateCards : [];
  const config = raw?.config && typeof raw.config === 'object' ? raw.config : {};
  const defaultCenterIndex =
    typeof raw?.defaultCenterIndex === 'number' ? raw.defaultCenterIndex : 0;
  return {
    dresses,
    shoes,
    rotateCards,
    defaultCenterIndex,
    config,
    degraded: Boolean(raw?.degraded),
    fetchedAt: Date.now(),
  };
}

export function getCachedShowcasePayload(): ShowcasePayload | null {
  return cachedPayload;
}

export function invalidateShowcaseCache(): void {
  cachedPayload = null;
  inFlightPromise = null;
}

/**
 * Fetches /api/showcase ONCE and shares the same in-flight promise and cached
 * result across CollectionShowcase, ShoeShowcase3D, and RotateCardsShowcase.
 */
export async function fetchShowcasePayload(options?: {
  forceFresh?: boolean;
  usePrefetch?: boolean;
}): Promise<ShowcasePayload | null> {
  const forceFresh = Boolean(options?.forceFresh);
  const usePrefetch = options?.usePrefetch !== false;

  if (!forceFresh && cachedPayload) {
    return cachedPayload;
  }

  if (!forceFresh && inFlightPromise) {
    return inFlightPromise;
  }

  let currentPromise: Promise<ShowcasePayload | null> | null = null;
  currentPromise = (async () => {
    try {
      let data: any = null;
      if (typeof window !== 'undefined' && usePrefetch && !forceFresh) {
        const win = window as any;
        if (win.__OBKD_PREFETCH__?.showcase) {
          const p = win.__OBKD_PREFETCH__.showcase;
          win.__OBKD_PREFETCH__.showcase = null;
          data = await p;
        }
      }
      if (!data) {
        const res = await fetch(`/api/showcase?_t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return cachedPayload;
        data = await res.json();
      }
      if (!data || typeof data !== 'object') {
        return cachedPayload;
      }
      const normalized = normalizePayload(data);
      if (normalized.degraded && cachedPayload && (cachedPayload.dresses.length > 0 || cachedPayload.shoes.length > 0 || cachedPayload.rotateCards.length > 0)) {
        return cachedPayload;
      }
      if (!normalized.degraded) {
        cachedPayload = normalized;
      }
      return normalized;
    } catch {
      return cachedPayload;
    } finally {
      if (inFlightPromise === currentPromise) {
        inFlightPromise = null;
      }
    }
  })();

  inFlightPromise = currentPromise;
  return currentPromise;
}
