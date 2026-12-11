import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useIsFetching, useIsMutating } from '@tanstack/react-query';
import { ClipboardCheck, FileSpreadsheet, LayoutDashboard, ListOrdered, LogOut, Menu, Scale, ShieldCheck, SlidersHorizontal, X, Zap, type LucideIcon } from 'lucide-react';
import clsx from 'clsx';
import { MASTER_NAV, masterPath } from '@/features/master/nav';
import { useCan, useLogout, useMe } from '@/features/auth/auth-api';
import { useImports } from '@/features/imports/imports-api';
import { Badge } from '@/components/ui';
import { useToast } from '@/components/toast';
import { errorMessage } from '@/lib/api';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Not built yet: shown greyed out so the menu already has its final shape. */
  soon?: boolean;
  /** Shows an amber count when it is above zero. */
  badge?: 'imports';
  /** Permission page key the user needs to view; 'admin' = ADMIN users only. Unset = everyone. */
  page?: string;
}

const NAV: [string, NavItem[]][] = [
  ['Master setup', MASTER_NAV.map((m) => ({ to: masterPath(m.resource), label: m.title, icon: m.icon, page: m.resource }))],
  ['Plan', [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, soon: true },
    { to: '/balance', label: 'Line balancing', icon: Scale, page: 'line-balancing' },
    { to: '/assessments', label: 'Skill assessments', icon: ClipboardCheck, page: 'skill-assessment' },
  ]],
  ['Data', [
    { to: '/capacity', label: 'Machine capacity', icon: Zap, page: 'machine-capacity' },
    { to: '/sequence', label: 'Operation sequence', icon: ListOrdered, page: 'sequence' },
    { to: '/imports', label: 'Excel imports', icon: FileSpreadsheet, badge: 'imports', page: 'imports' },
  ]],
  ['Admin', [
    { to: '/settings', label: 'Factory settings', icon: SlidersHorizontal, page: 'settings' },
    { to: '/users', label: 'User access', icon: ShieldCheck, page: 'admin' },
  ]],
];

const TITLES = Object.fromEntries(NAV.flatMap(([group, items]) => items.map((i) => [i.to, { group, label: i.label }])));

export function AppShell() {
  const [mobileNav, setMobileNav] = useState(false);
  const { pathname } = useLocation();
  const here = TITLES[pathname];
  const can = useCan();
  const isAdmin = useMe().data?.role === 'ADMIN';
  const allowed = (i: NavItem) => !i.page || (i.page === 'admin' ? isAdmin : can(i.page));
  const nav = NAV.map(([group, items]) => [group, items.filter(allowed)] as const).filter(([, items]) => items.length);
  const imports = useImports(can('imports'));
  const badges = { imports: imports.data?.needsDecisions ?? 0 };

  useEffect(() => setMobileNav(false), [pathname]);
  useEffect(() => {
    document.title = here ? `${here.label} · LineIQ` : 'LineIQ';
  }, [here]);

  return (
    <div className="flex min-h-screen">
      <aside
        className={clsx(
          'w-60 shrink-0 flex-col bg-slate-950 bg-gradient-to-b from-slate-950 via-slate-950 to-indigo-950/60 lg:sticky lg:top-0 lg:flex lg:h-screen',
          mobileNav ? 'drawer-in fixed inset-y-0 left-0 z-50 flex shadow-2xl' : 'hidden',
        )}
      >
        <div className="flex items-center gap-2.5 px-5 py-5">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-violet-500 text-white shadow-lg shadow-brand-600/30 transition-transform duration-300 hover:rotate-6 hover:scale-110">
            <Scale className="h-4 w-4" aria-hidden />
          </div>
          <div>
            <div className="text-sm font-semibold text-white">LineIQ</div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Line balancing</div>
          </div>
          <button className="btn-ghost btn-sm ml-auto text-slate-400 hover:bg-white/10 lg:hidden" onClick={() => setMobileNav(false)} aria-label="Close menu">
            <X className="h-4 w-4" />
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto px-3" aria-label="Main">
          {nav.map(([group, items]) => (
            <div key={group} className="mb-4">
              <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{group}</div>
              {items.map(({ to, label, icon: Icon, soon, badge }) =>
                soon ? (
                  <span key={to} className="flex cursor-not-allowed items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-600" aria-disabled="true">
                    <Icon className="h-4 w-4" aria-hidden />
                    <span>{label}</span>
                    <span className="ml-auto rounded-full bg-white/5 px-1.5 text-[10px] font-semibold text-slate-500">Soon</span>
                  </span>
                ) : (
                  <NavLink
                    key={to}
                    to={to}
                    className={({ isActive }) =>
                      clsx(
                        'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors duration-200',
                        isActive ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {/* Accent bar on the current page. */}
                        <span
                          className={clsx(
                            'absolute left-0 top-1/2 w-[3px] -translate-y-1/2 rounded-r-full bg-gradient-to-b from-brand-400 to-violet-400 transition-all duration-300',
                            isActive ? 'h-5 opacity-100' : 'h-0 opacity-0',
                          )}
                          aria-hidden
                        />
                        <Icon className={clsx('h-4 w-4 transition-transform duration-200 group-hover:scale-110', isActive && 'text-brand-300')} aria-hidden />
                        <span className="transition-transform duration-200 group-hover:translate-x-0.5">{label}</span>
                        {badge && badges[badge] > 0 && (
                          <span className="pop ml-auto rounded-full bg-amber-400/20 px-1.5 text-[10px] font-semibold text-amber-300" title={`${badges[badge]} waiting for decisions`}>
                            {badges[badge]}
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
                ),
              )}
            </div>
          ))}
        </nav>
        <div className="border-t border-white/5 px-5 py-3 text-[11px] text-slate-500">Version {__APP_VERSION__}</div>
      </aside>
      {mobileNav && <div className="overlay-in fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-[2px] lg:hidden" onClick={() => setMobileNav(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:px-8">
          <TopProgress />
          <button className="btn-ghost btn-sm lg:hidden" onClick={() => setMobileNav(true)} aria-label="Open menu">
            <Menu className="h-4 w-4" />
          </button>
          {here && (
            <div key={pathname} className="fade-in text-sm text-slate-500">
              {here.group} <span className="mx-1 text-slate-300">/</span> <span className="font-medium text-slate-900">{here.label}</span>
            </div>
          )}
          <UserMenu />
        </header>
        <main className="mx-auto w-full max-w-[1500px] flex-1 px-4 py-6 lg:px-8">
          {/* Each page arrives with a short rise; the key restarts it on navigation. */}
          <div key={pathname} className="page-enter">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}

/** A thin bar under the header while anything loads or saves. It waits a moment so quick requests do not flash it. */
function TopProgress() {
  const busy = useIsFetching() + useIsMutating() > 0;
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!busy) return void setShow(false);
    const t = setTimeout(() => setShow(true), 180);
    return () => clearTimeout(t);
  }, [busy]);
  return (
    <div className={clsx('pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden transition-opacity duration-300', show ? 'opacity-100' : 'opacity-0')} aria-hidden>
      <div className="top-progress h-full w-1/2 rounded-full bg-gradient-to-r from-brand-400 via-violet-500 to-brand-400" />
    </div>
  );
}

function UserMenu() {
  const { data: user } = useMe();
  const logout = useLogout();
  const toast = useToast();
  const navigate = useNavigate();
  if (!user) return null;

  return (
    <div className="ml-auto flex items-center gap-3">
      <div className="hidden text-right sm:block">
        <div className="flex items-center justify-end gap-2 text-sm font-medium text-slate-900">
          {user.username}
          {user.role === 'ADMIN' && <Badge tone="violet">Admin</Badge>}
        </div>
        {user.factory && <div className="text-[11px] text-slate-500">{user.factory.name}</div>}
      </div>
      <div className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-brand-500 to-violet-500 text-xs font-semibold uppercase text-white ring-2 ring-white transition-transform duration-200 hover:scale-110" aria-hidden>
        {user.username.slice(0, 2)}
      </div>
      <button
        className="btn-ghost btn-sm"
        onClick={() =>
          logout.mutate(undefined, {
            onError: (e) => toast(errorMessage(e), { tone: 'error' }),
            onSettled: () => navigate('/login', { replace: true }),
          })
        }
        disabled={logout.isPending}
        title="Sign out"
      >
        <LogOut className="h-4 w-4" aria-hidden />
        <span className="hidden md:inline">Sign out</span>
      </button>
    </div>
  );
}
