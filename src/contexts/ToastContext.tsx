import React, { createContext, useCallback, useContext, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: string;
  variant: ToastVariant;
  title?: string;
  message: string;
}

interface ToastContextValue {
  pushToast: (toast: { variant?: ToastVariant; title?: string; message: string }) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const reducedMotion = useReducedMotion();

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    ({
      variant = 'info',
      title,
      message,
    }: {
      variant?: ToastVariant;
      title?: string;
      message: string;
    }) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-4), { id, variant, title, message }]);
      setTimeout(() => dismiss(id), 4500);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2.5 w-full max-w-sm pointer-events-none px-4 sm:px-0"
      >
        <AnimatePresence>
          {toasts.map((t) => {
            const Icon =
              t.variant === 'success'
                ? CheckCircle2
                : t.variant === 'error'
                ? XCircle
                : t.variant === 'warning'
                ? AlertTriangle
                : Info;
            const accent =
              t.variant === 'success'
                ? 'text-[#10B981] border-[#10B981]/30'
                : t.variant === 'error'
                ? 'text-[#EF4444] border-[#EF4444]/30'
                : t.variant === 'warning'
                ? 'text-[#F59E0B] border-[#F59E0B]/30'
                : 'text-[#22D3EE] border-[#22D3EE]/30';

            return (
              <motion.div
                key={t.id}
                initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }}
                transition={{ duration: 0.18 }}
                className={`pointer-events-auto bg-[#151F32] border ${accent} rounded-xl p-3.5 shadow-xl flex items-start gap-3`}
              >
                <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${accent.split(' ')[0]}`} />
                <div className="flex-1 min-w-0">
                  {t.title && <div className="text-xs font-semibold text-[#F8FAFC]">{t.title}</div>}
                  <div className="text-xs text-[#94A3B8] leading-relaxed">{t.message}</div>
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(t.id)}
                  className="text-[#64748B] hover:text-[#F8FAFC] transition-colors"
                  aria-label="Dismiss notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
