/**
 * A small "?" that explains something on hover or keyboard focus.
 *
 * The bubble is rendered in a portal with fixed coordinates, so scrolling panels and drawers can't clip it, and it
 * is kept inside the window. Esc closes it.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle } from 'lucide-react';
import clsx from 'clsx';

const WIDTH = 260;
const GAP = 8;

export function HelpTip({ title, children, className }: { title?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; below: boolean } | null>(null);

  const show = useCallback(() => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - WIDTH / 2), window.innerWidth - WIDTH - 8);
    // Below the icon unless that runs off the bottom of the window.
    const below = r.bottom + 160 < window.innerHeight;
    setPos({ left, top: below ? r.bottom + GAP : r.top - GAP, below });
  }, []);
  const hide = useCallback(() => setPos(null), []);

  useEffect(() => {
    if (!pos) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && hide();
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', hide, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', hide, true);
    };
  }, [pos, hide]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={clsx(
          'inline-grid h-4 w-4 shrink-0 cursor-help place-items-center rounded-full align-middle text-slate-400 transition-colors hover:text-brand-600 focus:outline-none focus-visible:text-brand-600 focus-visible:ring-2 focus-visible:ring-brand-400',
          className,
        )}
        aria-describedby={pos ? id : undefined}
        aria-label="What is this?"
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onClick={(e) => {
          // Touch screens have no hover: a tap toggles it.
          e.stopPropagation();
          if (pos) hide();
          else show();
        }}
      >
        <HelpCircle className="h-3.5 w-3.5" aria-hidden />
      </button>
      {pos &&
        createPortal(
          <div
            id={id}
            role="tooltip"
            className="fade-in pointer-events-none fixed z-[90] rounded-lg bg-slate-900 px-3 py-2.5 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-slate-200 shadow-xl ring-1 ring-white/10"
            style={{ left: pos.left, top: pos.top, width: WIDTH, transform: pos.below ? undefined : 'translateY(-100%)' }}
          >
            {title && <div className="mb-1 font-semibold text-white">{title}</div>}
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}

/** A formula line inside a tooltip. */
export const TipFormula = ({ children }: { children: ReactNode }) => (
  <div className="mt-1.5 rounded bg-white/10 px-2 py-1 font-mono text-[11px] text-sky-200">{children}</div>
);
