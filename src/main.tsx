import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { clearStorefrontCaches, ensureFreshBuildCaches, startBuildVersionWatcher } from './utils/buildVersion';

if (typeof window !== 'undefined') {
  if ('scrollRestoration' in window.history) {
    window.history.scrollRestoration = 'manual';
  }

  // Clear stale localStorage & Cache Storage BEFORE React mounts whenever a new build deploys
  ensureFreshBuildCaches();

  // Auto-reload once if Vite detects a missing hashed JS/CSS chunk after a fresh push
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    try {
      const key = 'obkd_preload_reload_ts';
      const last = Number(window.sessionStorage.getItem(key) || '0');
      const now = Date.now();
      if (now - last < 15000) return;
      window.sessionStorage.setItem(key, String(now));
      clearStorefrontCaches();
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('_v', String(now));
      window.location.replace(nextUrl.toString());
    } catch {
      // Ignore storage errors
    }
  });
}

createRoot(document.getElementById('root')!).render(<App />);

if (typeof window !== 'undefined') {
  startBuildVersionWatcher();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((reg) => {
        reg.update().catch(() => {}).finally(() => {
          reg.unregister().catch(() => {});
        });
      });
    }).catch(() => {});
    if ('caches' in window) {
      caches.keys().then((keys) => {
        keys.forEach((k) => caches.delete(k).catch(() => {}));
      }).catch(() => {});
    }
  }
}
