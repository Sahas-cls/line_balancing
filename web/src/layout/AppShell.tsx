import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { FileSpreadsheet, LayoutDashboard, Menu, Scale, SlidersHorizontal, X, Zap, type LucideIcon } from 'lucide-react';
import clsx from 'clsx';
import { MASTER_NAV, masterPath } from '@/features/master/nav';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Not built yet: shown greyed out so the menu already has its final shape. */
  soon?: boolean;
}

const NAV: [string, NavItem[]][] = [
  ['Master setup', MASTER_NAV.map((m) => ({ to: masterPath(m.resource), label: m.title, icon: m.icon }))],
  ['Plan', [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, soon: true },
    { to: '/balance', label: 'Line balancing', icon: Scale, soon: true },
  ]],
  ['Data', [
    { to: '/capacity', label: 'Machine capacity', icon: Zap, soon: true },
    { to: '/imports', label: 'Excel imports', icon: FileSpreadsheet, soon: true },
  ]],
  ['Admin', [{ to: '/settings', label: 'Factory settings', icon: SlidersHorizontal, soon: true }]],
];

const TITLES = Object.fromEntries(NAV.flatMap(([group, items]) => items.map((i) => [i.to, { group, label: i.label }])));

export function AppShell() {
  const [mobileNav, setMobileNav] = useState(false);
  const { pathname } = useLocation();
  const here = TITLES[pathname];

  useEffect(() => setMobileNav(false), [pathname]);
  useEffect(() => {
    document.title = here ? `${here.label} · LineIQ` : 'LineIQ';
  }, [here]);

  return (
    <div className="flex min-h-screen">
      <aside
        className={clsx(
          'w-60 shrink-0 flex-col bg-slate-950 lg:sticky lg:top-0 lg:flex lg:h-screen',
          mobileNav ? 'fixed inset-y-0 left-0 z-50 flex' : 'hidden',
        )}
      >
        <div className="flex items-center gap-2.5 px-5 py-5">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-violet-500 text-white">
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
          {NAV.map(([group, items]) => (
            <div key={group} className="mb-4">
              <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{group}</div>
              {items.map(({ to, label, icon: Icon, soon }) =>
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
                      clsx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition', isActive ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white')
                    }
                  >
                    <Icon className="h-4 w-4" aria-hidden />
                    <span>{label}</span>
                  </NavLink>
                ),
              )}
            </div>
          ))}
        </nav>
      </aside>
      {mobileNav && <div className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden" onClick={() => setMobileNav(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:px-8">
          <button className="btn-ghost btn-sm lg:hidden" onClick={() => setMobileNav(true)} aria-label="Open menu">
            <Menu className="h-4 w-4" />
          </button>
          {here && (
            <div className="text-sm text-slate-500">
              {here.group} <span className="mx-1 text-slate-300">/</span> <span className="font-medium text-slate-900">{here.label}</span>
            </div>
          )}
        </header>
        <main className="mx-auto w-full max-w-[1500px] flex-1 px-4 py-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
