import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { masterKeys } from '@/features/master/master-api';

export interface SeqOperation {
  id: number;
  seq: number;
  opNo: string;
  name: string;
  section: string | null;
  category: 'SEWING' | 'HELPER' | 'QC' | 'FINISHING';
  machine: string | null;
  smv: number;
  unplaced: boolean;
}

export interface SequenceData {
  style: { id: number; code: string; product: string | null; buyer: string | null; confirmedAt: string | null; confirmedBy: string | null };
  version: string;
  operations: SeqOperation[];
}

export const sequenceKey = (styleId: number) => ['sequence', styleId] as const;

export const sequencePath = (styleId?: number | string | null) => (styleId ? `/sequence/${styleId}` : '/sequence');

export function useSequence(styleId: number | null) {
  return useQuery({
    queryKey: sequenceKey(styleId ?? 0),
    queryFn: () => api.get<{ data: SequenceData }>(`/sequence/${styleId}`).then((r) => r.data),
    enabled: styleId != null,
    staleTime: 0,
  });
}

export function useSaveSequence(styleId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { ids: number[]; version: string; confirm: boolean }) =>
      api.put<{ data: { moved: number; confirmedAt: string | null; confirmedBy: string | null; version: string } }>(`/sequence/${styleId}`, body).then((r) => r.data),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: sequenceKey(styleId) }), qc.invalidateQueries({ queryKey: masterKeys.all })]);
    },
  });
}
