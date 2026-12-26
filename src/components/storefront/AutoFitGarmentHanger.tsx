import React, { useEffect, useMemo, useState } from 'react';
import { Hanger } from './Hanger';
import { buildImageSrcSet } from '../../utils/imageOptimize';
import {
  computeHangerFit,
  measureGarmentAlpha,
  type HangerFitResult,
} from './hangerAutoFit';

interface AutoFitGarmentFaceProps {
  productId: string;
  name: string;
  view: 'side' | 'front';
  src: string;
  frontSrc: string;
  cardWidth: number;
  cardHeight: number;
  hookOffsetY: number;
  eager: boolean;
  fetchPriority?: 'high' | 'low' | 'auto';
  dropShadow: string;
  shouldLoad?: boolean;
  onImageLoad?: () => void;
}

/**
 * Renders one garment face (side or front) with its auto-fitted wooden hanger
 * placed entirely BEHIND the garment image. The arms layer is masked to the
 * garment silhouette + unmasked neck zone so wood never sticks out.
 */
export const AutoFitGarmentFace = React.memo(function AutoFitGarmentFace({
  productId,
  name,
  view,
  src,
  frontSrc,
  cardWidth,
  cardHeight,
  hookOffsetY,
  eager,
  fetchPriority = 'auto',
  dropShadow,
  shouldLoad = true,
  onImageLoad,
}: AutoFitGarmentFaceProps) {
  const [fit, setFit] = useState<HangerFitResult | null>(null);

  const debugMode = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('debug') === '1';
  }, []);

  useEffect(() => {
    if (!shouldLoad) return;
    let cancelled = false;
    if (view === 'side') {
      // Only scan the side image on rest state so we never trigger early front-image downloads
      measureGarmentAlpha(src, productId).then((activeM) => {
        if (cancelled) return;
        setFit(computeHangerFit(activeM, activeM, 'side'));
      });
    } else {
      Promise.all([
        measureGarmentAlpha(frontSrc, productId),
        measureGarmentAlpha(src, productId),
      ]).then(([frontM, activeM]) => {
        if (cancelled) return;
        setFit(computeHangerFit(activeM, frontM, view));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [src, frontSrc, productId, view, shouldLoad]);

  const hangerW = fit
    ? Math.max(24, Math.round(fit.hangerWRatio * cardWidth))
    : view === 'front'
    ? Math.round(cardWidth * 0.42)
    : Math.round(cardWidth * 0.16);
  const hangerH = Math.round((hangerW / 128) * 54);
  // Keep hook anchored to the wire while ensuring wooden arms enter at topY + ARM_INSET
  const minHangerTop = Math.max(0, hookOffsetY - 4);
  const measuredArmAnchor = fit
    ? Math.round((fit.topY + Math.max(0, fit.armInsetRatio)) * cardHeight - hangerH * 0.48)
    : minHangerTop;
  const hangerTop = Math.max(minHangerTop, Math.min(measuredArmAnchor, Math.round(cardHeight * 0.25)));
  const armScaleX = fit ? fit.armScaleX : view === 'front' ? 1 : 0.25;
  const slopeRad = fit ? fit.slopeRad : 0.34;
  const showArms = fit ? fit.showArms : true;

  // Align garment so measured neckX sits directly on the fixed hook center (50%)
  const shiftX = fit ? Math.round((0.5 - fit.neckX) * cardWidth) : 0;

  const neckLeftPct = fit ? Math.max(0, (fit.neckX - fit.neckZoneHalfW) * 100) : 42;
  const neckWidthPct = fit ? Math.min(100, fit.neckZoneHalfW * 200) : 16;

  // Mask applied to the ARMS layer only: garment silhouette + unmasked neck zone
  const armsMaskStyle: React.CSSProperties = src
    ? {
        maskImage: `url("${src}"), linear-gradient(#000, #000)`,
        WebkitMaskImage: `url("${src}"), linear-gradient(#000, #000)`,
        maskSize: `100% 100%, ${neckWidthPct}% 18%`,
        WebkitMaskSize: `100% 100%, ${neckWidthPct}% 18%`,
        maskPosition: `center top, ${neckLeftPct}% 0%`,
        WebkitMaskPosition: `center top, ${neckLeftPct}% 0%`,
        maskRepeat: 'no-repeat, no-repeat',
        WebkitMaskRepeat: 'no-repeat, no-repeat',
        maskComposite: 'add',
        WebkitMaskComposite: 'source-over',
      }
    : {};

  return (
    <div className="relative h-full w-full pointer-events-none">
      {/* WHOLE hanger behind the garment image */}
      <div
        className="pointer-events-none absolute left-1/2 -translate-x-1/2 z-0"
        style={{ top: `${hangerTop}px` }}
      >
        <Hanger
          renderLayer="hookNeck"
          armScaleX={armScaleX}
          slopeRad={slopeRad}
          showArms={showArms}
          width={hangerW}
          height={hangerH}
        />
      </div>

      {/* ARMS layer only: masked to garment alpha + unmasked neck zone */}
      <div
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          transform: `translate3d(${shiftX}px, 0, 0)`,
          ...armsMaskStyle,
        }}
      >
        <div
          className="absolute left-1/2 -translate-x-1/2"
          style={{ top: `${hangerTop}px` }}
        >
          <Hanger
            renderLayer="arms"
            armScaleX={armScaleX}
            slopeRad={slopeRad}
            showArms={showArms}
            width={hangerW}
            height={hangerH}
          />
        </div>
      </div>

      {/* Garment image (covers lower neck and arms naturally) */}
      {shouldLoad && (
        <img
          src={src}
          srcSet={buildImageSrcSet(src)}
          sizes={`${cardWidth}px`}
          alt={`${name} ${view} view`}
          width={cardWidth}
          height={cardHeight}
          crossOrigin="anonymous"
          loading={eager ? 'eager' : 'lazy'}
          decoding={eager ? 'sync' : 'async'}
          fetchPriority={fetchPriority}
          draggable={false}
          onLoad={() => {
            onImageLoad?.();
          }}
          style={{
            filter: dropShadow,
            transform: `translate3d(${shiftX}px, 0, 0)`,
          }}
          className="relative z-[1] h-full w-full object-contain select-none pointer-events-none"
        />
      )}

      {/* ?debug=1 only overlays */}
      {debugMode && fit && (
        <div className="pointer-events-none absolute inset-0 z-30">
          {(fit.metrics.contourLeft.length > 0 || fit.metrics.contourRight.length > 0) && (
            <svg
              className="absolute inset-0 h-full w-full overflow-visible"
              style={{ transform: `translate3d(${shiftX}px, 0, 0)` }}
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
            >
              <polyline
                fill="none"
                stroke="#38BDF8"
                strokeWidth="0.6"
                points={fit.metrics.contourLeft.map(([px, py]) => `${px * 100},${py * 100}`).join(' ')}
              />
              <polyline
                fill="none"
                stroke="#38BDF8"
                strokeWidth="0.6"
                points={fit.metrics.contourRight.map(([px, py]) => `${px * 100},${py * 100}`).join(' ')}
              />
            </svg>
          )}
          <div className="absolute top-0 bottom-0 left-1/2 border-l border-dashed border-cyan-400" />
          <div
            className="absolute inset-x-0 border-t border-dashed border-emerald-400"
            style={{ top: `${Math.round(fit.shoulderRow * cardHeight)}px` }}
          />
          <div
            className="absolute border border-red-400/90"
            style={{
              left: `${Math.round(cardWidth / 2 - hangerW / 2)}px`,
              top: `${hangerTop}px`,
              width: `${hangerW}px`,
              height: `${hangerH}px`,
            }}
          />
          {showArms && (
            <>
              <div
                className={`absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white ${
                  fit.armTips.leftOk ? 'bg-emerald-400' : 'bg-red-500'
                }`}
                style={{
                  left: `${shiftX + fit.armTips.leftX * cardWidth}px`,
                  top: `${fit.armTips.tipY * cardHeight}px`,
                }}
              />
              <div
                className={`absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white ${
                  fit.armTips.rightOk ? 'bg-emerald-400' : 'bg-red-500'
                }`}
                style={{
                  left: `${shiftX + fit.armTips.rightX * cardWidth}px`,
                  top: `${fit.armTips.tipY * cardHeight}px`,
                }}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
});
