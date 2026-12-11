import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '@/lib/api';

export type AssessmentStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';
export type AssessmentType = 'INITIAL' | 'REASSESSMENT' | 'TRAINEE';

export interface AssessmentListItem {
  id: number;
  code: string;
  status: AssessmentStatus;
  type: AssessmentType;
  smv: number;
  readingCount: number;
  avgSeconds: number | null;
  performance: number | null;
  previousLevel: number | null;
  proposedLevel: number;
  assessedAt: string;
  submittedAt: string | null;
  reviewedAt: string | null;
  operator: { id: number; epf: string; name: string; callingName: string };
  operation: { id: number; opNo: string; name: string };
  style: { id: number; code: string };
  line: { id: number; code: string; name: string } | null;
  assessedBy: { id: number; username: string };
  reviewedBy: { id: number; username: string } | null;
}

export interface AssessmentDetail extends AssessmentListItem {
  remarks: string | null;
  rejectReason: string | null;
  minSeconds: number | null;
  maxSeconds: number | null;
  standardSeconds: number;
  operation: { id: number; opNo: string; name: string; section: string | null; machineType: { code: string; name: string } | null };
  settings: { id: number; version: number; cutoffs: [number, number, number, number] };
  readings: { seq: number; seconds: number; excluded: boolean }[];
  comments: { id: number; text: string; createdAt: string; user: { id: number; username: string } }[];
  actions: { approve: boolean; edit: boolean; comment: boolean };
}

export interface ListParams {
  status?: AssessmentStatus | '';
  q?: string;
  page: number;
  pageSize: number;
}

interface ListResponse {
  data: AssessmentListItem[];
  meta: { page: number; pageSize: number; total: number; pageCount: number; counts: Record<string, number> };
}

const keys = {
  all: ['skill-assessment'] as const,
  list: (p: ListParams) => ['skill-assessment', 'list', p] as const,
  one: (id: number) => ['skill-assessment', 'one', id] as const,
};

const base = '/skill-assessment/assessments';

export function useAssessments(p: ListParams) {
  return useQuery({
    queryKey: keys.list(p),
    queryFn: () => api.get<ListResponse>(`${base}${qs({ status: p.status, q: p.q, page: p.page, pageSize: p.pageSize })}`),
    placeholderData: keepPreviousData,
  });
}

export function useAssessment(id: number | null) {
  return useQuery({
    queryKey: keys.one(id ?? 0),
    queryFn: () => api.get<{ data: AssessmentDetail }>(`${base}/${id}`).then((r) => r.data),
    enabled: id != null,
  });
}

/** Approve, reject or comment; refreshes the list and the open report. */
export function useAssessmentAction(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { kind: 'approve'; comment?: string } | { kind: 'reject'; reason: string } | { kind: 'comment'; text: string }) => {
      const { kind, ...body } = a;
      const path = kind === 'comment' ? 'comments' : kind;
      return api.post<{ data: AssessmentDetail }>(`${base}/${id}/${path}`, body).then((r) => r.data);
    },
    onSuccess: (data) => {
      qc.setQueryData(keys.one(id), data);
      void qc.invalidateQueries({ queryKey: keys.all });
    },
  });
}
