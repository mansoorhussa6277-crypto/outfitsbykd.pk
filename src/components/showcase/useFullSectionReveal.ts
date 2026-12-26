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
  /** If true, resets and replays every time the section is scrolled off-screen and back. */
  replay?: boolean;
  /** Minimum visible fraction of the section required to start the reveal (default 0.75). */
  fullRatio?: number;
  /** Minimum visible fraction of the unobstructed viewport height required to start (default 0.82). */
  fullCoverage?: number;
  /** Whether to allow the partial-visibility fallback timer for short viewports (default true). */
  useFallback?: boolean;
  /** Optional pause (ms) after the section becomes fully visible before starting the reveal. */
  startDelayMs?: number;
  /** If true, uses an unobstructed-viewport reset observer so hiding behind sticky headers resets replay. */
  resetWhenOutOfUnobstructedView?: boolean;
  /** Optional max visible ratio at or below which the showcase resets for replay when leaving view. */
  resetRatio?: number;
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

const OBSERVER_THRESHOLDS = [0, 0.04, 0.08, 0.15, 0.25, 0.35, 0.5, 0.65, 0.75, 0.85, 0.92, 0.96, 1];
const RESET_THRESHOLDS = [0, 0.04, 0.08, 0.14];

/**
 * Shared reveal & replay hook used by all three storefront showcases.
 *
 * - Uses IntersectionObserver + an initial rect check (zero scroll event listeners).
 * - Computes live sticky-header inset dynamically so mobile chrome or dynamic
 *   headers never trap a showcase in its hidden pre-animation state.
 * - Starts automatically once the showcase fills the viewport (no tap/swipe needed).
 * - Replays cleanly from frame 0 every time the user scrolls away and returns.
 */
export function useFullSectionReveal(
  ref: RefObject<HTMLElement | null>,
  {
    immediate = false,
    disabled = false,
    settleMs = 1200,
    readyKey,
    replay = true,
    fullRatio = 0.75,
    fullCoverage = 0.82,
    useFallback = true,
    startDelayMs = 0,
    resetWhenOutOfUnobstructedView = false,
    resetRatio,
  }: UseFullSectionRevealOptions = {}
) {
  const skipAnimation = Boolean(immediate || disabled);
  const [hasEntered, setHasEntered] = useState<boolean>(skipAnimation);
  const [settled, setSettled] = useState<boolean>(skipAnimation);
  const [enterCycle, setEnterCycle] = useState<number>(0);

  const enteredRef = useRef<boolean>(skipAnimation);
  const pendingStartRef = useRef<boolean>(false);
  const clearTimersRef = useRef<() => void>(() => {});

  const forceSettle = useCallback(() => {
    clearTimersRef.current();
    pendingStartRef.current = false;
    enteredRef.current = true;
    setHasEntered(true);
    setSettled(true);
  }, []);

  useEffect(() => {
    if (skipAnimation) {
      clearTimersRef.current();
      pendingStartRef.current = false;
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
    let startDelayTimer: number | undefined;
    let fallbackTimer: number | undefined;
    let raf1: number | undefined;
    let raf2: number | undefined;

    const clearTimers = () => {
      if (settleTimer !== undefined) {
        window.clearTimeout(settleTimer);
        settleTimer = undefined;
      }
      if (startDelayTimer !== undefined) {
        window.clearTimeout(startDelayTimer);
        startDelayTimer = undefined;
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
      pendingStartRef.current = false;
    };
    clearTimersRef.current = clearTimers;

    const commitEnter = () => {
      if (enteredRef.current) return;
      enteredRef.current = true;
      pendingStartRef.current = false;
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

    const triggerEnter = () => {
      if (enteredRef.current || pendingStartRef.current) return;
      clearTimers();
      if (startDelayMs > 0) {
        pendingStartRef.current = true;
        startDelayTimer = window.setTimeout(() => {
          startDelayTimer = undefined;
          pendingStartRef.current = false;
          const current = el.getBoundingClientRect();
          const curVh = window.innerHeight || document.documentElement.clientHeight || 800;
          const curTop = getStickyTopInset();
          const curAvail = Math.max(180, curVh - curTop);
          const curVisH = Math.max(0, Math.min(current.bottom, curVh) - Math.max(current.top, curTop));
          if (
            current.height > 0 &&
            (curVisH / current.height >= Math.max(0.55, fullRatio - 0.16) ||
              curVisH / curAvail >= Math.max(0.65, fullCoverage - 0.14))
          ) {
            commitEnter();
          }
        }, startDelayMs);
      } else {
        commitEnter();
      }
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

      const visibleTop = Math.max(rect.top, topInset);
      const visibleBottom = Math.min(rect.bottom, vh);
      const visibleH = Math.max(0, visibleBottom - visibleTop);
      const visibleRatio = visibleH / rect.height;
      const viewportCoverage = visibleH / availH;

      const completelyOffScreen =
        !isIntersecting ||
        rect.bottom <= topInset - 8 ||
        rect.top >= vh + 8 ||
        (resetRatio !== undefined && visibleRatio <= resetRatio);
      if (completelyOffScreen) {
        triggerReset();
        return;
      }

      if (enteredRef.current) return;

      const edgeTolerance = useFallback ? 24 : 16;
      const isFullyVisible =
        visibleRatio >= fullRatio ||
        viewportCoverage >= fullCoverage ||
        (rect.top <= topInset + edgeTolerance && rect.bottom >= vh - edgeTolerance);

      if (isFullyVisible) {
        triggerEnter();
        return;
      }

      // Cancel a queued delayed start if the user scrolls back out before it fires
      if (pendingStartRef.current && startDelayTimer !== undefined && visibleRatio < Math.max(0.5, fullRatio - 0.2)) {
        clearTimers();
      }

      // Optional safety fallback for unusually short viewports where ratio stays between 0.50 and fullRatio
      if (useFallback && (visibleRatio >= 0.5 || viewportCoverage >= 0.58)) {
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

    // Optional unobstructed-viewport observer so scrolling past a sticky header ALWAYS triggers replay reset
    let resetObserver: IntersectionObserver | null = null;
    if (replay && resetWhenOutOfUnobstructedView) {
      const topInset = getStickyTopInset();
      resetObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (
              !entry.isIntersecting ||
              (resetRatio !== undefined && entry.intersectionRatio <= resetRatio)
            ) {
              triggerReset();
            }
          }
        },
        {
          rootMargin: `${-topInset}px 0px 0px 0px`,
          threshold: RESET_THRESHOLDS,
        }
      );
      resetObserver.observe(el);
    }

    // Immediate initial check in case the showcase is already visible when mounted/loaded
    const initRaf = window.requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight || document.documentElement.clientHeight || 800;
      const intersecting = rect.height > 0 && rect.bottom > 0 && rect.top < vh;
      evaluateRect(rect, intersecting);
    });

    return () => {
      observer.disconnect();
      resetObserver?.disconnect();
      window.cancelAnimationFrame(initRaf);
      clearTimers();
    };
  }, [
    ref,
    skipAnimation,
    settleMs,
    readyKey,
    replay,
    fullRatio,
    fullCoverage,
    useFallback,
    startDelayMs,
    resetWhenOutOfUnobstructedView,
    resetRatio,
  ]);

  return { hasEntered, settled, enterCycle, forceSettle };
}
