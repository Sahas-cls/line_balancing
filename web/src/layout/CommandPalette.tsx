/**
 * Ctrl+K / ⌘K: jump to any page or run a quick action by typing a few letters.
 * Arrow keys move, Enter opens, Esc closes.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { CornerDownLeft, Search, type LucideIcon } from 'lucide-react';
import clsx from 'clsx';

export interface PaletteItem {
  id: string;
  label: string;
  group: string;
  icon: LucideIcon;
  /** A page to open… */
  to?: string;
  /** …or something to do. */
  run?: () => void;
  hint?: string;
}

/** Letters in order, not necessarily next to each other ("mcap" finds "Machine capacity"). Lower is better. */
function score(text: string, q: string): number | null {
  const t = text.toLowerCase();
  const direct = t.indexOf(q);
  if (direct >= 0) return direct;
  let i = 0;
  let gaps = 0;
  for (const c of q) {
    const j = t.indexOf(c, i);
    if (j < 0) return null;
    gaps += j - i;
    i = j + 1;
  }
  return 50 + gaps;
}

export function CommandPalette({ open, onClose, items }: { open: boolean; onClose: () => void; items: PaletteItem[] }) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const list = useRef<HTMLDivElement>(null);

  const results = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return items;
    return items
      .map((it) => ({ it, s: score(`${it.label} ${it.group}`, query) }))
      .filter((x): x is { it: PaletteItem; s: number } => x.s != null)
      .sort((a, b) => a.s - b.s)
      .map((x) => x.it);
  }, [items, q]);

  useEffect(() => {
    if (open) {
      setQ('');
      setActive(0);
    }
  }, [open]);
  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  const choose = (it: PaletteItem | undefined) => {
    if (!it) return;
    onClose();
    if (it.to) navigate(it.to);
    it.run?.();
  };

  // Group headings in the order the items arrive.
  let lastGroup = '';

  return createPortal(
    <div className="overlay-in fixed inset-0 z-[85] flex items-start justify-center bg-ink-950/40 p-4 pt-[12vh] backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="scale-in glass w-full max-w-xl overflow-hidden rounded-2xl border shadow-2xl ring-1 ring-black/5" role="dialog" aria-modal="true" aria-label="Search pages and actions">
        <div className="flex items-center gap-3 border-b border-slate-200/70 px-4">
          <Search className="h-4 w-4 text-brand-500" aria-hidden />
          <input
            autoFocus
            className="h-14 flex-1 bg-transparent text-[15px] text-slate-900 outline-none placeholder:text-slate-400"
            placeholder="Search pages and actions…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={results[active] ? `palette-${results[active].id}` : undefined}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((a) => (results.length ? (a + 1) % results.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => (results.length ? (a - 1 + results.length) % results.length : 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                choose(results[active]);
              }
            }}
          />
          <span className="kbd">Esc</span>
        </div>
        <div ref={list} id="palette-list" role="listbox" className="scroll-thin max-h-[52vh] overflow-y-auto p-2">
          {results.length === 0 && <p className="px-3 py-10 text-center text-sm text-slate-500">Nothing matches “{q}”.</p>}
          {results.map((it, i) => {
            const heading = it.group !== lastGroup ? it.group : null;
            lastGroup = it.group;
            const Icon = it.icon;
            const on = i === active;
            return (
              <div key={it.id}>
                {heading && <div className="px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400 first:pt-1">{heading}</div>}
                <button
                  id={`palette-${it.id}`}
                  data-index={i}
                  role="option"
                  aria-selected={on}
                  className={clsx(
                    'group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors duration-100',
                    on ? 'bg-gradient-to-r from-brand-500/15 to-violet-500/5 text-slate-900' : 'text-slate-600',
                  )}
                  onMouseMove={() => !on && setActive(i)}
                  onClick={() => choose(it)}
                >
                  <span className={clsx('grid h-8 w-8 place-items-center rounded-lg ring-1 transition-all duration-150', on ? 'bg-brand-600 text-white ring-brand-600 shadow-glow' : 'bg-slate-100 text-slate-500 ring-slate-200')}>
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                  <span className="flex-1 font-medium">{it.label}</span>
                  {it.hint && <span className="text-xs text-slate-400">{it.hint}</span>}
                  <CornerDownLeft className={clsx('h-3.5 w-3.5 text-brand-500 transition-all duration-150', on ? 'translate-x-0 opacity-100' : '-translate-x-1 opacity-0')} aria-hidden />
                </button>
              </div>
            );
          })}
        </div>
        <div className="flex items-center gap-4 border-t border-slate-200/70 px-4 py-2 text-[11px] text-slate-500">
          <span className="flex items-center gap-1"><span className="kbd">↑</span><span className="kbd">↓</span> move</span>
          <span className="flex items-center gap-1"><span className="kbd">Enter</span> open</span>
          <span className="ml-auto flex items-center gap-1"><span className="kbd">Ctrl</span><span className="kbd">K</span> anytime</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
