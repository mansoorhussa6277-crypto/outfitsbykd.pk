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
 * Triggers showcase opening animations via IntersectionObserver ONLY when the
 * whole showcase section has fully opened inside the visible viewport.
 * Zero scroll event listeners.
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
    if (!el || typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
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

    const evaluateEntry = (entry: IntersectionObserverEntry) => {
      const rect = entry.boundingClientRect;
      if (rect.height <= 0) return;
      const vh = window.innerHeight || document.documentElement.clientHeight || 800;
      const topInset = getStickyTopInset();
      const availH = Math.max(200, vh - topInset);

      if (!entry.isIntersecting) {
        triggerReset();
        return;
      }

      if (entered) return;

      if (rect.height <= availH * 0.98) {
        if (entry.intersectionRatio >= 0.94 || (rect.top >= topInset - 14 && rect.bottom <= vh + 14)) {
          triggerEnter();
        }
      } else if (rect.top <= topInset + 20 && rect.bottom >= vh - 20) {
        triggerEnter();
      }
    };

    const topInset = getStickyTopInset();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          evaluateEntry(entry);
        }
      },
      {
        threshold: [0, 0.15, 0.35, 0.55, 0.75, 0.88, 0.94, 0.98, 1],
        rootMargin: `${-topInset}px 0px 0px 0px`,
      }
    );

    observer.observe(el);

    return () => {
      observer.disconnect();
      clearTimers();
    };
  }, [ref, immediate, disabled, settleMs, readyKey, replay]);

  return { hasEntered, settled, forceSettle };
}
