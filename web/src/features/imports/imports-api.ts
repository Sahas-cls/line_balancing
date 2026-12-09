import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '@/lib/api';
import { masterKeys } from '@/features/master/master-api';
import type { ImportPreview, Resolution } from '@/features/skill-matrix/skill-matrix-api';

export type ImportKind = 'OPERATION_BULLETIN' | 'SKILL_MATRIX';
export type ImportStatus = 'NEEDS_DECISIONS' | 'READY' | 'COMMITTED' | 'DISCARDED';
export type Decision = 'value' | 'blank' | 'skip' | 'fix' | 'remove' | 'keep';
export type Category = 'SEWING' | 'HELPER' | 'QC' | 'FINISHING';

export interface Issue {
  id: string;
  kind: 'NO_OP_NO' | 'DUP_OP_NO' | 'UNKNOWN_MACHINE' | 'NO_SMV' | 'MISSING_IN_SHEET' | 'PICK_LINE' | 'NO_HEADCOUNT';
  severity: 'error' | 'warning';
  where: string;
  text: string;
  options: Decision[];
  decision: Decision | null;
  value?: string | null;
}

export interface ImportListItem {
  id: number;
  kind: ImportKind;
  status: ImportStatus;
  fileName: string;
  label: string | null;
  rows: number;
  errors: number;
  warnings: number;
  createdAt: string;
  committedAt: string | null;
  createdBy: string;
}

export interface BulletinRow {
  rowNo: number;
  seq: number | null;
  opNo: string | null;
  name: string;
  category: Category;
  section: string | null;
  machineText: string;
  machineCode: string | null;
  machine: { id: number; code: string } | null;
  smv: number | null;
  action: 'create' | 'update' | 'same' | 'skip' | 'pending';
  changes: string[];
  workAid?: string | null;
  /** OBD figures. Missing on imports checked before they existed. */
  inLineSmv?: boolean;
  reqEmployees?: number | null;
  reqMachines?: number | null;
  target100?: number | null;
  manLevel?: number | null;
  balanceLevel?: number | null;
}

export interface BulletinObd {
  operators: number | null;
  helpers: number | null;
  /** Where the headcount came from: typed on the page, the OB GSD "MO + HLP" cells, or the style as saved. */
  source: 'typed' | 'sheet' | 'style' | null;
  sheetHeadcount: { operators: number | null; helpers: number | null } | null;
  lineSmv: number;
  pitch: number | null;
  reqEmployees: number;
  reqMachines: number;
}

export interface BulletinSummary {
  label: string;
  sheet: string;
  style: { code: string; product: string | null; buyer: string | null; exists: boolean };
  rows: number;
  errors: number;
  warnings: number;
  counts: { create: number; update: number; same: number; skip: number; pending: number; remove: number; noMachine: number; sewingSmv: number };
  obd?: BulletinObd;
  notes: string[];
  preview: BulletinRow[];
}

export interface SkillSummary {
  label: string;
  line?: { id: number; code: string; name: string };
  rows: number;
  errors: number;
  warnings: number;
  notes: string[];
  preview: ImportPreview | null;
}

export interface ImportDetail extends ImportListItem {
  summary: BulletinSummary | SkillSummary;
  issues: Issue[];
  options: { lineId?: number | null; columnMap?: Record<string, Resolution>; operators?: number | null; helpers?: number | null };
  result: Record<string, number | string | boolean> | null;
}

export const importKeys = {
  all: ['imports'] as const,
  list: () => [...importKeys.all, 'list'] as const,
  detail: (id: number) => [...importKeys.all, 'detail', id] as const,
};

const unwrap = <T,>(r: { data: T }) => r.data;

export const importsApi = {
  list: () => api.get<{ data: ImportListItem[]; needsDecisions: number }>('/imports'),
  get: (id: number) => api.get<{ data: ImportDetail }>(`/imports/${id}`).then(unwrap),
  upload: (file: File) => api.upload<{ data: ImportDetail }>(`/imports${qs({ fileName: file.name })}`, file).then(unwrap),
  update: (id: number, body: { decisions?: Record<string, { decision: Decision | null; value?: string | null }>; options?: ImportDetail['options'] }) =>
    api.put<{ data: ImportDetail }>(`/imports/${id}`, body).then(unwrap),
  recheck: (id: number) => api.post<{ data: ImportDetail }>(`/imports/${id}/recheck`).then(unwrap),
  commit: (id: number) => api.post<{ data: ImportDetail }>(`/imports/${id}/commit`).then(unwrap),
  discard: (id: number) => api.del<void>(`/imports/${id}`),
};

export function useImports(enabled = true) {
  return useQuery({ queryKey: importKeys.list(), queryFn: importsApi.list, staleTime: 30_000, enabled });
}

export function useImport(id: number | null) {
  return useQuery({ queryKey: importKeys.detail(id ?? 0), queryFn: () => importsApi.get(id!), enabled: id != null });
}

/** Every change returns the new detail: cache it and refresh the list (status, counts). */
export function useImportMutation<V>(fn: (v: V) => Promise<ImportDetail>, opts: { invalidateMaster?: boolean } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (d) => {
      qc.setQueryData(importKeys.detail(d.id), d);
      await qc.invalidateQueries({ queryKey: importKeys.list() });
      if (opts.invalidateMaster) await qc.invalidateQueries({ queryKey: masterKeys.all });
    },
  });
}
