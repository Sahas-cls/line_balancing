import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import clsx from 'clsx';

interface ModalProps {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}

const FOCUSABLE = 'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [href]';

/** How long the closing animation runs before the parent's onClose unmounts the dialog. */
const CLOSE_MS = 140;

export function Modal({ title, onClose, children, footer, wide }: ModalProps) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  const parentClose = useRef(onClose);
  parentClose.current = onClose;
  // Esc, the backdrop and × play the closing animation first; buttons in the dialog close it at once.
  const animatedClose = useCallback(() => {
    setClosing(true);
    setTimeout(() => parentClose.current(), CLOSE_MS);
  }, []);
  const close = useRef(animatedClose);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    // Focus the first form control, else the first button in the footer.
    const body = panel.current?.querySelector<HTMLElement>(`[data-modal-body] ${FOCUSABLE}`);
    (body ?? panel.current?.querySelector<HTMLElement>(`[data-modal-footer] ${FOCUSABLE}`))?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
      if (e.key !== 'Tab' || !panel.current) return;
      const els = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = els[0];
      const last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);

  return createPortal(
    <div
      className={clsx('fixed inset-0 z-[60] flex items-center justify-center bg-ink-950/45 p-4 backdrop-blur-sm', closing ? 'overlay-out' : 'overlay-in')}
      onMouseDown={(e) => e.target === e.currentTarget && animatedClose()}
    >
      <div
        ref={panel}
        className={clsx('relative w-full overflow-hidden rounded-2xl border border-slate-200/80 bg-surface shadow-2xl ring-1 ring-black/5', closing ? 'scale-out' : 'scale-in', wide ? 'max-w-2xl' : 'max-w-md')}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <span className="gradient-pan absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-brand-500 via-violet-500 to-fuchsia-500" aria-hidden />
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 px-5 pb-4 pt-5">
          <h2 id={titleId} className="text-lg font-semibold tracking-tight text-slate-900">
            {title}
          </h2>
          <button className="btn-ghost btn-sm group" onClick={animatedClose} aria-label="Close" tabIndex={-1}>
            <X className="h-4 w-4 transition-transform duration-200 group-hover:rotate-90" />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-auto p-5" data-modal-body>
          {children}
        </div>
        {footer && (
          <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3" data-modal-footer>
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
