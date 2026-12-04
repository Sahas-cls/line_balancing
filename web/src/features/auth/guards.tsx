import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { EmptyState, Spinner } from '@/components/ui';
import { useCan, useMe } from './auth-api';

function FullPageSpinner() {
  return (
    <div className="grid min-h-screen place-items-center">
      <Spinner className="h-6 w-6" />
    </div>
  );
}

/** Renders the app only for a signed-in user; otherwise goes to /login and comes back afterwards. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const me = useMe();
  const location = useLocation();
  if (me.isPending) return <FullPageSpinner />;
  if (!me.data) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return children;
}

/** Sign-in and registration pages: a signed-in user is sent on into the app. */
export function GuestOnly({ children }: { children: ReactNode }) {
  const me = useMe();
  const location = useLocation();
  if (me.isPending) return <FullPageSpinner />;
  if (me.data) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from && from !== '/login' && from !== '/register' ? from : '/'} replace />;
  }
  return children;
}

/** Inside the app: shows the page only when the user may view it (`page`), or is an admin (`page` = 'admin'). */
export function RequirePage({ page, children }: { page: string; children: ReactNode }) {
  const me = useMe();
  const can = useCan();
  const allowed = page === 'admin' ? me.data?.role === 'ADMIN' : can(page);
  if (allowed) return children;
  return (
    <div className="card">
      <EmptyState title="No access" body="You do not have access to this page. Ask an administrator to grant it on the User access screen." />
    </div>
  );
}
