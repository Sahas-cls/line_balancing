import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';

export interface AuthUser {
  id: number;
  username: string;
  /** Null only for accounts made before email sign-in. */
  email: string | null;
  role: 'ADMIN' | 'USER';
  lastLoginAt: string | null;
  factory: { id: number; code: string; name: string } | null;
  /** page key → allowed actions. Empty for ADMIN users, who may do everything. */
  permissions: Record<string, PermissionSet>;
}

export type Action = 'view' | 'add' | 'edit' | 'delete';
export type PermissionSet = Record<Action, boolean>;

export interface FactoryOption {
  id: number;
  code: string;
  name: string;
}

export const ME_KEY = ['auth', 'me'] as const;

/** The signed-in user, or null when nobody is signed in. */
export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async () => {
      try {
        return (await api.get<{ user: AuthUser }>('/auth/me')).user;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 5 * 60_000,
  });
}

/** Called for any 401 from the API: forget the user, so the route guard sends them to the sign-in page. */
/** `can(page, action)` for the signed-in user. The API enforces the same rules; this only hides what it would refuse. */
export function useCan() {
  const { data: user } = useMe();
  return useCallback(
    (page: string, action: Action = 'view') => !!user && (user.role === 'ADMIN' || user.permissions[page]?.[action] === true),
    [user],
  );
}

export function useIsAdmin() {
  return useMe().data?.role === 'ADMIN';
}

export function handleSessionEnded(qc: QueryClient) {
  if (qc.getQueryData(ME_KEY)) qc.setQueryData(ME_KEY, null);
}

export function useRegisterFactories() {
  return useQuery({
    queryKey: ['auth', 'factories'],
    queryFn: () => api.get<{ items: FactoryOption[] }>('/auth/factories').then((r) => r.items),
  });
}

function useSignIn<B>(url: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: B) => api.post<{ user: AuthUser }>(url, body).then((r) => r.user),
    onSuccess: (user) => {
      // Drop anything cached for a previous user before showing the app.
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
      qc.setQueryData(ME_KEY, user);
    },
  });
}

export const useLogin = () => useSignIn<{ email: string; password: string }>('/auth/login');
export const useRegister = () => useSignIn<{ username: string; email: string; password: string; factoryId?: number }>('/auth/register');

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<void>('/auth/logout'),
    onSettled: async () => {
      // Set "nobody signed in" on the existing query first: the route guard is subscribed to it and
      // redirects to /login. (qc.clear() before this would leave the guard watching a removed query.)
      await qc.cancelQueries();
      qc.setQueryData(ME_KEY, null);
      // Then drop the previous user's data.
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
    },
  });
}
