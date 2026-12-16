export interface GarmentAlphaMetrics {
  src: string;
  w: number;
  h: number;
  topY: number;
  neckX: number;
  shoulderRow: number;
  shoulderW: number;
  slopeRad: number;
  tainted: boolean;
  contourLeft: Array<[number, number]>;
  contourRight: Array<[number, number]>;
  alphaMask: Uint8Array | null;
}

export interface HangerFitResult {
  neckX: number;
  topY: number;
  shoulderRow: number;
  shoulderW: number;
  slopeRad: number;
  hangerWRatio: number;
  armScaleX: number;
  armInsetRatio: number;
  neckZoneHalfW: number;
  showArms: boolean;
  armTips: {
    leftX: number;
    rightX: number;
    tipY: number;
    leftOk: boolean;
    rightOk: boolean;
  };
  shrinkSteps: number;
  metrics: GarmentAlphaMetrics;
}

export const ARM_INSET_RATIO = 0.015; // 1.5% of H below garment top edge, never negative
const MAX_CANVAS_W = 400;
const ALPHA_THRESHOLD = 40;
const MAX_SHRINK_STEPS = 12;
const SHRINK_FACTOR = 0.94; // shrink by 6% per step
const NECK_ZONE_FACTOR = 0.14; // 14% of shoulderW on each side of neckX
const TIP_MARGIN_FACTOR = 0.08; // arm tips must be >= 8% of shoulderW inside silhouette

const FALLBACK_CONFIG: Record<string, { hookX: number; shoulderWidth: number; shoulderY: number }> = {};

const metricsCache = new Map<string, GarmentAlphaMetrics>();
const inflightCache = new Map<string, Promise<GarmentAlphaMetrics>>();

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function makeFallbackMetrics(src: string, productId: string): GarmentAlphaMetrics {
  const cfg = FALLBACK_CONFIG[productId] || { hookX: 0.5, shoulderWidth: 0.58, shoulderY: 0.08 };
  const topY = clamp(cfg.shoulderY, 0.02, 0.25);
  const shoulderRow = clamp(topY + 0.08, topY + 0.04, 0.45);
  return {
    src,
    w: 300,
    h: 400,
    topY,
    neckX: cfg.hookX,
    shoulderRow,
    shoulderW: cfg.shoulderWidth,
    slopeRad: Math.atan2(shoulderRow - topY, cfg.shoulderWidth / 2),
    tainted: true,
    contourLeft: [],
    contourRight: [],
    alphaMask: null,
  };
}

function isOpaque(metrics: GarmentAlphaMetrics, nx: number, ny: number): boolean {
  if (!metrics.alphaMask) return true;
  const x = Math.round(clamp(nx, 0, 1) * (metrics.w - 1));
  const y = Math.round(clamp(ny, 0, 1) * (metrics.h - 1));
  return metrics.alphaMask[y * metrics.w + x] === 1;
}

export function measureGarmentAlpha(src: string, productId: string): Promise<GarmentAlphaMetrics> {
  const cached = metricsCache.get(src);
  if (cached) return Promise.resolve(cached);

  const pending = inflightCache.get(src);
  if (pending) return pending;

  const promise = new Promise<GarmentAlphaMetrics>((resolve) => {
    if (typeof window === 'undefined' || !src) {
      resolve(makeFallbackMetrics(src, productId));
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';

    img.onload = () => {
      try {
        const natW = img.naturalWidth || 300;
        const natH = img.naturalHeight || 400;
        const scale = Math.min(1, MAX_CANVAS_W / natW);
        const w = Math.max(1, Math.round(natW * scale));
        const h = Math.max(1, Math.round(natH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('2D context unavailable');

        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        const alphaMask = new Uint8Array(w * h);
        for (let i = 0; i < w * h; i++) {
          alphaMask[i] = data[i * 4 + 3] > ALPHA_THRESHOLD ? 1 : 0;
        }

        let topY = 0;
        let foundTop = false;
        for (let r = 0; r < h; r++) {
          let count = 0;
          const off = r * w;
          for (let x = 0; x < w; x++) {
            if (alphaMask[off + x]) {
              count++;
              if (count >= 3) {
                topY = r;
                foundTop = true;
                break;
              }
            }
          }
          if (foundTop) break;
        }

        if (!foundTop) {
          const fb = makeFallbackMetrics(src, productId);
          metricsCache.set(src, fb);
          resolve(fb);
          return;
        }

        const scanEnd = Math.min(h - 1, Math.round(topY + 0.45 * h));
        const neckEnd = Math.min(h - 1, Math.round(topY + 0.06 * h));
        const shoulderScanEnd = Math.min(h - 1, Math.round(topY + 0.30 * h));

        const leftArr = new Int32Array(h).fill(-1);
        const rightArr = new Int32Array(h).fill(-1);
        let minNeckLeft = w;
        let maxNeckRight = 0;
        let maxShoulderSpan = 0;

        for (let r = topY; r <= scanEnd; r++) {
          const off = r * w;
          let l = -1;
          let ri = -1;
          for (let x = 0; x < w; x++) {
            if (alphaMask[off + x]) {
              l = x;
              break;
            }
          }
          if (l >= 0) {
            for (let x = w - 1; x >= l; x--) {
              if (alphaMask[off + x]) {
                ri = x;
                break;
              }
            }
            leftArr[r] = l;
            rightArr[r] = ri;
            if (r <= neckEnd) {
              if (l < minNeckLeft) minNeckLeft = l;
              if (ri > maxNeckRight) maxNeckRight = ri;
            }
            if (r <= shoulderScanEnd) {
              const span = ri - l;
              if (span > maxShoulderSpan) maxShoulderSpan = span;
            }
          }
        }

        const neckXpx = maxNeckRight >= minNeckLeft ? (minNeckLeft + maxNeckRight) / 2 : w / 2;
        const threshold = maxShoulderSpan * 0.9;
        let shoulderRow = Math.min(h - 1, Math.round(topY + 0.08 * h));
        let shoulderWpx = Math.max(10, threshold);
        for (let r = topY; r <= shoulderScanEnd; r++) {
          if (leftArr[r] >= 0) {
            const span = rightArr[r] - leftArr[r];
            if (span >= threshold) {
              shoulderRow = r;
              shoulderWpx = span;
              break;
            }
          }
        }

        const dy = Math.max(2, shoulderRow - topY);
        const slopeRad = clamp(Math.atan2(dy, shoulderWpx / 2), 0.14, 0.56);

        const contourLeft: Array<[number, number]> = [];
        const contourRight: Array<[number, number]> = [];
        const step = Math.max(2, Math.floor((scanEnd - topY) / 36));
        for (let r = topY; r <= scanEnd; r += step) {
          if (leftArr[r] >= 0) {
            contourLeft.push([leftArr[r] / w, r / h]);
            contourRight.push([rightArr[r] / w, r / h]);
          }
        }

        const result: GarmentAlphaMetrics = {
          src,
          w,
          h,
          topY: topY / h,
          neckX: clamp(neckXpx / w, 0.25, 0.75),
          shoulderRow: shoulderRow / h,
          shoulderW: clamp(shoulderWpx / w, 0.14, 0.96),
          slopeRad,
          tainted: false,
          contourLeft,
          contourRight,
          alphaMask,
        };
        metricsCache.set(src, result);
        resolve(result);
      } catch (err) {
        console.warn(`[HangerAutoFit] Canvas tainted for ${src}, using fallback config.`, err);
        const fb = makeFallbackMetrics(src, productId);
        metricsCache.set(src, fb);
        resolve(fb);
      } finally {
        inflightCache.delete(src);
      }
    };

    img.onerror = () => {
      console.warn(`[HangerAutoFit] CORS image load failed for ${src}, using fallback config.`);
      const fb = makeFallbackMetrics(src, productId);
      metricsCache.set(src, fb);
      inflightCache.delete(src);
      resolve(fb);
    };

    img.src = src;
  });

  inflightCache.set(src, promise);
  return promise;
}

export function computeHangerFit(
  metrics: GarmentAlphaMetrics,
  frontMetrics: GarmentAlphaMetrics,
  view: 'front' | 'side'
): HangerFitResult {
  const neckZoneHalfW = NECK_ZONE_FACTOR * metrics.shoulderW;
  const tipMargin = TIP_MARGIN_FACTOR * metrics.shoulderW;

  const armScaleX =
    view === 'front'
      ? 1
      : clamp(metrics.shoulderW / Math.max(0.08, frontMetrics.shoulderW), 0.12, 1);

  let hangerWRatio =
    view === 'front'
      ? 0.60 * metrics.shoulderW
      : Math.min(0.60 * metrics.shoulderW, 0.60 * frontMetrics.shoulderW * armScaleX);

  const armCenterY = metrics.topY + ARM_INSET_RATIO;
  const tanSlope = Math.tan(clamp(metrics.slopeRad, 0.16, 0.55));

  const testWidth = (wRatio: number) => {
    const half = wRatio / 2;
    const leftTipX = metrics.neckX - half;
    const rightTipX = metrics.neckX + half;
    const tipY = armCenterY + half * tanSlope;

    let leftOk = true;
    let rightOk = true;
    const samples = 10;
    for (let i = 1; i <= samples; i++) {
      const t = i / samples;
      const lx = metrics.neckX - t * half;
      const rx = metrics.neckX + t * half;
      const py = armCenterY + t * half * tanSlope;
      if (Math.abs(lx - metrics.neckX) > neckZoneHalfW && !isOpaque(metrics, lx, py)) leftOk = false;
      if (Math.abs(rx - metrics.neckX) > neckZoneHalfW && !isOpaque(metrics, rx, py)) rightOk = false;
    }

    if (metrics.alphaMask) {
      if (!isOpaque(metrics, leftTipX - tipMargin * 0.5, tipY)) leftOk = false;
      if (!isOpaque(metrics, rightTipX + tipMargin * 0.5, tipY)) rightOk = false;
    }

    return { leftTipX, rightTipX, tipY, leftOk, rightOk };
  };

  let shrinkSteps = 0;
  let check = testWidth(hangerWRatio);
  while ((!check.leftOk || !check.rightOk) && shrinkSteps < MAX_SHRINK_STEPS) {
    shrinkSteps++;
    hangerWRatio *= SHRINK_FACTOR;
    check = testWidth(hangerWRatio);
  }

  return {
    neckX: metrics.neckX,
    topY: metrics.topY,
    shoulderRow: metrics.shoulderRow,
    shoulderW: metrics.shoulderW,
    slopeRad: metrics.slopeRad,
    hangerWRatio,
    armScaleX,
    armInsetRatio: ARM_INSET_RATIO,
    neckZoneHalfW,
    showArms: check.leftOk && check.rightOk,
    armTips: {
      leftX: check.leftTipX,
      rightX: check.rightTipX,
      tipY: check.tipY,
      leftOk: check.leftOk,
      rightOk: check.rightOk,
    },
    shrinkSteps,
    metrics,
  };
}
