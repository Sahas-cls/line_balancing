import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/ui';
import { ApiError, errorMessage } from '@/lib/api';
import { masterApi, masterKeys, useMasterActions } from './master-api';
import type { MasterConfig, MasterRow } from './types';

interface Props<T extends MasterRow> {
  cfg: MasterConfig<T>;
  row: T;
  onClose: () => void;
}

/**
 * Asks the API what still uses the record. If anything does, explains it and what to do instead;
 * otherwise confirms, saying what else the delete changes.
 */
export function DeleteDialog<T extends MasterRow>({ cfg, row, onClose }: Props<T>) {
  const check = useQuery({
    queryKey: masterKeys.deleteCheck(cfg.resource, row.id),
    queryFn: () => masterApi.deleteCheck(cfg.resource, row.id),
    gcTime: 0,
    staleTime: 0,
  });
  const { remove } = useMasterActions(cfg);

  // A record can become in use between the check and the click; the API then answers 409 with the reasons.
  const raced = remove.error instanceof ApiError && remove.error.code === 'IN_USE'
    ? ((remove.error.details as { blockers?: string[] })?.blockers ?? [])
    : [];
  const blockers = raced.length ? raced : (check.data?.blockers ?? []);
  const label = check.data?.label ?? cfg.label(row);

  if (check.isLoading) {
    return (
      <Modal title={`Delete ${cfg.label(row)}?`} onClose={onClose}>
        <div className="flex items-center gap-3 text-sm text-slate-500">
          <Spinner /> Checking what uses it…
        </div>
      </Modal>
    );
  }

  if (check.isError) {
    return (
      <Modal title={`Delete ${cfg.label(row)}?`} onClose={onClose} footer={<button className="btn-primary" onClick={onClose}>OK</button>}>
        <p className="text-sm text-rose-700">{errorMessage(check.error)}</p>
      </Modal>
    );
  }

  if (blockers.length) {
    return (
      <Modal title={`Can't delete ${label}`} onClose={onClose} footer={<button className="btn-primary" onClick={onClose}>OK</button>}>
        <div className="flex gap-3">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" aria-hidden />
          <div>
            <p className="text-sm text-slate-700">It is still in use:</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
              {blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </div>
        </div>
        {cfg.blockHint && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{cfg.blockHint}</p>}
      </Modal>
    );
  }

  return (
    <Modal
      title={`Delete ${label}?`}
      onClose={onClose}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose} disabled={remove.isPending}>
            Cancel
          </button>
          <button
            className="btn-danger"
            disabled={remove.isPending}
            onClick={() => remove.mutate(row, { onSuccess: onClose })}
          >
            {remove.isPending ? <Spinner className="border-white/40 border-t-white" /> : <Trash2 className="h-4 w-4" />}
            Delete
          </button>
        </>
      }
    >
      {check.data?.impact && <p className="text-sm text-slate-700">{check.data.impact}</p>}
      <p className="mt-3 text-xs text-slate-500">You can undo this from the message that appears afterwards.</p>
      {remove.isError && !raced.length && <p className="mt-3 text-sm text-rose-700">{errorMessage(remove.error)}</p>}
    </Modal>
  );
}
