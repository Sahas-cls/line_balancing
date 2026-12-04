import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage, qs } from '@/lib/api';
import { useToast } from '@/components/toast';
import { masterKeys } from '@/features/master/master-api';
import type { ListMeta } from '@/features/master/types';

export type Level = 1 | 2 | 3 | 4;

export interface MatrixColumns {
  machines: { id: number; code: string; name: string }[];
  grades: { id: number; code: string; name: string; operations: { id: number; name: string }[] }[];
}

export interface MatrixRow {
  id: number;
  epf: string;
  name: string;
  callingName: string;
  grade: string;
  kind: 'ROSTER' | 'FLOATER' | 'TRAINEE';
  isActive: boolean;
  line: { id: number; code: string; name: string };
  /** machineTypeId -> level */
  machines: Record<string, Level>;
  /** skillOperationId -> level */
  operations: Record<string, Level>;
  counts: { machines: number; byGrade: Record<string, number> };
}

export interface MatrixResponse {
  columns: MatrixColumns;
  data: MatrixRow[];
  totals: {
    machines: Record<string, number>;
    operations: Record<string, number>;
    gradeMix: { grade: string; count: number }[];
    trainees: number;
    operators: number;
  };
  meta: ListMeta;
}

export interface HistoryEntry {
  id: number;
  skill: string;
  oldLevel: number | null;
  newLevel: number | null;
  source: 'GRID' | 'IMPORT';
  changedAt: string;
}

export type Resolution = number | 'create' | 'ignore';

export interface ImportPreview {
  sheet: string;
  line: string;
  operatorCount: number;
  columns: {
    key: string;
    kind: 'machine' | 'operation';
    gradeCode: string | null;
    label: string;
    machineHint: string | null;
    match: { id: number; label: string } | null;
    resolution: Resolution;
  }[];
  targets: { machines: { id: number; label: string }[]; operations: { id: number; gradeCode: string; label: string }[] };
  newOperators: { epf: string; name: string; callingName: string; grade: string; kind: string }[];
  operatorUpdates: { epf: string; name: string; from: string; to: string }[];
  changes: {
    total: number;
    added: number;
    updated: number;
    removed: number;
    sample: { epf: string; operatorName: string; column: string; from: number | null; to: number | null }[];
  };
  warnings: string[];
}

export interface ImportResult {
  columnsCreated: number;
  operatorsCreated: number;
  operatorsUpdated: number;
  ratingsChanged: number;
}

export interface MatrixParams {
  factoryId?: string;
  lineId?: string;
  q?: string;
  page: number;
  pageSize: number;
}

export type Cell = { operatorId: number } & ({ machineTypeId: number } | { skillOperationId: number });

/** Under masterKeys.all, so any master change (new machine type, new skill operation…) refreshes the matrix. */
export const skillKeys = {
  matrix: (p: MatrixParams) => [...masterKeys.all, 'skill-matrix', p] as const,
  history: (operatorId: number) => [...masterKeys.all, 'skill-matrix', 'history', operatorId] as const,
};

export const skillApi = {
  matrix: (p: MatrixParams) => api.get<MatrixResponse>(`/skill-matrix${qs({ ...p })}`),
  setRating: (cell: Cell, level: Level | null) =>
    api.put<{ data: { level: Level | null; previous: Level | null } }>('/skill-matrix/rating', { ...cell, level }),
  history: (operatorId: number) => api.get<{ data: HistoryEntry[] }>(`/skill-matrix/history${qs({ operatorId })}`).then((r) => r.data),
  importFile: (file: File, lineId: string, dryRun: boolean, columnMap?: Record<string, Resolution>) =>
    api
      .upload<{ data: ImportPreview | ImportResult }>(
        `/skill-matrix/import${qs({ lineId, dryRun: dryRun ? 1 : 0, fileName: file.name, columnMap: columnMap ? JSON.stringify(columnMap) : undefined })}`,
        file,
      )
      .then((r) => r.data),
};

export function useMatrix(p: MatrixParams) {
  return useQuery({ queryKey: skillKeys.matrix(p), queryFn: () => skillApi.matrix(p), placeholderData: keepPreviousData });
}

export function useHistory(operatorId: number) {
  return useQuery({ queryKey: skillKeys.history(operatorId), queryFn: () => skillApi.history(operatorId) });
}

const cellKey = (cell: Cell) => ('machineTypeId' in cell ? (['machines', cell.machineTypeId] as const) : (['operations', cell.skillOperationId] as const));

/** Sets one cell. The grid updates at once; on failure it rolls back. The toast offers Undo. */
export function useSetRating(params: MatrixParams) {
  const qc = useQueryClient();
  const toast = useToast();
  const key = skillKeys.matrix(params);

  const write = (cell: Cell, level: Level | null) =>
    qc.setQueryData<MatrixResponse>(key, (old) => {
      if (!old) return old;
      const [group, id] = cellKey(cell);
      return {
        ...old,
        data: old.data.map((r) => {
          if (r.id !== cell.operatorId) return r;
          const next = { ...r[group] };
          if (level == null) delete next[id];
          else next[id] = level;
          return { ...r, [group]: next };
        }),
      };
    });

  const mutation = useMutation({
    mutationFn: ({ cell, level }: { cell: Cell; level: Level | null; label: string }) => skillApi.setRating(cell, level),
    onMutate: async ({ cell, level }) => {
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<MatrixResponse>(key);
      write(cell, level);
      return { before };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(key, ctx.before);
      toast(`Not saved: ${errorMessage(e)}`, { tone: 'error' });
    },
    onSuccess: ({ data }, { cell, level, label }) => {
      if (data.previous === level) return;
      toast(`${label}: ${data.previous ?? 'blank'} → ${level ?? 'blank'}`, {
        onUndo: async () => {
          try {
            await skillApi.setRating(cell, data.previous);
            toast(`${label} set back to ${data.previous ?? 'blank'}`, { tone: 'info' });
          } catch (e) {
            toast(`Undo failed: ${errorMessage(e)}`, { tone: 'error' });
          } finally {
            await qc.invalidateQueries({ queryKey: masterKeys.all });
          }
        },
      });
    },
    // Counts, totals and the Operators page depend on every cell: refresh them all.
    onSettled: () => qc.invalidateQueries({ queryKey: masterKeys.all }),
  });
  return mutation;
}
