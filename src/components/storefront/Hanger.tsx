import React, { useId } from 'react';

export interface HangerProps {
  armScaleX?: number;
  slopeRad?: number;
  renderLayer?: 'all' | 'arms' | 'hookNeck';
  showArms?: boolean;
  width?: number;
  height?: number;
  className?: string;
}

/**
 * Single unified wooden hanger SVG matching REF-FRONT & REF-SIDE.
 * Only `armScaleX` changes between front (1) and side (0.12..1).
 * Hook, neck block, and arms form ONE continuous object with zero gaps.
 */
export function Hanger({
  armScaleX = 1,
  slopeRad = 0.34,
  renderLayer = 'all',
  showArms = true,
  width = 128,
  height = 54,
  className = '',
}: HangerProps) {
  const uid = useId().replace(/:/g, '');
  const woodGradId = `kd-hw-${uid}`;
  const edgeGradId = `kd-he-${uid}`;
  const metalGradId = `kd-hm-${uid}`;
  const shadowGradId = `kd-hs-${uid}`;

  const cx = 64;
  const halfArm = Math.max(6, 54 * Math.max(0.12, Math.min(1, armScaleX)));
  const clampedSlope = Math.max(0.14, Math.min(0.56, slopeRad));

  const armThickness = Math.max(5.5, 128 * 0.07); // 7% of hanger width
  const neckTopY = 20.5;
  const neckBottomY = 29.5;
  const armStartY = 26.5;
  const armDrop = Math.min(20, halfArm * Math.tan(clampedSlope));
  const tipY = armStartY + armDrop;
  const tipBotY = tipY + armThickness;

  const leftTipX = cx - halfArm;
  const rightTipX = cx + halfArm;

  const drawArms = showArms && (renderLayer === 'all' || renderLayer === 'arms');
  const drawHookNeck = renderLayer === 'all' || renderLayer === 'hookNeck';

  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 128 54"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      preserveAspectRatio="xMidYMin meet"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={woodGradId} x1="10" y1="20" x2="118" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D2A673" />
          <stop offset="50%" stopColor="#C1915E" />
          <stop offset="100%" stopColor="#A87848" />
        </linearGradient>
        <linearGradient id={edgeGradId} x1="64" y1="21" x2="64" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ECD0AC" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#D2A673" stopOpacity="0.35" />
        </linearGradient>
        <linearGradient id={metalGradId} x1="58" y1="2" x2="70" y2="23" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E5E7EB" />
          <stop offset="45%" stopColor="#A1A6AE" />
          <stop offset="80%" stopColor="#6B7280" />
          <stop offset="100%" stopColor="#CBD5E1" />
        </linearGradient>
        <radialGradient id={shadowGradId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#000000" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
      </defs>

      {drawArms && (
        <g>
          <path
            d={`M${cx - 6} ${armStartY - 1.5}
                L${leftTipX + 2} ${tipY}
                C${leftTipX - 2} ${tipY + 1} ${leftTipX - 2.5} ${tipBotY - 1.5} ${leftTipX + 1.5} ${tipBotY}
                L${cx - 6} ${armStartY + armThickness - 0.5}
                L${cx + 6} ${armStartY + armThickness - 0.5}
                L${rightTipX - 1.5} ${tipBotY}
                C${rightTipX + 2.5} ${tipBotY - 1.5} ${rightTipX + 2} ${tipY + 1} ${rightTipX - 2} ${tipY}
                L${cx + 6} ${armStartY - 1.5}
                Z`}
            fill={`url(#${woodGradId})`}
            stroke="#8B6137"
            strokeOpacity="0.4"
            strokeWidth="0.7"
            strokeLinejoin="round"
          />
          <path
            d={`M${leftTipX + 2} ${tipY + 0.7} L${cx - 5.5} ${armStartY - 0.8} L${cx + 5.5} ${armStartY - 0.8} L${rightTipX - 2} ${tipY + 0.7}`}
            stroke={`url(#${edgeGradId})`}
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      )}

      {drawHookNeck && (
        <g>
          {/* Soft contact shadow (~35%) where wooden neck enters the collar */}
          <ellipse cx={cx} cy={neckBottomY + 2} rx="11" ry="4.5" fill={`url(#${shadowGradId})`} />
          <path
            d={`M${cx - 5.5} ${neckTopY + 1.5}
                C${cx - 5.5} ${neckTopY} ${cx - 3.5} ${neckTopY - 0.5} ${cx} ${neckTopY - 0.5}
                C${cx + 3.5} ${neckTopY - 0.5} ${cx + 5.5} ${neckTopY} ${cx + 5.5} ${neckTopY + 1.5}
                L${cx + 7.2} ${neckBottomY + 1}
                L${cx - 7.2} ${neckBottomY + 1}
                Z`}
            fill={`url(#${woodGradId})`}
            stroke="#8B6137"
            strokeOpacity="0.4"
            strokeWidth="0.6"
          />
          <path
            d={`M${cx - 4.2} ${neckTopY + 1.2} Q${cx} ${neckTopY - 0.2} ${cx + 4.2} ${neckTopY + 1.2}`}
            stroke="#ECD0AC"
            strokeOpacity="0.8"
            strokeWidth="0.9"
            strokeLinecap="round"
          />
          {/* Thin silver-grey 2px hook wire curving continuously into the wood neck */}
          <path
            d={`M${cx} ${neckTopY + 2.2}
                V14.8
                C${cx} 12.6 ${cx + 2.4} 11.4 ${cx + 4.1} 9.6
                C${cx + 5.8} 7.9 ${cx + 5.8} 5.1 ${cx + 4.0} 3.4
                C${cx + 2.4} 1.9 ${cx - 0.6} 1.8 ${cx - 2.6} 3.1
                C${cx - 4.2} 4.1 ${cx - 4.8} 5.8 ${cx - 4.5} 7.5`}
            stroke={`url(#${metalGradId})`}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            x={cx - 2.2}
            y={neckTopY - 1.2}
            width="4.4"
            height="2.4"
            rx="1.1"
            fill={`url(#${metalGradId})`}
          />
        </g>
      )}
    </svg>
  );
}

export default Hanger;
