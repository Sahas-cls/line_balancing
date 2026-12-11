/**
 * A list cell edited in place. Shows the column's normal content; clicking it (or Enter / Space when focused) opens
 * a small select or number box. A select saves as soon as it changes; a number box saves on Enter or when it loses
 * focus. Escape cancels. Each save is one PATCH, refreshes the list (so worked-out columns update) and offers Undo.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import clsx from 'clsx';
import { Spinner } from '@/components/ui';
import { useToast } from '@/components/toast';
import { errorMessage } from '@/lib/api';
import { masterApi, masterKeys } from './master-api';
import type { InlineEdit, MasterConfig, MasterRow } from './types';

export function InlineCell<T extends MasterRow>({ cfg, row, edit, children }: { cfg: MasterConfig<T>; row: T; edit: InlineEdit<T>; children: ReactNode }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const current = edit.value(row);

  const save = useMutation({
    mutationFn: (value: string) => masterApi.patch<T>(cfg.resource, row.id, { [edit.field]: toPayload(edit, value) }),
  });

  // Enter, then the blur that follows, must not save twice; a blur while saving must not close the box.
  const inflight = useRef(false);
  const commit = async (value: string) => {
    if (inflight.current) return;
    const problem = check(edit, value);
    if (problem) {
      setError(problem);
      return;
    }
    if (value.trim() === current) {
      setOpen(false);
      return;
    }
    inflight.current = true;
    try {
      await save.mutateAsync(value.trim());
      setOpen(false);
      setError(null);
      await qc.invalidateQueries({ queryKey: masterKeys.all });
      const what = `${edit.label} of ${cfg.label(row)}`;
      toast(`${what} changed to ${shown(edit, value.trim())}`, {
        onUndo: async () => {
          try {
            await masterApi.patch(cfg.resource, row.id, { [edit.field]: toPayload(edit, current) });
            toast(`${what} back to ${shown(edit, current)}`, { tone: 'info' });
          } catch (e) {
            toast(`Undo failed: ${errorMessage(e)}`, { tone: 'error' });
          } finally {
            await qc.invalidateQueries({ queryKey: masterKeys.all });
          }
        },
      });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      inflight.current = false;
    }
  };

  const start = () => {
    setDraft(current);
    setError(null);
    setOpen(true);
  };
  const cancel = () => {
    if (inflight.current) return;
    setOpen(false);
    setError(null);
  };

  if (edit.type === 'checkbox') {
    const checked = current === 'true';
    return (
      <span className="relative inline-flex items-center gap-1">
        <input
          type="checkbox"
          className="h-4 w-4 cursor-pointer rounded border-slate-300 text-brand-600 disabled:cursor-wait"
          checked={checked}
          disabled={save.isPending}
          onChange={() => void commit(checked ? 'false' : 'true')}
          title={`Click to change ${edit.label}`}
          aria-label={`${edit.label} of ${cfg.label(row)}`}
        />
        {save.isPending && <Spinner className="h-3 w-3" />}
        {error && (
          <span role="alert" className="absolute left-0 top-full z-10 mt-1 whitespace-nowrap rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white shadow">
            {error}
          </span>
        )}
      </span>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        className="group inline-flex items-center gap-1 rounded px-1 -mx-1 hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
        onClick={start}
        title={`Click to change ${edit.label}`}
        aria-label={`Change ${edit.label} of ${cfg.label(row)} (now ${shown(edit, current)})`}
      >
        <span className="border-b border-dashed border-slate-300 group-hover:border-brand-400">{children}</span>
        <Pencil className="h-3 w-3 text-slate-300 opacity-0 group-hover:opacity-100" aria-hidden />
      </button>
    );
  }

  const busy = save.isPending;
  return (
    <span className="relative inline-flex items-center gap-1">
      {edit.type === 'select' ? (
        <select
          autoFocus
          className={clsx('input w-20 py-1 text-xs', error && 'border-rose-400')}
          value={draft}
          disabled={busy}
          onChange={(e) => {
            setDraft(e.target.value);
            void commit(e.target.value);
          }}
          onBlur={cancel}
          onKeyDown={(e) => e.key === 'Escape' && cancel()}
          aria-label={edit.label}
        >
          <option value="">{edit.emptyLabel ?? '—'}</option>
          {edit.options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      ) : (
        <NumberBox edit={edit} draft={draft} setDraft={setDraft} busy={busy} error={error} onCommit={commit} onCancel={cancel} />
      )}
      {busy && <Spinner className="h-3 w-3" />}
      {error && (
        <span role="alert" className="absolute right-0 top-full z-10 mt-1 whitespace-nowrap rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white shadow">
          {error}
        </span>
      )}
    </span>
  );
}

function NumberBox<T>({
  edit,
  draft,
  setDraft,
  busy,
  error,
  onCommit,
  onCancel,
}: {
  edit: InlineEdit<T> & { type: 'number' };
  draft: string;
  setDraft: (v: string) => void;
  busy: boolean;
  error: string | null;
  onCommit: (v: string) => Promise<void>;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.select(), []);
  // Escape also fires blur; this stops that blur from saving.
  const cancelled = useRef(false);
  return (
    <input
      ref={ref}
      className={clsx('input w-20 py-1 text-right text-xs tabular-nums', error && 'border-rose-400')}
      type="number"
      inputMode="decimal"
      min={edit.min}
      max={edit.max}
      step={edit.step}
      value={draft}
      disabled={busy}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          void onCommit(draft);
        } else if (e.key === 'Escape') {
          cancelled.current = true;
          onCancel();
        }
      }}
      onBlur={() => {
        if (!cancelled.current) void onCommit(draft);
      }}
      aria-label={edit.label}
    />
  );
}

/* ---------------- values ---------------- */

function toPayload<T>(edit: InlineEdit<T>, value: string): string | number | boolean | null {
  if (edit.type === 'checkbox') return value === 'true';
  const v = value.trim();
  if (!v) return null;
  return edit.type === 'number' ? Number(v) : v;
}

function shown<T>(edit: InlineEdit<T>, value: string) {
  if (edit.type === 'checkbox') return value === 'true' ? 'yes' : 'no';
  if (!value) return 'none';
  if (edit.type === 'select') return edit.options.find((o) => o.value === value)?.label ?? value;
  return value;
}

/** Same rules as the API, so most mistakes are shown before a round trip. */
function check<T>(edit: InlineEdit<T>, value: string): string | null {
  const v = value.trim();
  if (!v || edit.type === 'select' || edit.type === 'checkbox') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return 'Enter a number';
  if (edit.min != null && n < edit.min) return `Must be at least ${edit.min}`;
  if (edit.max != null && n > edit.max) return `Must be at most ${edit.max}`;
  const dp = edit.decimals ?? 0;
  if (Math.abs(n * 10 ** dp - Math.round(n * 10 ** dp)) > 1e-9) return dp ? `Up to ${dp} decimals` : 'Whole numbers only';
  return null;
}
