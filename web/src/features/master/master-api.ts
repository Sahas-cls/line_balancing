import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage, qs } from '@/lib/api';
import { capitalize } from '@/lib/format';
import { useToast } from '@/components/toast';
import { toPayload } from './form-values';
import type { DeleteCheck, ListResponse, MasterConfig, MasterRow, Option } from './types';

type Params = Record<string, string | number | undefined>;

/** Every master query starts with 'master', so one invalidation refreshes lists, options, counts and tabs. */
export const masterKeys = {
  all: ['master'] as const,
  counts: ['master', 'counts'] as const,
  list: (resource: string, params: Params) => ['master', resource, 'list', params] as const,
  options: (resource: string) => ['master', resource, 'options'] as const,
  deleteCheck: (resource: string, id: number) => ['master', resource, 'delete-check', id] as const,
};

const base = (resource: string) => `/master/${resource}`;

export const masterApi = {
  list: <T>(resource: string, params: Params) => api.get<ListResponse<T>>(`${base(resource)}${qs(params)}`),
  options: (resource: string) => api.get<{ data: Option[] }>(`${base(resource)}/options`).then((r) => r.data),
  counts: () => api.get<{ data: Record<string, number> }>('/master/counts').then((r) => r.data),
  create: <T>(resource: string, body: unknown) => api.post<{ data: T; restored: boolean }>(base(resource), body),
  update: <T>(resource: string, id: number, body: unknown) => api.put<{ data: T }>(`${base(resource)}/${id}`, body),
  /** Inline edit: only the fields sent (the resource must allow them as inlineFields). */
  patch: <T>(resource: string, id: number, body: Record<string, unknown>) => api.patch<{ data: T }>(`${base(resource)}/${id}`, body),
  deleteCheck: (resource: string, id: number) =>
    api.get<{ data: DeleteCheck }>(`${base(resource)}/${id}/delete-check`).then((r) => r.data),
  remove: (resource: string, id: number) => api.del<unknown>(`${base(resource)}/${id}`),
  restore: (resource: string, id: number) => api.post<unknown>(`${base(resource)}/${id}/restore`),
};

export function useOptions(resource: string | undefined) {
  return useQuery({
    queryKey: masterKeys.options(resource ?? ''),
    queryFn: () => masterApi.options(resource!),
    enabled: Boolean(resource),
    staleTime: 30_000,
  });
}

export function useMasterCounts() {
  return useQuery({ queryKey: masterKeys.counts, queryFn: masterApi.counts, staleTime: 30_000 });
}

/**
 * Create / update / delete for one master. Each success shows a toast with Undo:
 * undo create = delete, undo edit = save the previous values, undo delete = restore.
 */
export function useMasterActions<T extends MasterRow>(cfg: MasterConfig<T>) {
  const qc = useQueryClient();
  const toast = useToast();
  const Single = capitalize(cfg.single);
  const keyOf = (row: T) => String(row[cfg.keyField]);
  const refresh = () => qc.invalidateQueries({ queryKey: masterKeys.all });

  const undo = (action: () => Promise<unknown>, done: string) => async () => {
    try {
      await action();
      toast(done, { tone: 'info' });
    } catch (e) {
      toast(`Undo failed: ${errorMessage(e)}`, { tone: 'error' });
    } finally {
      await refresh();
    }
  };

  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => masterApi.create<T>(cfg.resource, body),
    onSuccess: async ({ data, restored }) => {
      await refresh();
      const extra = cfg.afterSave?.(true);
      toast(`${Single} ${keyOf(data)} ${restored ? 'restored with the new values' : 'added'}${extra ? `. ${extra}` : ''}`, {
        onUndo: undo(() => masterApi.remove(cfg.resource, data.id), `${Single} ${keyOf(data)} removed`),
      });
    },
  });

  const update = useMutation({
    mutationFn: ({ row, body }: { row: T; body: Record<string, unknown> }) => masterApi.update<T>(cfg.resource, row.id, body),
    onSuccess: async ({ data }, { row }) => {
      await refresh();
      const before = toPayload(cfg.fields, cfg.toForm(row));
      const extra = cfg.afterSave?.(false);
      toast(`${Single} ${keyOf(data)} saved${extra ? `. ${extra}` : ''}`, {
        onUndo: undo(() => masterApi.update(cfg.resource, row.id, before), `Changes to ${cfg.single} ${keyOf(data)} undone`),
      });
    },
  });

  const remove = useMutation({
    mutationFn: (row: T) => masterApi.remove(cfg.resource, row.id),
    onSuccess: async (_res, row) => {
      await refresh();
      toast(`${Single} ${keyOf(row)} deleted`, {
        onUndo: undo(() => masterApi.restore(cfg.resource, row.id), `${Single} ${keyOf(row)} restored`),
      });
    },
  });

  return { create, update, remove };
}
