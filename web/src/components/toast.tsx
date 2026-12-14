import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Check, Info, X } from 'lucide-react';
import clsx from 'clsx';

type Tone = 'success' | 'error' | 'info';
interface ToastOptions {
  tone?: Tone;
  /** Shows an Undo button. The toast closes when it is clicked. */
  onUndo?: () => void;
}
interface ToastItem extends ToastOptions {
  id: number;
  message: string;
  ms: number;
  leaving?: boolean;
}

const ToastContext = createContext<((message: string, opts?: ToastOptions) => void) | null>(null);

const ICON = {
  success: <Check className="h-3.5 w-3.5" aria-hidden />,
  error: <AlertTriangle className="h-3.5 w-3.5" aria-hidden />,
  info: <Info className="h-3.5 w-3.5" aria-hidden />,
};
const ICON_BG = { success: 'bg-emerald-500/20 text-[#6ee7b7]', error: 'bg-rose-500/20 text-[#fda4af]', info: 'bg-[#6366f1]/25 text-[#c7d2fe]' };
const BAR = { success: 'bg-[#34d399]', error: 'bg-[#fb7185]', info: 'bg-[#a5b4fc]' };
const LEAVE_MS = 200;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  // Slide out, then remove.
  const dismiss = useCallback((id: number) => {
    setItems((xs) => xs.map((x) => (x.id === id ? { ...x, leaving: true } : x)));
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), LEAVE_MS);
  }, []);

  const toast = useCallback(
    (message: string, opts: ToastOptions = {}) => {
      const id = nextId.current++;
      const ms = opts.onUndo ? 6500 : opts.tone === 'error' ? 6000 : 3200;
      setItems((xs) => [...xs.slice(-3), { id, message, ms, ...opts }]);
      setTimeout(() => dismiss(id), ms);
    },
    [dismiss],
  );

  const value = useMemo(() => toast, [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[80] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2" aria-live="polite">
        {items.map((t) => {
          const tone = t.tone ?? 'success';
          return (
            <div
              key={t.id}
              className={clsx(
                'group pointer-events-auto relative flex items-center gap-3 overflow-hidden rounded-2xl bg-ink-900/95 px-4 py-3 text-sm text-white shadow-2xl shadow-ink-950/30 ring-1 ring-white/10 backdrop-blur-xl',
                t.leaving ? 'toast-out' : 'toast-in',
              )}
              role="status"
            >
              <span className={clsx('pop grid h-6 w-6 shrink-0 place-items-center rounded-full', ICON_BG[tone])}>{ICON[tone]}</span>
              <span className="flex-1">{t.message}</span>
              {t.onUndo && (
                <button
                  className="rounded-md px-2 py-0.5 text-xs font-semibold text-[#a5b4fc] transition hover:bg-white/10 active:scale-95"
                  onClick={() => {
                    dismiss(t.id);
                    t.onUndo!();
                  }}
                >
                  Undo
                </button>
              )}
              <button className="rounded p-0.5 text-ink-400 opacity-0 transition hover:text-white group-hover:opacity-100" onClick={() => dismiss(t.id)} aria-label="Dismiss">
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
              {/* Time left before it closes. */}
              <span
                className={clsx('absolute bottom-0 left-0 h-0.5 origin-left', BAR[tone])}
                style={{ width: '100%', animation: `toast-timer ${t.ms}ms linear forwards` }}
                aria-hidden
              />
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
