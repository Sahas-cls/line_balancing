import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/layout/AppShell';
import { EmptyState } from '@/components/ui';
import { MASTER_PAGES } from '@/features/master/registry';
import { masterPath } from '@/features/master/nav';

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to={masterPath('factories')} replace />} />
        {MASTER_PAGES.map(({ resource, Component }) => (
          <Route key={resource} path={masterPath(resource)} element={<Component />} />
        ))}
        <Route
          path="*"
          element={
            <div className="card">
              <EmptyState
                title="Page not found"
                body="This page does not exist yet."
                action={<Link className="btn-primary" to={masterPath('factories')}>Go to Master setup</Link>}
              />
            </div>
          }
        />
      </Route>
    </Routes>
  );
}
