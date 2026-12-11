import React, {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import {AlertCircle, Check, Info, X} from 'lucide-react';

export type ToastVariant = 'success' | 'info' | 'error';

interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  showToast: (message: string, variant?: ToastVariant) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

const AUTO_DISMISS_MS: Record<ToastVariant, number> = {
  success: 4000,
  info: 4000,
  error: 5500,
};

export const ToastProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, variant: ToastVariant = 'success') => {
      const cleanMessage = message.trim();
      if (!cleanMessage) return;

      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setToasts((prev) => {
        const next = [...prev, {id, message: cleanMessage, variant}];
        if (next.length > 3) {
          const evicted = next.slice(0, next.length - 3);
          for (const item of evicted) {
            const oldTimer = timersRef.current.get(item.id);
            if (oldTimer !== undefined) {
              window.clearTimeout(oldTimer);
              timersRef.current.delete(item.id);
            }
          }
          return next.slice(-3);
        }
        return next;
      });

      const timer = window.setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, AUTO_DISMISS_MS[variant]);

      timersRef.current.set(id, timer);
    },
    [],
  );

  useEffect(() => {
    const activeTimers = timersRef.current;
    return () => {
      for (const timer of activeTimers.values()) {
        window.clearTimeout(timer);
      }
      activeTimers.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{showToast, dismissToast}}>
      {children}

      {toasts.length > 0 && (
        <div
          aria-live="polite"
          aria-atomic="false"
          className="pointer-events-none fixed inset-x-3 top-16 z-[70] flex flex-col items-end gap-2 sm:left-auto sm:right-5 sm:w-96 print:hidden"
        >
          {toasts.map((toast) => {
            const isError = toast.variant === 'error';
            const isInfo = toast.variant === 'info';

            return (
              <div
                key={toast.id}
                role={isError ? 'alert' : 'status'}
                className={`pointer-events-auto flex w-full items-start gap-2.5 rounded-xl border px-3.5 py-3 shadow-lg backdrop-blur-sm transition-all ${
                  isError
                    ? 'border-red-200 dark:border-red-900/70 bg-white/95 dark:bg-slate-900/95 text-red-900 dark:text-red-200 shadow-red-950/10 dark:shadow-black/50'
                    : isInfo
                      ? 'border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 text-slate-900 dark:text-slate-100 shadow-slate-900/10 dark:shadow-black/50'
                      : 'border-emerald-200 dark:border-emerald-800/80 bg-white/95 dark:bg-slate-900/95 text-slate-900 dark:text-slate-100 shadow-emerald-950/10 dark:shadow-black/50'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                    isError
                      ? 'bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-400'
                      : isInfo
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {isError ? (
                    <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : isInfo ? (
                    <Info className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </span>

                <p className="flex-1 text-xs font-medium leading-relaxed">{toast.message}</p>

                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Tutup notifikasi"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
};

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast harus digunakan di dalam ToastProvider.');
  }
  return ctx;
}
