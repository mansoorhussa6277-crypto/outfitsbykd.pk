declare const __OBKD_BUILD_ID__: string | undefined;

const BUILD_ID_STORAGE_KEY = 'obkd_build_id';
const RELOAD_GUARD_KEY = 'obkd_build_reload_id';
const STALE_CACHE_KEYS = [
  'obkd_bootstrap_cache_v1',
  'obkd_home_cache_v1',
];

export function getAppBuildId(): string {
  if (typeof window !== 'undefined' && typeof (window as any).__OBKD_BUILD_ID__ === 'string') {
    return (window as any).__OBKD_BUILD_ID__;
  }
  if (typeof __OBKD_BUILD_ID__ === 'string') {
    return __OBKD_BUILD_ID__;
  }
  return '';
}

export function clearStorefrontCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    for (const key of STALE_CACHE_KEYS) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
  try {
    if ('caches' in window && typeof window.caches?.keys === 'function') {
      window.caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => window.caches.delete(k))))
        .catch(() => {});
    }
  } catch {
    // Ignore cache storage errors
  }
}

/**
 * Synchronously checks whether the browser is running a newer deployment than
 * its last saved localStorage snapshot. If so, clears stale storefront caches
 * BEFORE React reads them so pushed changes show up immediately.
 */
export function ensureFreshBuildCaches(): void {
  if (typeof window === 'undefined') return;
  const currentId = getAppBuildId();
  if (!currentId) return;
  try {
    const previousId = window.localStorage.getItem(BUILD_ID_STORAGE_KEY);
    if (previousId !== currentId) {
      clearStorefrontCaches();
      window.localStorage.setItem(BUILD_ID_STORAGE_KEY, currentId);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Checks /version.json (served no-store) when a tab loads or resumes from background.
 * If Cloudflare has a newer build live, clears stale caches and reloads cleanly once.
 */
export function startBuildVersionWatcher(): () => void {
  if (typeof window === 'undefined') return () => {};
  const currentId = getAppBuildId();
  // Skip live reload checks during local Vite dev mode
  if (!currentId || import.meta.env.DEV) return () => {};

  let stopped = false;
  let checking = false;

  const checkForUpdate = async () => {
    if (stopped || checking || document.hidden) return;
    checking = true;
    try {
      const res = await fetch(`/version.json?_t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      const serverId = typeof data?.buildId === 'string' ? data.buildId.trim() : '';
      if (!serverId || serverId === currentId) return;

      const lastReloadedId = window.sessionStorage.getItem(RELOAD_GUARD_KEY);
      if (lastReloadedId === serverId) return;

      window.sessionStorage.setItem(RELOAD_GUARD_KEY, serverId);
      clearStorefrontCaches();
      window.localStorage.setItem(BUILD_ID_STORAGE_KEY, serverId);

      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('_v', serverId);
      window.location.replace(nextUrl.toString());
    } catch {
      // Ignore transient network failures
    } finally {
      checking = false;
    }
  };

  const onVisibility = () => {
    if (!document.hidden) {
      checkForUpdate();
    }
  };

  const timer = window.setTimeout(checkForUpdate, 1500);
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
