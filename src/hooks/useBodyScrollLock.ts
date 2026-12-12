import { useEffect } from 'react';

let lockCount = 0;
let savedScrollY = 0;
let savedBodyOverflow = '';
let savedHtmlOverflow = '';
let savedBodyPaddingRight = '';
let savedBodyPosition = '';
let savedBodyTop = '';
let savedBodyLeft = '';
let savedBodyRight = '';
let savedBodyWidth = '';

/**
 * Locks background page scrolling while a modal or side drawer is open.
 * Compensates for scrollbar width to prevent layout shift and uses fixed
 * body positioning so iOS Safari cannot rubber-band scroll behind the overlay.
 */
export function useBodyScrollLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof window === 'undefined' || typeof document === 'undefined') return;

    const html = document.documentElement;
    const body = document.body;

    if (lockCount === 0) {
      savedScrollY = window.scrollY || window.pageYOffset || 0;
      savedBodyOverflow = body.style.overflow;
      savedHtmlOverflow = html.style.overflow;
      savedBodyPaddingRight = body.style.paddingRight;
      savedBodyPosition = body.style.position;
      savedBodyTop = body.style.top;
      savedBodyLeft = body.style.left;
      savedBodyRight = body.style.right;
      savedBodyWidth = body.style.width;

      const scrollbarWidth = Math.max(0, window.innerWidth - html.clientWidth);
      if (scrollbarWidth > 0) {
        const computedPad = parseFloat(window.getComputedStyle(body).paddingRight) || 0;
        body.style.paddingRight = `${computedPad + scrollbarWidth}px`;
      }

      html.style.overflow = 'hidden';
      body.style.overflow = 'hidden';
      body.style.position = 'fixed';
      body.style.top = `-${savedScrollY}px`;
      body.style.left = '0';
      body.style.right = '0';
      body.style.width = '100%';
    }

    lockCount += 1;

    return () => {
      lockCount = Math.max(0, lockCount - 1);
      if (lockCount === 0) {
        html.style.overflow = savedHtmlOverflow;
        body.style.overflow = savedBodyOverflow;
        body.style.paddingRight = savedBodyPaddingRight;
        body.style.position = savedBodyPosition;
        body.style.top = savedBodyTop;
        body.style.left = savedBodyLeft;
        body.style.right = savedBodyRight;
        body.style.width = savedBodyWidth;
        window.scrollTo({ top: savedScrollY, behavior: 'auto' });
      }
    };
  }, [active]);
}
