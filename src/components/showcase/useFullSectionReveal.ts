import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

interface UseFullSectionRevealOptions {
  /** Skip entrance delay (e.g. admin preview mode). */
  immediate?: boolean;
  /** Disable animation effects entirely. */
  disabled?: boolean;
  /** Duration (ms) after entering before marking `settled = true`. */
  settleMs?: number;
  /** Re-bind observer when content mounts asynchronously (e.g. after loading completes). */
  readyKey?: string | number | boolean;
  /** If true, resets and replays every time the section is scrolled completely off-screen and back. */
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

const OBSERVER_THRESHOLDS = [0, 0.05, 0.15, 0.25, 0.35, 0.5, 0.65, 0.72, 0.8, 0.9, 1];

/**
 * Shared reveal & replay hook used by all three storefront showcases.
 *
 * - Uses IntersectionObserver + an initial rect check (zero scroll event listeners).
 * - Computes live sticky-header inset dynamically so mobile chrome or dynamic
 *   headers never trap a showcase in its hidden pre-animation state.
 * - Starts automatically once the showcase fills the viewport (no tap/swipe needed).
 * - Replays cleanly from frame 0 every time the user scrolls completely away and returns.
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
  const skipAnimation = Boolean(immediate || disabled);
  const [hasEntered, setHasEntered] = useState<boolean>(skipAnimation);
  const [settled, setSettled] = useState<boolean>(skipAnimation);
  const [enterCycle, setEnterCycle] = useState<number>(0);

  const enteredRef = useRef<boolean>(skipAnimation);
  const clearTimersRef = useRef<() => void>(() => {});

  const forceSettle = useCallback(() => {
    clearTimersRef.current();
    enteredRef.current = true;
    setHasEntered(true);
    setSettled(true);
  }, []);

  useEffect(() => {
    if (skipAnimation) {
      clearTimersRef.current();
      enteredRef.current = true;
      setHasEntered(true);
      setSettled(true);
      return;
    }

    const el = ref.current;
    if (!el || typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      enteredRef.current = true;
      setHasEntered(true);
      setSettled(true);
      return;
    }

    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (prefersReduced) {
      enteredRef.current = true;
      setHasEntered(true);
      setSettled(true);
      return;
    }

    let settleTimer: number | undefined;
    let fallbackTimer: number | undefined;
    let raf1: number | undefined;
    let raf2: number | undefined;

    const clearTimers = () => {
      if (settleTimer !== undefined) {
        window.clearTimeout(settleTimer);
        settleTimer = undefined;
      }
      if (fallbackTimer !== undefined) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = undefined;
      }
      if (raf1 !== undefined) {
        window.cancelAnimationFrame(raf1);
        raf1 = undefined;
      }
      if (raf2 !== undefined) {
        window.cancelAnimationFrame(raf2);
        raf2 = undefined;
      }
    };
    clearTimersRef.current = clearTimers;

    const triggerEnter = () => {
      if (enteredRef.current) return;
      enteredRef.current = true;
      clearTimers();
      // Double rAF guarantees the browser paints the hidden/start state before animating
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setEnterCycle((c) => c + 1);
          setHasEntered(true);
          setSettled(false);
          settleTimer = window.setTimeout(() => {
            setSettled(true);
          }, Math.max(120, settleMs));
        });
      });
    };

    const triggerReset = () => {
      if (!replay) return;
      clearTimers();
      if (!enteredRef.current) return;
      enteredRef.current = false;
      setHasEntered(false);
      setSettled(false);
    };

    const evaluateRect = (rect: DOMRectReadOnly, isIntersecting: boolean) => {
      if (rect.height <= 0) return;
      const vh = window.innerHeight || document.documentElement.clientHeight || 800;
      const topInset = getStickyTopInset();
      const availH = Math.max(180, vh - topInset);

      const completelyOffScreen = !isIntersecting || rect.bottom <= topInset - 8 || rect.top >= vh + 8;
      if (completelyOffScreen) {
        triggerReset();
        return;
      }

      if (enteredRef.current) return;

      const visibleTop = Math.max(rect.top, topInset);
      const visibleBottom = Math.min(rect.bottom, vh);
      const visibleH = Math.max(0, visibleBottom - visibleTop);
      const visibleRatio = visibleH / rect.height;
      const viewportCoverage = visibleH / availH;

      const isFullyVisible =
        visibleRatio >= 0.75 ||
        viewportCoverage >= 0.82 ||
        (rect.top <= topInset + 24 && rect.bottom >= vh - 24);

      if (isFullyVisible) {
        triggerEnter();
        return;
      }

      // Safety fallback for unusually short viewports where ratio stays between 0.50 and 0.75
      if (visibleRatio >= 0.5 || viewportCoverage >= 0.58) {
        if (fallbackTimer === undefined) {
          fallbackTimer = window.setTimeout(() => {
            fallbackTimer = undefined;
            const current = el.getBoundingClientRect();
            const curVh = window.innerHeight || document.documentElement.clientHeight || 800;
            const curTop = getStickyTopInset();
            const curVisH = Math.max(0, Math.min(current.bottom, curVh) - Math.max(current.top, curTop));
            if (current.height > 0 && curVisH / current.height >= 0.45) {
              triggerEnter();
            }
          }, 650);
        }
      } else if (fallbackTimer !== undefined) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = undefined;
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          evaluateRect(entry.boundingClientRect, entry.isIntersecting);
        }
      },
      {
        threshold: OBSERVER_THRESHOLDS,
      }
    );

    observer.observe(el);

    // Immediate initial check in case the showcase is already visible when mounted/loaded
    const initRaf = window.requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight || document.documentElement.clientHeight || 800;
      const intersecting = rect.height > 0 && rect.bottom > 0 && rect.top < vh;
      evaluateRect(rect, intersecting);
    });

    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(initRaf);
      clearTimers();
    };
  }, [ref, skipAnimation, settleMs, readyKey, replay]);

  return { hasEntered, settled, enterCycle, forceSettle };
}
