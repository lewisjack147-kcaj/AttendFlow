import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  FileCheck2,
  CalendarClock,
  AlertTriangle,
  Archive,
  X,
} from 'lucide-react';

export function AnimatedNumber({
  value,
  suffix = '',
}: {
  value: number;
  suffix?: string;
}) {
  const reducedMotion = useReducedMotion();
  const [display, setDisplay] = useState(reducedMotion ? value : 0);

  useEffect(() => {
    if (reducedMotion) {
      setDisplay(value);
      return;
    }
    const start = 0;
    const duration = 420;
    const startTime = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = start + (value - start) * eased;
      setDisplay(Number.isInteger(value) ? Math.round(current) : Math.round(current * 10) / 10);
      if (progress < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, reducedMotion]);

  return (
    <span className="tabular-nums">
      {display}
      {suffix}
    </span>
  );
}

export function Card({
  children,
  className = '',
  hover = false,
}: {
  children: React.ReactNode;
  className?: string;
  hover?: boolean;
}) {
  return (
    <div
      className={`bg-[#151F32] border border-[#1E293B] rounded-xl transition-colors ${
        hover ? 'hover:border-[#3B82F6]/40' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  subtext,
  accent = 'default',
}: {
  label: string;
  value: string | number;
  subtext?: string;
  accent?: 'default' | 'royal' | 'cyan' | 'emerald' | 'amber' | 'crimson';
}) {
  const valueColor =
    accent === 'royal'
      ? 'text-[#3B82F6]'
      : accent === 'cyan'
      ? 'text-[#22D3EE]'
      : accent === 'emerald'
      ? 'text-[#10B981]'
      : accent === 'amber'
      ? 'text-[#F59E0B]'
      : accent === 'crimson'
      ? 'text-[#EF4444]'
      : 'text-[#F8FAFC]';

  const numericMatch =
    typeof value === 'number'
      ? { num: value, suffix: '' }
      : typeof value === 'string' && /^-?\d+(\.\d+)?%?$/.test(value.trim())
      ? {
          num: parseFloat(value),
          suffix: value.trim().endsWith('%') ? '%' : '',
        }
      : null;

  return (
    <div className="bg-[#151F32] border border-[#1E293B] hover:border-[#3B82F6]/35 transition-colors rounded-xl p-5 flex flex-col justify-between gap-2">
      <span className="text-xs font-medium text-[#94A3B8] tracking-wide">{label}</span>
      <div className={`text-2xl sm:text-3xl font-semibold font-display tabular-nums ${valueColor}`}>
        {numericMatch ? (
          <AnimatedNumber value={numericMatch.num} suffix={numericMatch.suffix} />
        ) : (
          value
        )}
      </div>
      {subtext && <div className="text-xs text-[#64748B] tabular-nums">{subtext}</div>}
    </div>
  );
}

export function StatusText({ status }: { status: string }) {
  const s = status.toLowerCase();
  if (s === 'present' || s === 'approved' || s === 'completed' || s === 'active' || s === 'good') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#10B981] whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span className="capitalize">{status}</span>
      </span>
    );
  }
  if (s === 'absent' || s === 'rejected' || s === 'cancelled' || s === 'inactive' || s === 'critical' || s === 'high') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#EF4444] whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        <span className="capitalize">{status}</span>
      </span>
    );
  }
  if (s === 'late' || s === 'pending' || s === 'warning' || s === 'medium') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F59E0B] whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span className="capitalize">{status}</span>
      </span>
    );
  }
  if (s === 'excused' || s === 'leave' || s === 'upcoming' || s === 'normal' || s === 'low') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#22D3EE] whitespace-nowrap">
        {s === 'upcoming' ? (
          <CalendarClock className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
        )}
        <span className="capitalize">{status}</span>
      </span>
    );
  }
  if (s === 'archived') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A78BFA] whitespace-nowrap">
        <Archive className="w-3.5 h-3.5 shrink-0" />
        <span className="capitalize">{status}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#94A3B8] whitespace-nowrap">
      <span className="capitalize">{status}</span>
    </span>
  );
}

export function PrimaryButton({
  children,
  onClick,
  type = 'button',
  disabled = false,
  className = '',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit';
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] active:scale-[0.99] text-white transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] ${className}`}
    >
      {children}
    </button>
  );
}

export function SecondaryButton({
  children,
  onClick,
  type = 'button',
  disabled = false,
  className = '',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit';
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#101A2E] hover:bg-[#1E293B] active:scale-[0.99] text-[#F8FAFC] border border-[#1E293B] hover:border-[#334155] transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${className}`}
    >
      {children}
    </button>
  );
}

export function DangerButton({
  children,
  onClick,
  type = 'button',
  disabled = false,
  className = '',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit';
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#EF4444]/15 hover:bg-[#EF4444]/25 active:scale-[0.99] text-[#FCA5A5] border border-[#EF4444]/40 transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EF4444] ${className}`}
    >
      {children}
    </button>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  const reducedMotion = useReducedMotion();

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
        >
          <motion.div
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.18 }}
            className={`w-full ${maxWidth} bg-[#151F32] border border-[#1E293B] rounded-xl shadow-2xl max-h-[90vh] flex flex-col`}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1E293B]">
              <h3 className="text-base font-semibold text-[#F8FAFC]">{title}</h3>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#1E293B] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} maxWidth="max-w-md">
      <div className="space-y-5">
        <p className="text-sm text-[#94A3B8] leading-relaxed">{message}</p>
        <div className="flex justify-end gap-3">
          <SecondaryButton onClick={onClose} disabled={loading}>
            Cancel
          </SecondaryButton>
          {danger ? (
            <DangerButton onClick={onConfirm} disabled={loading}>
              {loading ? 'Processing...' : confirmLabel}
            </DangerButton>
          ) : (
            <PrimaryButton onClick={onConfirm} disabled={loading}>
              {loading ? 'Processing...' : confirmLabel}
            </PrimaryButton>
          )}
        </div>
      </div>
    </Modal>
  );
}

export function AlertBanner({
  variant,
  message,
  onDismiss,
}: {
  variant: 'error' | 'success' | 'warning';
  message: string;
  onDismiss?: () => void;
}) {
  const styles =
    variant === 'error'
      ? 'bg-[#EF4444]/10 border-[#EF4444]/35 text-[#FCA5A5]'
      : variant === 'warning'
      ? 'bg-[#F59E0B]/10 border-[#F59E0B]/35 text-[#FDE68A]'
      : 'bg-[#10B981]/10 border-[#10B981]/35 text-[#A7F3D0]';

  return (
    <div className={`flex items-center justify-between gap-3 px-4 py-3 rounded-lg border text-sm ${styles}`}>
      <div className="flex items-center gap-2.5">
        {variant === 'error' || variant === 'warning' ? (
          <AlertTriangle className="w-4 h-4 shrink-0" />
        ) : (
          <CheckCircle2 className="w-4 h-4 shrink-0" />
        )}
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} className="opacity-70 hover:opacity-100">
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6 border border-dashed border-[#1E293B] rounded-xl bg-[#101A2E]/40">
      <div className="w-11 h-11 rounded-lg bg-[#151F32] border border-[#1E293B] flex items-center justify-center text-[#22D3EE] mb-4">
        <Icon className="w-5 h-5" />
      </div>
      <h4 className="text-sm font-semibold text-[#F8FAFC] mb-1">{title}</h4>
      <p className="text-xs text-[#94A3B8] max-w-md mb-4">{description}</p>
      {action}
    </div>
  );
}

export function LoadingSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-3 animate-pulse">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-11 bg-[#151F32] border border-[#1E293B] rounded-lg" />
      ))}
    </div>
  );
}

export const inputClass =
  'w-full px-3.5 py-2 text-sm rounded-lg bg-[#0B1120] border border-[#1E293B] text-[#F8FAFC] placeholder-[#64748B] focus:outline-none focus:border-[#3B82F6] transition-colors';

export const labelClass = 'block text-xs font-medium text-[#94A3B8] mb-1.5';
