import { useCallback, useEffect, useState, type RefObject } from 'react';

interface UseFullSectionRevealOptions {
  /** Skip entrance delay (e.g. admin preview mode). */
  immediate?: boolean;
  /** Disable animation effects entirely. */
  disabled?: boolean;
  /** Duration (ms) after entering before marking `settled = true`. */
  settleMs?: number;
  /** Re-bind observer when content mounts asynchronously (e.g. after loading completes). */
  readyKey?: string | number | boolean;
  /** If true, resets and replays when scrolled completely off-screen and back. */
  replay?: boolean;
}

function getStickyTopInset(): number {
  if (typeof document === 'undefined') return 0;
  const header = document.querySelector('header');
  if (!header) return 0;
  const stickyWrapper = header.closest('.sticky, .fixed') as HTMLElement | null;
  const el = stickyWrapper || header;
  const style = window.getComputedStyle(el);
  if (style.position !== 'sticky' && style.position !== 'fixed') return 0;
  const rect = el.getBoundingClientRect();
  return rect.bottom > 0 && rect.bottom < window.innerHeight * 0.45 ? Math.round(rect.bottom) : 0;
}

/**
 * Triggers showcase opening animations ONLY when the whole showcase section
 * has fully opened inside the visible viewport (below any sticky header).
 * Handles tall sections on small screens gracefully so they never stall hidden.
 */
export function useFullSectionReveal(
  ref: RefObject<HTMLElement | null>,
  {
    immediate = false,
    disabled = false,
    settleMs = 1200,
    readyKey,
    replay = true,
  }: UseFullSectionRevealOptions = {}
) {
  const [hasEntered, setHasEntered] = useState<boolean>(Boolean(immediate || disabled));
  const [settled, setSettled] = useState<boolean>(Boolean(immediate || disabled));

  const forceSettle = useCallback(() => {
    setHasEntered(true);
    setSettled(true);
  }, []);

  useEffect(() => {
    if (immediate || disabled) {
      setHasEntered(true);
      setSettled(true);
      return;
    }

    const el = ref.current;
    if (!el || typeof window === 'undefined') {
      setHasEntered(true);
      setSettled(true);
      return;
    }

    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (prefersReduced) {
      setHasEntered(true);
      setSettled(true);
      return;
    }

    let settleTimer: number | undefined;
    let rafId: number | undefined;
    let entered = false;

    const clearTimers = () => {
      if (settleTimer !== undefined) {
        window.clearTimeout(settleTimer);
        settleTimer = undefined;
      }
      if (rafId !== undefined) {
        window.cancelAnimationFrame(rafId);
        rafId = undefined;
      }
    };

    const triggerEnter = () => {
      if (entered) return;
      entered = true;
      clearTimers();
      rafId = window.requestAnimationFrame(() => {
        setHasEntered(true);
        setSettled(false);
        settleTimer = window.setTimeout(() => {
          setSettled(true);
        }, Math.max(100, settleMs));
      });
    };

    const triggerReset = () => {
      if (!replay || !entered) return;
      entered = false;
      clearTimers();
      setHasEntered(false);
      setSettled(false);
    };

    const evaluateVisibility = () => {
      const target = ref.current;
      if (!target) return;
      const rect = target.getBoundingClientRect();
      if (rect.height <= 0) return;

      const vh = window.innerHeight || document.documentElement.clientHeight || 800;
      const topInset = getStickyTopInset();
      const availH = Math.max(200, vh - topInset);

      // Reset only when the entire section has scrolled completely off-screen
      if (rect.bottom < topInset - 24 || rect.top > vh + 24) {
        triggerReset();
        return;
      }

      if (entered) return;

      if (rect.height <= availH * 0.98) {
        // Section fits on screen: wait until BOTH top and bottom edges are fully visible
        const topOk = rect.top >= topInset - 14;
        const bottomOk = rect.bottom <= vh + 14;
        if (topOk && bottomOk) {
          triggerEnter();
        }
      } else {
        // Section is taller than viewport: wait until it completely fills the screen
        const topOk = rect.top <= topInset + 20;
        const bottomOk = rect.bottom >= vh - 20;
        if (topOk && bottomOk) {
          triggerEnter();
        }
      }
    };

    // Initial check in case the section is already fully visible on load
    evaluateVisibility();

    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            () => {
              evaluateVisibility();
            },
            {
              threshold: [0, 0.1, 0.25, 0.5, 0.75, 0.85, 0.92, 0.98, 1],
              rootMargin: '0px',
            }
          )
        : null;

    observer?.observe(el);
    window.addEventListener('scroll', evaluateVisibility, { passive: true });
    window.addEventListener('resize', evaluateVisibility, { passive: true });

    return () => {
      observer?.disconnect();
      window.removeEventListener('scroll', evaluateVisibility);
      window.removeEventListener('resize', evaluateVisibility);
      clearTimers();
    };
  }, [ref, immediate, disabled, settleMs, readyKey, replay]);

  return { hasEntered, settled, forceSettle };
}
