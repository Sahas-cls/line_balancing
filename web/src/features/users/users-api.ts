import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ME_KEY, type Action, type PermissionSet } from '@/features/auth/auth-api';

export interface PageDef {
  key: string;
  label: string;
  group: string;
  actions: Action[];
}

export interface ManagedUser {
  id: number;
  username: string;
  email: string | null;
  role: 'ADMIN' | 'USER';
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  factory: { id: number; code: string; name: string } | null;
  permissions: Record<string, PermissionSet>;
}

const keys = {
  pages: ['users', 'pages'] as const,
  list: ['users', 'list'] as const,
};

export function usePageDefs() {
  return useQuery({ queryKey: keys.pages, queryFn: () => api.get<{ items: PageDef[] }>('/users/pages').then((r) => r.items), staleTime: Infinity });
}

export function useUsers() {
  return useQuery({ queryKey: keys.list, queryFn: () => api.get<{ items: ManagedUser[] }>('/users').then((r) => r.items) });
}

function useUserMutation<V>(fn: (v: V) => Promise<ManagedUser>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (user) => {
      qc.setQueryData<ManagedUser[]>(keys.list, (list) => list?.map((u) => (u.id === user.id ? user : u)));
      void qc.invalidateQueries({ queryKey: ME_KEY });
    },
  });
}

export const useSavePermissions = (id: number) =>
  useUserMutation((permissions: Record<string, PermissionSet>) =>
    api.put<{ data: ManagedUser }>(`/users/${id}/permissions`, { permissions }).then((r) => r.data),
  );

export const useUpdateUser = (id: number) =>
  useUserMutation((body: { role?: ManagedUser['role']; isActive?: boolean; email?: string }) =>
    api.patch<{ data: ManagedUser }>(`/users/${id}`, body).then((r) => r.data),
  );
