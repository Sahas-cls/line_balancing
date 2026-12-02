import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Check, Info } from 'lucide-react';

type Tone = 'success' | 'error' | 'info';
interface ToastOptions {
  tone?: Tone;
  /** Shows an Undo button. The toast closes when it is clicked. */
  onUndo?: () => void;
}
interface ToastItem extends ToastOptions {
  id: number;
  message: string;
}

const ToastContext = createContext<((message: string, opts?: ToastOptions) => void) | null>(null);

const ICON = {
  success: <Check className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden />,
  error: <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" aria-hidden />,
  info: <Info className="h-4 w-4 shrink-0 text-brand-300" aria-hidden />,
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);

  const toast = useCallback(
    (message: string, opts: ToastOptions = {}) => {
      const id = nextId.current++;
      setItems((xs) => [...xs.slice(-3), { id, message, ...opts }]);
      setTimeout(() => dismiss(id), opts.onUndo ? 6500 : opts.tone === 'error' ? 6000 : 3200);
    },
    [dismiss],
  );

  const value = useMemo(() => toast, [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[80] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="pointer-events-auto fade-in flex items-center gap-3 rounded-lg bg-slate-900 px-4 py-2.5 text-sm text-white shadow-lg" role="status">
            {ICON[t.tone ?? 'success']}
            <span className="flex-1">{t.message}</span>
            {t.onUndo && (
              <button
                className="rounded px-2 py-0.5 text-xs font-semibold text-brand-300 hover:bg-white/10"
                onClick={() => {
                  dismiss(t.id);
                  t.onUndo!();
                }}
              >
                Undo
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
