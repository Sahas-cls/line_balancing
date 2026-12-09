/** Line balancing API (api/src/balancing). Every key starts with 'balancing' so one invalidation refreshes all. */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { BalancingState, Objective, Basis, Search, Plan, RunSettings, Station } from './types';

export interface BalancingLine {
  id: number;
  code: string;
  name: string;
  factory: string;
  style: { id: number; code: string; product: string | null } | null;
  operators: number;
  active: { number: number; metrics: { output?: number } | null } | null;
}

/** BalancingState without the per-run setup the browser keeps. */
export type BalancingContext = Omit<BalancingState, 'setup' | 'present' | 'obSource'>;

export const balancingKeys = {
  all: ['balancing'] as const,
  lines: ['balancing', 'lines'] as const,
  context: (lineId: number) => ['balancing', 'context', lineId] as const,
};

export type Rules = Pick<RunSettings, 'minSkillLevel' | 'maxOpsPerOperator' | 'maxMachineTypesPerOperator' | 'maxOperatorsPerOperation' | 'minShareMinutes'>;

export const balancingApi = {
  lines: () => api.get<{ data: BalancingLine[] }>('/balancing/lines').then((r) => r.data),
  context: (lineId: number) => api.get<{ data: BalancingContext }>(`/balancing/context?lineId=${lineId}`).then((r) => r.data),
  run: (body: { lineId: number; targetDay: number; objective: Objective; basis: Basis; search: Search; present: string[]; rules: Rules }) =>
    api.post<{ data: Plan }>('/balancing/runs', body).then((r) => r.data),
  saveStations: (planId: string, stations: Station[]) =>
    api.put<{ data: Plan; forked: boolean }>(`/balancing/plans/${planId}/stations`, { stations }),
  transition: (planId: string, to: 'SUBMITTED' | 'APPROVED' | 'DRAFT' | 'ACTIVE' | 'ARCHIVED', comment: string) =>
    api.post<{ data: Plan }>(`/balancing/plans/${planId}/transition`, { to, comment }).then((r) => r.data),
  remove: (planId: string) => api.del<unknown>(`/balancing/plans/${planId}`),
  confirmEfficiencies: (factoryId: number) => api.post<unknown>(`/settings/${factoryId}/confirm`, { confirm: true }),
  /** The IE workbook (OBD, Summary, Layout) for a plan. */
  exportUrl: (planId: string) => `/api/balancing/plans/${planId}/export.xlsx`,
};

export function useBalancingLines() {
  return useQuery({ queryKey: balancingKeys.lines, queryFn: balancingApi.lines, staleTime: 30_000 });
}

export function useBalancingContext(lineId: number | null) {
  return useQuery({
    queryKey: balancingKeys.context(lineId ?? 0),
    queryFn: () => balancingApi.context(lineId!),
    enabled: !!lineId,
    staleTime: 10_000,
  });
}
