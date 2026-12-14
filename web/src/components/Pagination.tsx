import { ChevronLeft, ChevronRight } from 'lucide-react';
import clsx from 'clsx';
import { fmt } from '@/lib/format';

export const PAGE_SIZES = [10, 25, 50, 100] as const;

interface Props {
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
}

/** 1 … 4 5 [6] 7 8 … 20 */
function pageWindow(page: number, count: number): (number | '…')[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
  const from = Math.max(2, Math.min(page - 1, count - 4));
  const to = Math.min(count - 1, Math.max(page + 1, 5));
  return [1, ...(from > 2 ? ['…' as const] : []), ...Array.from({ length: to - from + 1 }, (_, i) => from + i), ...(to < count - 1 ? ['…' as const] : []), count];
}

export function Pagination({ page, pageSize, total, pageCount, onPage, onPageSize }: Props) {
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(total, page * pageSize);

  return (
    <nav className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-3 py-2.5 text-sm text-slate-500" aria-label="Pagination">
      <div className="flex items-center gap-3">
        <span>
          {total === 0 ? 'No rows' : <>Showing <b className="font-medium text-slate-700">{fmt(first)}–{fmt(last)}</b> of <b className="font-medium text-slate-700">{fmt(total)}</b></>}
        </span>
        <label className="flex items-center gap-1.5 text-xs">
          Rows per page
          <select className="rounded-lg border border-slate-200 bg-surface py-1 pl-2 pr-7 text-xs" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      {pageCount > 1 && (
        <div className="flex items-center gap-1">
          <button className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
            <ChevronLeft className="h-4 w-4" />
          </button>
          {pageWindow(page, pageCount).map((p, i) =>
            p === '…' ? (
              <span key={`gap${i}`} className="px-1.5 text-slate-400">…</span>
            ) : (
              <button
                key={p}
                onClick={() => onPage(p)}
                aria-current={p === page ? 'page' : undefined}
                className={clsx('min-w-8 rounded-lg px-2 py-1 text-xs font-semibold tabular-nums transition-all duration-150 active:scale-90', p === page ? 'bg-gradient-to-br from-brand-500 to-violet-600 text-white shadow-md shadow-brand-600/30' : 'text-slate-600 hover:bg-slate-100')}
              >
                {p}
              </button>
            ),
          )}
          <button className="btn-ghost btn-sm" disabled={page >= pageCount} onClick={() => onPage(page + 1)} aria-label="Next page">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </nav>
  );
}
