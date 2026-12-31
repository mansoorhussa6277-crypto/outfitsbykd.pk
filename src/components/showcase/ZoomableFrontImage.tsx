import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Package, ZoomIn } from 'lucide-react';
import { buildImageSrcSet } from '../../utils/imageOptimize';

export interface ZoomableFrontImageProps {
  src: string;
  alt: string;
  shadowFilter?: string;
  containerClassName?: string;
  surfaceClassName?: string;
  paddingClassName?: string;
  imgClassName?: string;
  zoomScale?: number;
}

const DEFAULT_SHADOW =
  'drop-shadow(8px 14px 18px rgba(0, 0, 0, 0.14)) drop-shadow(3px 6px 8px rgba(0, 0, 0, 0.08))';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Front-only studio product viewer with precision zoom:
 * - Desktop (mouse): hover magnifies the exact cursor area and follows the cursor;
 *   leaving the image resets smoothly back to original 1x size.
 * - Mobile (touch): tap to zoom in, drag to pan anywhere inside the image,
 *   and double-tap (or double-click) to reset back to original 1x size.
 */
export function ZoomableFrontImage({
  src,
  alt,
  shadowFilter = 'none',
  containerClassName = 'h-[260px] sm:h-[300px] max-w-[400px]',
  surfaceClassName = 'border-0 bg-transparent',
  paddingClassName = 'px-4 py-4',
  imgClassName = '',
  zoomScale = 2.4,
}: ZoomableFrontImageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);

  // Desktop hover-zoom state
  const [hoverZoom, setHoverZoom] = useState(false);
  const [hoverOrigin, setHoverOrigin] = useState({ x: 50, y: 50 });

  // Touch tap-to-zoom + drag-to-pan state
  const [touchZoomed, setTouchZoomed] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const lastTapRef = useRef(0);
  const dragRef = useRef({
    active: false,
    moved: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
  });

  useEffect(() => {
    setFailed(false);
    setHoverZoom(false);
    setHoverOrigin({ x: 50, y: 50 });
    setTouchZoomed(false);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);
  }, [src]);

  const clampPan = useCallback(
    (nx: number, ny: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      const maxX = ((zoomScale - 1) * rect.width) / 2;
      const maxY = ((zoomScale - 1) * rect.height) / 2;
      return {
        x: clamp(nx, -maxX, maxX),
        y: clamp(ny, -maxY, maxY),
      };
    },
    [zoomScale]
  );

  const resetAllZoom = useCallback(() => {
    setHoverZoom(false);
    setHoverOrigin({ x: 50, y: 50 });
    setTouchZoomed(false);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);
  }, []);

  // Mouse hover handlers (PC)
  const handlePointerEnter = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || failed) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = clamp(((e.clientX - rect.left) / Math.max(1, rect.width)) * 100, 0, 100);
    const yPct = clamp(((e.clientY - rect.top) / Math.max(1, rect.height)) * 100, 0, 100);
    setHoverOrigin({ x: xPct, y: yPct });
    setHoverZoom(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (failed) return;
    if (e.pointerType === 'mouse') {
      const rect = e.currentTarget.getBoundingClientRect();
      const xPct = clamp(((e.clientX - rect.left) / Math.max(1, rect.width)) * 100, 0, 100);
      const yPct = clamp(((e.clientY - rect.top) / Math.max(1, rect.height)) * 100, 0, 100);
      setHoverOrigin({ x: xPct, y: yPct });
      if (!hoverZoom) setHoverZoom(true);
      return;
    }

    // Touch pan when zoomed
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId || !touchZoomed) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) > 4) {
      d.moved = true;
      setIsDragging(true);
    }
    if (d.moved) {
      e.preventDefault();
      setPan(clampPan(d.startPanX + dx, d.startPanY + dy));
    }
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse') {
      setHoverZoom(false);
      setHoverOrigin({ x: 50, y: 50 });
    }
  };

  // Touch tap-to-zoom, drag-to-pan, double-tap-to-reset handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' || failed) return;
    dragRef.current = {
      active: true,
      moved: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
    };
    if (touchZoomed) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' || failed) return;
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    d.active = false;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (d.moved) {
      d.moved = false;
      return;
    }

    const now = Date.now();
    const isDoubleTap = now - lastTapRef.current < 300;
    lastTapRef.current = now;

    if (isDoubleTap) {
      resetAllZoom();
      return;
    }

    if (!touchZoomed) {
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = e.clientX - (rect.left + rect.width / 2);
      const relY = e.clientY - (rect.top + rect.height / 2);
      setTouchZoomed(true);
      setPan(clampPan(-relX * (zoomScale - 1), -relY * (zoomScale - 1)));
    }
  };

  const handlePointerCancel = () => {
    dragRef.current.active = false;
    dragRef.current.moved = false;
    setIsDragging(false);
  };

  const handleDoubleClick = () => {
    if (failed) return;
    if (touchZoomed || hoverZoom) {
      resetAllZoom();
    }
  };

  const isActiveZoom = touchZoomed || hoverZoom;

  const activeFilter = shadowFilter && shadowFilter !== 'none' ? shadowFilter : undefined;

  const imgStyle: React.CSSProperties = touchZoomed
    ? {
        ...(activeFilter ? { filter: activeFilter } : {}),
        transformOrigin: '50% 50%',
        transform: `translate3d(${pan.x.toFixed(1)}px, ${pan.y.toFixed(1)}px, 0) scale(${zoomScale})`,
        transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
      }
    : hoverZoom
    ? {
        ...(activeFilter ? { filter: activeFilter } : {}),
        transformOrigin: `${hoverOrigin.x.toFixed(2)}% ${hoverOrigin.y.toFixed(2)}%`,
        transform: `scale(${zoomScale})`,
        transition: 'transform 180ms ease-out',
      }
    : {
        ...(activeFilter ? { filter: activeFilter } : {}),
        transformOrigin: '50% 50%',
        transform: 'translate3d(0px, 0px, 0) scale(1)',
        transition: 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
      };

  return (
    <div
      ref={containerRef}
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onDoubleClick={handleDoubleClick}
      style={{ touchAction: touchZoomed ? 'none' : 'pan-y' }}
      className={`product-stage relative isolate mx-auto w-full select-none overflow-hidden rounded-xl ${paddingClassName} ${surfaceClassName} ${containerClassName} ${
        touchZoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
      }`}
    >
      {failed || !src ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-center">
          <Package className="h-7 w-7 text-[#9CA3AF]" strokeWidth={1.5} />
          <span className="text-xs text-[#6B7280]">{alt}</span>
        </div>
      ) : (
        <img
          src={src}
          srcSet={buildImageSrcSet(src)}
          sizes="(max-width: 640px) 92vw, 420px"
          alt={alt}
          width={640}
          height={800}
          loading="lazy"
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          style={imgStyle}
          className={`h-full w-full object-contain select-none pointer-events-none will-change-transform ${imgClassName}`}
        />
      )}

      {/* Subtle zoom hint */}
      {!failed && src && (
        <div
          aria-hidden="true"
          className={`navy-zoom-hint pointer-events-none absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-medium text-[#4B5563] shadow-sm ring-1 ring-black/5 transition-opacity duration-200 ${
            hoverZoom ? 'opacity-0' : 'opacity-100'
          }`}
        >
          <ZoomIn className="h-3 w-3 text-[#6B7280]" strokeWidth={1.8} />
          <span className="hidden sm:inline">Hover to zoom</span>
          <span className="sm:hidden">
            {touchZoomed ? 'Drag · Double-tap reset' : 'Tap to zoom'}
          </span>
        </div>
      )}
    </div>
  );
}
