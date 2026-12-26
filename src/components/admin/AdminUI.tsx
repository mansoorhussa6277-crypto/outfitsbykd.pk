import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';

export function AdminCard({
  children,
  className = '',
  hoverable = false,
}: {
  children: React.ReactNode;
  className?: string;
  hoverable?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border border-[#E8E8E8] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all duration-200 ${
        hoverable ? 'hover:border-[#D1D5DB] hover:shadow-[0_4px_14px_rgba(0,0,0,0.04)]' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}

interface AdminButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}

export function AdminButton({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...props
}: AdminButtonProps) {
  const variants: Record<NonNullable<AdminButtonProps['variant']>, string> = {
    primary: 'bg-[#1F2937] text-white border border-[#1F2937] hover:bg-[#374151] hover:border-[#374151]',
    secondary: 'bg-[#F3F4F6] text-[#1F2937] border border-[#E8E8E8] hover:bg-[#E5E7EB]',
    outline: 'bg-white text-[#1F2937] border border-[#E8E8E8] hover:bg-[#F7F7F8] hover:border-[#D1D5DB]',
    ghost: 'bg-transparent text-[#4B5563] border border-transparent hover:bg-[#F3F4F6] hover:text-[#1F2937]',
    danger: 'bg-white text-[#DC2626] border border-[#FECACA] hover:bg-[#FEF2F2]',
  };

  const sizes: Record<NonNullable<AdminButtonProps['size']>, string> = {
    sm: 'min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg',
    md: 'min-h-[42px] px-4 py-2 text-xs sm:text-sm font-medium rounded-lg',
    lg: 'min-h-[46px] px-5 py-2.5 text-sm font-medium rounded-lg',
  };

  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 whitespace-nowrap transition-all duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${variants[variant]} ${sizes[size]} ${className}`}
    >
      {children}
    </button>
  );
}

export function AdminBadge({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: 'neutral' | 'success' | 'danger' | 'info' | 'warning' | 'dark';
  children: React.ReactNode;
  className?: string;
}) {
  const tones: Record<string, string> = {
    neutral: 'bg-[#F3F4F6] text-[#4B5563] border-[#E5E7EB]',
    success: 'bg-[#ECFDF5] text-[#15803D] border-[#BBF7D0]',
    danger: 'bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]',
    info: 'bg-[#F3F4F6] text-[#374151] border-[#E5E7EB]',
    warning: 'bg-[#F7F7F8] text-[#4B5563] border-[#E5E7EB]',
    dark: 'bg-[#1F2937] text-white border-[#1F2937]',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

interface AdminInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
}

export function AdminInput({ label, hint, error, className = '', ...props }: AdminInputProps) {
  return (
    <label className="block space-y-1.5 w-full">
      {label && <span className="block text-xs font-medium text-[#374151]">{label}</span>}
      <input
        {...props}
        className={`w-full min-h-[42px] rounded-lg border border-[#E8E8E8] bg-white px-3.5 py-2 text-sm text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none transition-colors ${className}`}
      />
      {hint && !error && <span className="block text-[11px] text-[#6B7280]">{hint}</span>}
      {error && <span className="block text-[11px] text-[#DC2626]">{error}</span>}
    </label>
  );
}

interface AdminTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
}

export function AdminTextarea({ label, hint, className = '', ...props }: AdminTextareaProps) {
  return (
    <label className="block space-y-1.5 w-full">
      {label && <span className="block text-xs font-medium text-[#374151]">{label}</span>}
      <textarea
        {...props}
        className={`w-full rounded-lg border border-[#E8E8E8] bg-white px-3.5 py-2.5 text-sm text-[#1F2937] placeholder:text-[#9CA3AF] focus:border-[#1F2937] focus:outline-none transition-colors ${className}`}
      />
      {hint && <span className="block text-[11px] text-[#6B7280]">{hint}</span>}
    </label>
  );
}

interface AdminSelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
}

export function AdminSelect({ label, className = '', children, ...props }: AdminSelectProps) {
  return (
    <label className="block space-y-1.5 w-full">
      {label && <span className="block text-xs font-medium text-[#374151]">{label}</span>}
      <select
        {...props}
        className={`w-full min-h-[42px] rounded-lg border border-[#E8E8E8] bg-white px-3 py-2 text-sm text-[#1F2937] focus:border-[#1F2937] focus:outline-none transition-colors ${className}`}
      >
        {children}
      </select>
    </label>
  );
}

export function AdminSwitch({
  checked,
  onChange,
  disabled = false,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
        checked ? 'bg-[#1F2937] border-[#1F2937]' : 'bg-[#E5E7EB] border-[#D1D5DB]'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform duration-200 ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

export function AdminModal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'max-w-2xl',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 md:backdrop-blur-[2px] p-3 sm:p-5 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div
        className={`admin-theme-modal relative z-10 w-full ${maxWidth} max-h-[90dvh] flex flex-col rounded-2xl border border-[#E8E8E8] bg-white text-[#1F2937] shadow-2xl overflow-hidden admin-fade-in`}
      >
        <div className="shrink-0 flex items-start justify-between gap-4 border-b border-[#E8E8E8] px-5 sm:px-6 py-4 bg-white">
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-semibold text-[#1F2937] truncate">{title}</h3>
            {subtitle && <p className="text-xs text-[#6B7280] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E8E8E8] bg-white text-[#6B7280] hover:text-[#1F2937] hover:border-[#D1D5DB] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-6 bg-white">{children}</div>
      </div>
    </div>,
    document.body
  );
}

export function AdminConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <AdminModal open={open} onClose={onCancel} title={title} maxWidth="max-w-md">
      <div className="space-y-5">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
              tone === 'danger' ? 'bg-[#FEF2F2] text-[#DC2626]' : 'bg-[#F3F4F6] text-[#1F2937]'
            }`}
          >
            <AlertTriangle className="h-5 w-5" />
          </div>
          <p className="text-sm text-[#4B5563] leading-relaxed pt-1">{message}</p>
        </div>
        <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-2">
          <AdminButton variant="outline" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </AdminButton>
          <AdminButton
            variant={tone === 'danger' ? 'danger' : 'primary'}
            className={tone === 'danger' ? '!bg-[#DC2626] !text-white !border-[#DC2626] hover:!bg-[#B91C1C]' : ''}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? 'Processing...' : confirmLabel}
          </AdminButton>
        </div>
      </div>
    </AdminModal>
  );
}

export function AdminSectionHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E8E8E8]">
      <div>
        {eyebrow && <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#6B7280]">{eyebrow}</p>}
        <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#1F2937] mt-0.5">{title}</h2>
        {subtitle && <p className="text-xs sm:text-sm text-[#6B7280] mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
    </div>
  );
}
