import React, { useCallback, useEffect, useRef } from 'react';

export interface BagDropSnapshot {
  runId: number;
  imageUrl: string;
  startRect: { left: number; top: number; width: number; height: number };
  tier?: 'mobile' | 'tablet' | 'desktop';
  reducedMotion?: boolean;
  /** Optional inline clipPath inset (e.g. hanger clip for hanging cutouts). */
  clipPath?: string;
  /** Optional drop-shadow filter for transparent cutouts. */
  dropShadow?: string;
  /** Object fit class for the flying image. Defaults to 'object-contain'. */
  imgFitClass?: string;
  /** Extra classes for the flying image (e.g. 'mix-blend-multiply' or 'rounded-2xl'). */
  imgExtraClass?: string;
  /** Optional wrapper border/background classes for solid card photos (e.g. rotate cards). */
  cardFrameClass?: string;
  /** Called right as the item drops into the bag (for cart commit). */
  onCommit?: () => void;
  /** Called once the bag finishes disappearing after the drop. */
  onComplete: () => void;
}

const BAG_DIMS = {
  mobile: { boxWidth: 148, boxHeight: 102, sideWidth: 20, mouthHeight: 12 },
  tablet: { boxWidth: 178, boxHeight: 122, sideWidth: 24, mouthHeight: 14 },
  desktop: { boxWidth: 196, boxHeight: 134, sideWidth: 28, mouthHeight: 16 },
} as const;

export function getBagDropTier(): 'mobile' | 'tablet' | 'desktop' {
  if (typeof window === 'undefined') return 'desktop';
  const w = window.innerWidth;
  if (w < 768) return 'mobile';
  if (w < 1024) return 'tablet';
  return 'desktop';
}

export function prefersReducedMotionNow(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

/**
 * Exact matte-black KD shopping bag drop animation matching CollectionShowcase:
 * bag rises from bottom-right -> item lifts off, glides over & shrinks into the
 * bag mouth strictly between the back and front panels -> weighted catch dip +
 * handle sway + shadow pulse -> bag smoothly disappears down -> opens checkout.
 */
export function BagDropAnimationOverlay({ snapshot }: { snapshot: BagDropSnapshot | null }) {
  const bagShadowRef = useRef<HTMLDivElement | null>(null);
  const boxBackRef = useRef<HTMLDivElement | null>(null);
  const boxFrontRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<SVGSVGElement | null>(null);
  const clipPocketRef = useRef<HTMLDivElement | null>(null);
  const animItemRef = useRef<HTMLDivElement | null>(null);

  const buyAnimsRef = useRef<Animation[]>([]);
  const buyTimersRef = useRef<number[]>([]);
  const lastRunIdRef = useRef<number>(0);
  const hasCommittedRef = useRef<boolean>(false);

  const cleanupAnims = useCallback(() => {
    for (const id of buyTimersRef.current) {
      window.clearTimeout(id);
    }
    buyTimersRef.current = [];
    for (const anim of buyAnimsRef.current) {
      try {
        anim.cancel();
      } catch {
        // ignore already finished animations
      }
    }
    buyAnimsRef.current = [];
  }, []);

  useEffect(() => {
    if (!snapshot || snapshot.runId === 0) {
      hasCommittedRef.current = false;
      cleanupAnims();
      return;
    }
    if (lastRunIdRef.current === snapshot.runId) {
      return;
    }
    lastRunIdRef.current = snapshot.runId;
    hasCommittedRef.current = false;
    cleanupAnims();

    const bagShadow = bagShadowRef.current;
    const boxBack = boxBackRef.current;
    const boxFront = boxFrontRef.current;
    const handleEl = handleRef.current;
    const clipPocket = clipPocketRef.current;
    const itemEl = animItemRef.current;

    if (!bagShadow || !boxBack || !boxFront || !handleEl || !clipPocket || !itemEl) {
      return;
    }

    const tier = snapshot.tier || getBagDropTier();
    const bagDims = BAG_DIMS[tier];
    const reduced = snapshot.reducedMotion ?? prefersReducedMotionNow();
    const onCommit = snapshot.onCommit;
    const onComplete = snapshot.onComplete;

    const commitOnce = () => {
      if (hasCommittedRef.current) return;
      hasCommittedRef.current = true;
      onCommit?.();
    };

    const track = (a: Animation) => {
      buyAnimsRef.current.push(a);
      return a;
    };

    const rafId = window.requestAnimationFrame(() => {
      if (reduced) {
        commitOnce();
        const tDone = window.setTimeout(() => {
          cleanupAnims();
          onComplete();
        }, 320);
        buyTimersRef.current = [tDone];
        return;
      }

      const rightPad = tier === 'mobile' ? 18 : 34;
      const bottomPad = tier === 'mobile' ? 20 : 30;
      const bagLeft = Math.max(12, window.innerWidth - bagDims.boxWidth - bagDims.sideWidth - rightPad);
      const bagTop = Math.max(140, window.innerHeight - bagDims.boxHeight - bottomPad);
      const bagCenterX = bagLeft + bagDims.boxWidth / 2;

      const startW = Math.max(48, snapshot.startRect.width);
      const startH = Math.max(48, snapshot.startRect.height);
      const startLeft = Math.max(
        12,
        Math.min(window.innerWidth - Math.min(startW, window.innerWidth - 24) - 12, snapshot.startRect.left)
      );
      const startTop = Math.max(
        16,
        Math.min(window.innerHeight - Math.min(startH, 260) - 40, snapshot.startRect.top)
      );
      const startCenterX = startLeft + startW / 2;
      const startCenterY = startTop + startH / 2;

      boxBack.style.left = `${bagLeft}px`;
      boxBack.style.top = `${bagTop - bagDims.mouthHeight}px`;
      boxFront.style.left = `${bagLeft}px`;
      boxFront.style.top = `${bagTop}px`;

      clipPocket.style.left = '0px';
      clipPocket.style.top = '0px';
      clipPocket.style.width = '100vw';
      clipPocket.style.height = `${Math.round(bagTop + bagDims.boxHeight - 4)}px`;
      clipPocket.style.overflow = 'hidden';

      bagShadow.style.left = `${bagLeft - 6}px`;
      bagShadow.style.top = `${bagTop + bagDims.boxHeight - 10}px`;
      bagShadow.style.width = `${bagDims.boxWidth + bagDims.sideWidth + 46}px`;
      bagShadow.style.height = '20px';

      itemEl.style.left = `${startLeft}px`;
      itemEl.style.top = `${startTop}px`;
      itemEl.style.width = `${startW}px`;
      itemEl.style.height = `${startH}px`;
      itemEl.style.visibility = 'visible';
      itemEl.style.opacity = '1';
      itemEl.style.transform = 'translate3d(0px, 0px, 0) scale(1)';

      // 1) Matte-black bag rises smoothly from bottom-right off-screen into view
      const riseKeyframes: Keyframe[] = [
        { offset: 0, opacity: 0, transform: 'translate3d(0px, 140px, 0) scale(0.94)', easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        { offset: 1, opacity: 1, transform: 'translate3d(0px, 0px, 0) scale(1)' },
      ];
      track(boxBack.animate(riseKeyframes, { duration: 420, fill: 'forwards' }));
      track(boxFront.animate(riseKeyframes, { duration: 420, fill: 'forwards' }));
      track(
        bagShadow.animate(
          [
            { offset: 0, opacity: 0, transform: 'translate3d(0px, 42px, 0) scale(0.75)' },
            { offset: 1, opacity: 1, transform: 'translate3d(0px, 0px, 0) scale(1)' },
          ],
          { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
        )
      );

      // Keep flying item visible immediately so hiding the source slot creates a seamless lift-off
      const tReveal = window.setTimeout(() => {
        itemEl.style.opacity = '1';
      }, 0);

      // 3) Smooth arc lift -> glide right -> shrink & drop inside the open bag mouth
      const targetBagX = bagCenterX - startCenterX;
      const entryCenterY = bagTop - bagDims.mouthHeight - startH * 0.12;
      const entryTranslateY = entryCenterY - startCenterY;
      const dropCenterY = bagTop + bagDims.boxHeight * 0.56;
      const dropTranslateY = dropCenterY - startCenterY;
      const liftY = -62;
      const midX = targetBagX * 0.58;
      const midY = Math.min(-42, entryTranslateY * 0.35 - 26);
      const scaleIntoBag = Math.max(0.28, Math.min(0.56, (bagDims.boxWidth * 0.62) / startW));

      itemEl.style.transformOrigin = '50% 18%';
      itemEl.style.willChange = 'transform, opacity';

      const mainFlightAnim = track(
        itemEl.animate(
          [
            {
              offset: 0,
              opacity: 1,
              transform: 'translate3d(0px, 0px, 0) scale(1) rotate(0deg)',
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            },
            {
              offset: 0.28,
              opacity: 1,
              transform: `translate3d(${Math.round(targetBagX * 0.22)}px, ${liftY}px, 0) scale(0.94) rotate(-5deg)`,
              easing: 'ease-in-out',
            },
            {
              offset: 0.56,
              opacity: 1,
              transform: `translate3d(${Math.round(midX)}px, ${Math.round(midY)}px, 0) scale(${(scaleIntoBag + 0.2).toFixed(2)}) rotate(4deg)`,
              easing: 'cubic-bezier(0.32, 0, 0.67, 0)',
            },
            {
              offset: 0.78,
              opacity: 1,
              transform: `translate3d(${Math.round(targetBagX)}px, ${Math.round(entryTranslateY)}px, 0) scale(${scaleIntoBag.toFixed(2)}) rotate(0deg)`,
              easing: 'cubic-bezier(0.4, 0, 1, 1)',
            },
            {
              offset: 0.94,
              opacity: 0.96,
              transform: `translate3d(${Math.round(targetBagX)}px, ${Math.round(dropTranslateY)}px, 0) scale(${(scaleIntoBag * 0.86).toFixed(2)}) rotate(0deg)`,
              easing: 'ease-in',
            },
            {
              offset: 1,
              opacity: 0,
              transform: `translate3d(${Math.round(targetBagX)}px, ${Math.round(dropTranslateY + 26)}px, 0) scale(${(scaleIntoBag * 0.78).toFixed(2)}) rotate(0deg)`,
            },
          ],
          { delay: 60, duration: 1180, fill: 'forwards' }
        )
      );

      mainFlightAnim.onfinish = () => {
        itemEl.style.opacity = '0';
        itemEl.style.visibility = 'hidden';
        itemEl.style.willChange = '';
      };

      // 4) Weighted catch dip on the bag right as the item drops inside
      const catchKeyframes: Keyframe[] = [
        { offset: 0, transform: 'translate3d(0px, 0px, 0) scale(1, 1)', easing: 'ease-in' },
        { offset: 0.35, transform: 'translate3d(0px, 9px, 0) scale(1.03, 0.96)', easing: 'ease-out' },
        { offset: 0.7, transform: 'translate3d(0px, -3px, 0) scale(0.99, 1.01)', easing: 'ease-in-out' },
        { offset: 1, transform: 'translate3d(0px, 0px, 0) scale(1, 1)' },
      ];
      track(boxBack.animate(catchKeyframes, { delay: 1140, duration: 420, fill: 'forwards' }));
      track(boxFront.animate(catchKeyframes, { delay: 1140, duration: 420, fill: 'forwards' }));
      track(
        handleEl.animate(
          [
            { offset: 0, transform: 'rotate(0deg)', easing: 'ease-out' },
            { offset: 0.32, transform: 'rotate(-6deg)', easing: 'ease-in-out' },
            { offset: 0.68, transform: 'rotate(4deg)', easing: 'ease-in-out' },
            { offset: 1, transform: 'rotate(0deg)' },
          ],
          { delay: 1140, duration: 460, fill: 'forwards' }
        )
      );
      track(
        bagShadow.animate(
          [
            { offset: 0, opacity: 1, transform: 'scale(1)' },
            { offset: 0.35, opacity: 1, transform: 'scale(1.06)' },
            { offset: 1, opacity: 1, transform: 'scale(1)' },
          ],
          { delay: 1140, duration: 420, easing: 'ease-out', fill: 'forwards' }
        )
      );

      // Commit item to cart once dropped inside
      const tCommit = window.setTimeout(() => {
        commitOnce();
      }, 1220);

      // 5) Bag slowly disappears back down after item is inside
      const exitKeyframes: Keyframe[] = [
        { offset: 0, opacity: 1, transform: 'translate3d(0px, 0px, 0) scale(1)', easing: 'ease-in' },
        { offset: 1, opacity: 0, transform: 'translate3d(0px, 72px, 0) scale(0.95)' },
      ];
      const tBagExit = window.setTimeout(() => {
        track(boxBack.animate(exitKeyframes, { duration: 680, fill: 'forwards' }));
        track(boxFront.animate(exitKeyframes, { duration: 680, fill: 'forwards' }));
        track(
          bagShadow.animate(
            [
              { offset: 0, opacity: 1, transform: 'translate3d(0px, 0px, 0) scale(1)' },
              { offset: 1, opacity: 0, transform: 'translate3d(0px, 28px, 0) scale(0.85)' },
            ],
            { duration: 680, easing: 'ease-in', fill: 'forwards' }
          )
        );
      }, 1720);

      // 6) Finish & hand off to checkout
      const tDone = window.setTimeout(() => {
        cleanupAnims();
        onComplete();
      }, 2420);

      buyTimersRef.current = [tReveal, tCommit, tBagExit, tDone];
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      cleanupAnims();
    };
  }, [snapshot, cleanupAnims]);

  if (!snapshot) return null;

  const tier = snapshot.tier || getBagDropTier();
  const bagDims = BAG_DIMS[tier];

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[70]">
      {/* Soft realistic matte-black bag ground shadow extending slightly right */}
      <div
        ref={bagShadowRef}
        style={{
          position: 'absolute',
          zIndex: 0,
          opacity: 0,
          borderRadius: '9999px',
          background:
            'radial-gradient(ellipse 68% 90% at 38% 50%, rgba(0, 0, 0, 0.34) 0%, rgba(0, 0, 0, 0.14) 55%, transparent 82%)',
          filter: 'blur(6px)',
        }}
      />

      {/* Bag Back Panel + Dark Interior Cavity + Rear Rope Handle */}
      <div
        ref={boxBackRef}
        style={{
          position: 'absolute',
          width: `${bagDims.boxWidth}px`,
          height: `${bagDims.boxHeight + bagDims.mouthHeight}px`,
          zIndex: 1,
          opacity: 0,
          transformOrigin: 'bottom center',
        }}
      >
        {/* Dual Matte-Black Twisted Rope Handles */}
        <svg
          ref={handleRef}
          viewBox="0 0 120 62"
          style={{
            position: 'absolute',
            left: '50%',
            top: '-38px',
            width: `${Math.round(bagDims.boxWidth * 0.56)}px`,
            height: '52px',
            transform: 'translateX(-50%)',
            transformOrigin: 'bottom center',
            overflow: 'visible',
          }}
          fill="none"
        >
          <path d="M27 52 C29 6, 97 6, 99 52" stroke="#0F1012" strokeWidth="3.6" strokeLinecap="round" />
          <path d="M21 54 C24 8, 92 8, 95 54" stroke="#1E1F23" strokeWidth="3.8" strokeLinecap="round" />
        </svg>

        {/* Top inner right gusset edge */}
        <div
          style={{
            position: 'absolute',
            top: '2px',
            left: `${bagDims.boxWidth - 1}px`,
            width: `${bagDims.sideWidth}px`,
            height: `${bagDims.mouthHeight + 2}px`,
            background: 'linear-gradient(180deg, #1E1F22 0%, #0D0E10 100%)',
            transformOrigin: 'bottom left',
            transform: 'skewY(-12deg)',
          }}
        />

        {/* Back dark matte interior cavity */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'linear-gradient(180deg, #101114 0%, #070709 100%)',
            border: '1px solid #2A2B30',
            borderRadius: '2px 2px 1px 1px',
          }}
        />
      </div>

      {/* Flying Item Layer — strictly between bag back & front panels */}
      <div ref={clipPocketRef} style={{ position: 'absolute', zIndex: 2 }}>
        <div ref={animItemRef} style={{ position: 'absolute', transformOrigin: '50% 24%', opacity: 0 }}>
          <div
            className={`h-full w-full ${snapshot.cardFrameClass || ''}`}
            style={snapshot.dropShadow ? { filter: snapshot.dropShadow } : undefined}
          >
            <img
              src={snapshot.imageUrl}
              alt=""
              width={Math.round(snapshot.startRect.width)}
              height={Math.round(snapshot.startRect.height)}
              decoding="async"
              draggable={false}
              style={snapshot.clipPath ? { clipPath: snapshot.clipPath } : undefined}
              className={`h-full w-full ${snapshot.imgFitClass || 'object-contain'} ${snapshot.imgExtraClass || ''} select-none`}
            />
          </div>
        </div>
      </div>

      {/* Bag Front Panel + 3D Side Gusset + Rope Grommets + KD Branding */}
      <div
        ref={boxFrontRef}
        style={{
          position: 'absolute',
          width: `${bagDims.boxWidth}px`,
          height: `${bagDims.boxHeight}px`,
          zIndex: 3,
          opacity: 0,
          transformOrigin: 'bottom center',
          background: 'linear-gradient(168deg, #35363B 0%, #232428 54%, #17181B 100%)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderTopColor: 'rgba(255, 255, 255, 0.14)',
          borderRadius: '2px 2px 1px 1px',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08)',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: '-1px',
            bottom: '-1px',
            left: '100%',
            width: `${bagDims.sideWidth}px`,
            background: 'linear-gradient(90deg, #1B1C20 0%, #0E0F11 48%, #25262B 100%)',
            borderTop: '1px solid rgba(255,255,255,0.08)',
            borderRight: '1px solid rgba(0,0,0,0.45)',
            borderBottom: '1px solid #0A0A0C',
            transformOrigin: 'bottom left',
            transform: 'skewY(-12deg)',
            borderRadius: '0 2px 1px 0',
          }}
        >
          <div
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: '48%',
              width: '1px',
              backgroundColor: 'rgba(0, 0, 0, 0.65)',
            }}
          />
        </div>

        <div
          style={{
            position: 'absolute',
            top: '10px',
            left: '26%',
            width: '6px',
            height: '6px',
            borderRadius: '9999px',
            backgroundColor: '#0A0A0C',
            boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.12)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            top: '10px',
            right: '26%',
            width: '6px',
            height: '6px',
            borderRadius: '9999px',
            backgroundColor: '#0A0A0C',
            boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.12)',
          }}
        />

        <div className="h-full w-full flex flex-col items-center justify-center px-3 text-center select-none pt-1">
          <span
            style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}
            className="text-[22px] sm:text-[26px] font-normal tracking-[0.12em] text-white/95 leading-none"
          >
            KD
          </span>
          <span className="mt-1.5 text-[7px] sm:text-[8px] font-medium uppercase tracking-[0.24em] text-white/65">
            Outfits By KD
          </span>
        </div>
      </div>
    </div>
  );
}
