import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/layout/AppShell';
import { EmptyState } from '@/components/ui';
import { MASTER_PAGES } from '@/features/master/registry';
import { masterPath } from '@/features/master/nav';
import { LoginPage, RegisterPage } from '@/features/auth/AuthPages';
import { GuestOnly, RequireAuth, RequirePage } from '@/features/auth/guards';
import { useCan } from '@/features/auth/auth-api';
import { UserAccessPage } from '@/features/users/UserAccessPage';
import { ImportsPage } from '@/features/imports/ImportsPage';
import { SequencePage } from '@/features/sequence/SequencePage';
import { MachineCapacityPage } from '@/features/machine-capacity/MachineCapacityPage';
import { FactorySettingsPage } from '@/features/settings/FactorySettingsPage';
import { BalancingPage } from '@/features/balancing/BalancingPage';
import { SkillAssessmentPage } from '@/features/skill-assessment/SkillAssessmentPage';

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
      <Route path="/register" element={<GuestOnly><RegisterPage /></GuestOnly>} />
      <Route element={<RequireAuth><AppShell /></RequireAuth>}>
        <Route index element={<Home />} />
        {MASTER_PAGES.map(({ resource, Component }) => (
          <Route key={resource} path={masterPath(resource)} element={<RequirePage page={resource}><Component /></RequirePage>} />
        ))}
        <Route path="/imports" element={<RequirePage page="imports"><ImportsPage /></RequirePage>} />
        <Route path="/capacity" element={<RequirePage page="machine-capacity"><MachineCapacityPage /></RequirePage>} />
        <Route path="/settings" element={<RequirePage page="settings"><FactorySettingsPage /></RequirePage>} />
        <Route path="/sequence" element={<RequirePage page="sequence"><SequencePage /></RequirePage>} />
        <Route path="/sequence/:styleId" element={<RequirePage page="sequence"><SequencePage /></RequirePage>} />
        <Route path="/balance" element={<RequirePage page="line-balancing"><BalancingPage /></RequirePage>} />
        <Route path="/assessments" element={<RequirePage page="skill-assessment"><SkillAssessmentPage /></RequirePage>} />
        <Route path="/users" element={<RequirePage page="admin"><UserAccessPage /></RequirePage>} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

/** The first page the user may open, in menu order. */
const LANDING: [page: string, path: string][] = [
  ...MASTER_PAGES.map((m): [string, string] => [m.resource, masterPath(m.resource)]),
  ['skill-assessment', '/assessments'],
  ['machine-capacity', '/capacity'],
  ['sequence', '/sequence'],
  ['imports', '/imports'],
  ['settings', '/settings'],
];

function Home() {
  const can = useCan();
  const first = LANDING.find(([page]) => can(page));
  if (first) return <Navigate to={first[1]} replace />;
  return (
    <div className="card">
      <EmptyState title="No pages yet" body="Your account does not have access to any page yet. Ask an administrator to grant it." />
    </div>
  );
}

function NotFound() {
  return (
    <div className="card relative overflow-hidden px-6 py-16 text-center">
      <div className="pointer-events-none absolute left-1/2 top-0 h-64 w-[36rem] -translate-x-1/2 rounded-full bg-brand-500/10 blur-3xl" aria-hidden />
      <div className="gradient-pan pop relative bg-gradient-to-r from-brand-500 via-violet-500 to-fuchsia-500 bg-clip-text text-[96px] font-black leading-none tracking-tighter text-transparent sm:text-[140px]">
        404
      </div>
      <h1 className="relative mt-2 text-xl font-bold text-slate-900">This station is empty</h1>
      <p className="relative mx-auto mt-2 max-w-md text-sm text-slate-500">
        The page you are looking for does not exist, or it moved. Press <span className="kbd">Ctrl</span> <span className="kbd">K</span> to jump anywhere.
      </p>
      <div className="relative mt-6 flex justify-center gap-2">
        <button className="btn-secondary" onClick={() => history.back()}>Go back</button>
        <Link className="btn-primary" to="/">Take me home</Link>
      </div>
    </div>
  );
}
