import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

export interface DetailDrawerShellProps {
  open: boolean;
  onClose: () => void;
  eyebrow: string;
  title: string;
  ariaLabel?: string;
  disableClose?: boolean;
  mobileMaxHeightClass?: string;
  children: React.ReactNode;
}

/**
 * Shared right-side slide-in drawer (full-height on desktop, bottom sheet on mobile)
 * used by both the clothing and shoes showcases so their detail panels look and
 * behave identically.
 */
export function DetailDrawerShell({
  open,
  onClose,
  eyebrow,
  title,
  ariaLabel,
  disableClose = false,
  mobileMaxHeightClass = 'max-h-[86dvh] md:max-h-full',
  children,
}: DetailDrawerShellProps) {
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !disableClose) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, disableClose, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-stretch md:justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel || `${title} details`}
    >
      {/* Dimmed backdrop blocking wheel/touch scroll to the page behind */}
      <div
        className="showcase-drawer-backdrop fixed inset-0 bg-black/25 touch-none overscroll-contain"
        onWheel={(e) => e.preventDefault()}
        onTouchMove={(e) => e.preventDefault()}
        onClick={() => {
          if (!disableClose) onClose();
        }}
      />

      {/* White slide-in drawer panel */}
      <div
        className={`showcase-drawer-panel relative z-10 w-full md:max-w-[500px] lg:max-w-[540px] bg-[var(--white)] text-[var(--text)] border-t md:border-t-0 md:border-l border-[var(--border)] shadow-[var(--shadow-hover)] flex flex-col overflow-hidden ${mobileMaxHeightClass}`}
      >
        {/* Fixed Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[var(--border)] bg-[var(--white)] px-5 sm:px-7 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-[var(--text-muted)]">
              {eyebrow}
            </p>
            <h3 className="text-xl sm:text-2xl font-semibold text-[var(--text)] mt-1 leading-snug">
              {title}
            </h3>
          </div>
          <button
            type="button"
            disabled={disableClose}
            onClick={onClose}
            aria-label="Close details panel"
            className="keep-round flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] text-[var(--text)] hover:border-[var(--dark)] hover:bg-[var(--off-white)] disabled:opacity-40 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-7 sm:py-6 space-y-5 [webkit-overflow-scrolling:touch]">
          {children}
        </div>
      </div>
    </div>
  );
}
