import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useIsFetching, useIsMutating } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronsLeft,
  ClipboardCheck,
  FileSpreadsheet,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Scale,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import clsx from 'clsx';
import { MASTER_NAV, masterPath } from '@/features/master/nav';
import { useCan, useLogout, useMe } from '@/features/auth/auth-api';
import { useImports } from '@/features/imports/imports-api';
import { Badge } from '@/components/ui';
import { useToast } from '@/components/toast';
import { errorMessage } from '@/lib/api';
import { useTheme, type ThemeChoice } from '@/lib/theme';
import { CommandPalette, type PaletteItem } from './CommandPalette';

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

const SIDEBAR_KEY = 'lineiq.sidebar';
const readCollapsed = () => {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === 'collapsed';
  } catch {
    return false;
  }
};

export function AppShell() {
  const [mobileNav, setMobileNav] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [palette, setPalette] = useState(false);
  const { pathname } = useLocation();
  const here = TITLES[pathname] ?? (pathname.startsWith('/sequence/') ? TITLES['/sequence'] : undefined);
  const can = useCan();
  const isAdmin = useMe().data?.role === 'ADMIN';
  const allowed = (i: NavItem) => !i.page || (i.page === 'admin' ? isAdmin : can(i.page));
  const nav = NAV.map(([group, items]) => [group, items.filter(allowed)] as const).filter(([, items]) => items.length);
  const imports = useImports(can('imports'));
  const badges = { imports: imports.data?.needsDecisions ?? 0 };
  const { setTheme, dark } = useTheme();
  const logout = useSignOut();

  // The sidebar width is a CSS variable, so fixed bars elsewhere (factory settings) can line up with it.
  useEffect(() => {
    document.documentElement.classList.toggle('sidebar-collapsed', collapsed);
    try {
      if (collapsed) localStorage.setItem(SIDEBAR_KEY, 'collapsed');
      else localStorage.removeItem(SIDEBAR_KEY);
    } catch {
      /* not remembered */
    }
  }, [collapsed]);

  useEffect(() => setMobileNav(false), [pathname]);
  useEffect(() => {
    document.title = here ? `${here.label} · LineIQ` : 'LineIQ';
  }, [here]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const paletteItems: PaletteItem[] = [
      ...nav.flatMap(([group, items]) => items.filter((i) => !i.soon).map((i) => ({ id: i.to, label: i.label, group, icon: i.icon, to: i.to }))),
      { id: 'theme', label: dark ? 'Switch to light theme' : 'Switch to dark theme', group: 'Actions', icon: dark ? Sun : Moon, run: () => setTheme(dark ? 'light' : 'dark') },
      { id: 'sidebar', label: collapsed ? 'Expand sidebar' : 'Collapse sidebar', group: 'Actions', icon: ChevronsLeft, run: () => setCollapsed((c) => !c), hint: 'Ctrl B' },
      { id: 'signout', label: 'Sign out', group: 'Actions', icon: LogOut, run: logout.run },
  ];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setCollapsed((c) => !c);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const mini = collapsed && !mobileNav;

  return (
    <div className="flex min-h-screen">
      <aside
        className={clsx(
          'shrink-0 flex-col overflow-hidden border-r border-white/5 bg-ink-950 text-ink-300 transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] lg:sticky lg:top-0 lg:flex lg:h-screen',
          mini ? 'w-[4.5rem]' : 'w-64',
          mobileNav ? 'drawer-in fixed inset-y-0 left-0 z-50 flex shadow-2xl' : 'hidden',
        )}
      >
        {/* Glows inside the sidebar. */}
        <div className="pointer-events-none absolute -left-20 top-24 h-64 w-64 rounded-full bg-brand-600/20 blur-3xl" aria-hidden />
        <div className="pointer-events-none absolute -bottom-24 -right-20 h-64 w-64 rounded-full bg-violet-600/15 blur-3xl" aria-hidden />

        <div className={clsx('relative flex h-16 items-center gap-3', mini ? 'justify-center px-0' : 'px-5')}>
          <Logo />
          {!mini && (
            <div className="fade-in min-w-0">
              <div className="text-[15px] font-bold tracking-tight text-white">
                Line<span className="bg-gradient-to-r from-[#a5b4fc] to-[#c4b5fd] bg-clip-text text-transparent">IQ</span>
              </div>
              <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-500">Line balancing</div>
            </div>
          )}
          <button className="btn-ghost btn-sm ml-auto text-ink-400 hover:bg-white/10 hover:text-white lg:hidden" onClick={() => setMobileNav(false)} aria-label="Close menu">
            <X className="h-4 w-4" />
          </button>
        </div>

        {!mini && (
          <div className="relative px-3 pb-2">
            <button
              onClick={() => setPalette(true)}
              className="group flex w-full items-center gap-2 rounded-xl border border-white/5 bg-white/[0.04] px-3 py-2 text-left text-xs text-ink-400 transition-colors hover:border-white/10 hover:bg-white/[0.07] hover:text-ink-200"
            >
              <Search className="h-3.5 w-3.5" aria-hidden />
              Jump to…
              <span className="ml-auto rounded border border-white/10 px-1.5 font-mono text-[10px] text-ink-500 group-hover:text-ink-300">Ctrl K</span>
            </button>
          </div>
        )}

        <nav className="scroll-dark relative flex-1 overflow-y-auto overflow-x-hidden px-3 pb-4 pt-1" aria-label="Main">
          {nav.map(([group, items]) => (
            <div key={group} className="mb-3">
              {mini ? (
                <div className="mx-auto my-2 h-px w-6 bg-white/10" aria-hidden />
              ) : (
                <div className="px-3 pb-1.5 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-500">{group}</div>
              )}
              {items.map(({ to, label, icon: Icon, soon, badge }) =>
                soon ? (
                  <span
                    key={to}
                    className={clsx('group/nav relative flex cursor-not-allowed items-center gap-3 rounded-xl py-2 text-sm text-ink-600', mini ? 'justify-center px-0' : 'px-3')}
                    aria-disabled="true"
                  >
                    <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
                    {!mini && <span className="truncate">{label}</span>}
                    {!mini && <span className="ml-auto rounded-full bg-white/5 px-1.5 text-[10px] font-semibold text-ink-500">Soon</span>}
                    {mini && <NavTip label={`${label} · soon`} />}
                  </span>
                ) : (
                  <NavLink
                    key={to}
                    to={to}
                    className={({ isActive }) =>
                      clsx(
                        'group/nav relative mb-0.5 flex items-center gap-3 rounded-xl py-2 text-sm font-medium transition-all duration-200',
                        mini ? 'justify-center px-0' : 'px-3',
                        isActive
                          ? 'bg-gradient-to-r from-brand-500/25 via-brand-500/10 to-transparent text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]'
                          : 'text-ink-400 hover:bg-white/[0.05] hover:text-white',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {/* Accent bar on the current page. */}
                        <span
                          className={clsx(
                            'absolute left-0 top-1/2 w-[3px] -translate-y-1/2 rounded-r-full bg-gradient-to-b from-[#a5b4fc] to-[#a78bfa] shadow-[0_0_12px_rgb(129_140_248/0.9)] transition-all duration-300',
                            isActive ? 'h-5 opacity-100' : 'h-0 opacity-0',
                          )}
                          aria-hidden
                        />
                        <Icon
                          className={clsx(
                            'h-[18px] w-[18px] shrink-0 transition-all duration-200 group-hover/nav:scale-110',
                            isActive ? 'text-[#a5b4fc] drop-shadow-[0_0_6px_rgb(129_140_248/0.7)]' : 'group-hover/nav:text-[#a5b4fc]',
                          )}
                          aria-hidden
                        />
                        {!mini && <span className="truncate transition-transform duration-200 group-hover/nav:translate-x-0.5">{label}</span>}
                        {badge && badges[badge] > 0 &&
                          (mini ? (
                            <span className="absolute right-3 top-1.5 h-2 w-2 rounded-full bg-amber-400 ring-2 ring-ink-950" aria-label={`${badges[badge]} waiting`} />
                          ) : (
                            <span className="pop ml-auto rounded-full bg-amber-400/15 px-1.5 text-[10px] font-semibold text-[#fcd34d] ring-1 ring-amber-400/30" title={`${badges[badge]} waiting for decisions`}>
                              {badges[badge]}
                            </span>
                          ))}
                        {mini && <NavTip label={label} />}
                      </>
                    )}
                  </NavLink>
                ),
              )}
            </div>
          ))}
        </nav>

        <div className={clsx('relative flex items-center border-t border-white/5 py-3', mini ? 'justify-center px-0' : 'gap-2 px-4')}>
          {!mini && <span className="text-[11px] text-ink-500">v{__APP_VERSION__}</span>}
          <button
            className="ml-auto hidden h-8 w-8 place-items-center rounded-lg text-ink-500 transition-colors hover:bg-white/10 hover:text-white lg:grid"
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? 'Expand sidebar (Ctrl B)' : 'Collapse sidebar (Ctrl B)'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <ChevronsLeft className={clsx('h-4 w-4 transition-transform duration-300', collapsed && 'rotate-180')} />
          </button>
        </div>
      </aside>
      {mobileNav && <div className="overlay-in fixed inset-0 z-40 bg-ink-950/50 backdrop-blur-sm lg:hidden" onClick={() => setMobileNav(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass sticky top-0 z-30 flex h-16 items-center gap-3 border-b px-4 lg:px-8">
          <TopProgress />
          <button className="btn-ghost btn-sm lg:hidden" onClick={() => setMobileNav(true)} aria-label="Open menu">
            <Menu className="h-4 w-4" />
          </button>
          {here && (
            <div key={pathname} className="fade-in flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-slate-400 sm:inline">{here.group}</span>
              <span className="hidden text-slate-300 sm:inline">/</span>
              <span className="truncate font-semibold text-slate-900">{here.label}</span>
            </div>
          )}
          <div className="ml-auto flex items-center gap-2">
            <button
              onClick={() => setPalette(true)}
              className="hidden h-9 w-64 items-center gap-2 rounded-xl border border-slate-200 bg-surface/70 px-3 text-sm text-slate-400 shadow-sm transition-all duration-200 hover:border-brand-300 hover:text-slate-600 hover:shadow-md md:flex"
            >
              <Search className="h-4 w-4" aria-hidden />
              Search or jump to…
              <span className="ml-auto flex gap-0.5">
                <span className="kbd">Ctrl</span>
                <span className="kbd">K</span>
              </span>
            </button>
            <button className="btn-ghost btn-sm md:hidden" onClick={() => setPalette(true)} aria-label="Search">
              <Search className="h-4 w-4" />
            </button>
            <ThemeToggle />
            <UserMenu onSignOut={logout.run} busy={logout.busy} />
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1500px] flex-1 px-4 py-6 lg:px-8 lg:py-8">
          {/* Each page arrives with a short rise; the key restarts it on navigation. */}
          <div key={pathname} className="page-enter">
            <Outlet />
          </div>
        </main>
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} items={paletteItems} />
    </div>
  );
}

/** The mark: four bars of different heights (a station load chart), gently breathing. */
function Logo() {
  return (
    <div className="group relative grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 shadow-lg shadow-brand-600/40 ring-1 ring-white/20 transition-transform duration-500 hover:rotate-[8deg] hover:scale-110">
      <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden>
        {[
          [5, 9, 0],
          [10, 5, 0.15],
          [15, 11, 0.3],
          [20, 7, 0.45],
        ].map(([x, top, d]) => (
          <line key={x} x1={x} x2={x} y1={19} y2={top} stroke="white" strokeWidth={2.6} strokeLinecap="round" className="bar-grow" style={{ animationDelay: `${d}s` }} />
        ))}
      </svg>
      <span className="absolute inset-0 rounded-xl bg-white/0 transition-colors duration-300 group-hover:bg-white/10" aria-hidden />
    </div>
  );
}

/** Label beside an icon-only sidebar entry. */
function NavTip({ label }: { label: string }) {
  return (
    <span className="pointer-events-none fixed left-[4.75rem] z-[70] -translate-x-1 whitespace-nowrap rounded-lg bg-ink-800 px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-xl ring-1 ring-white/10 transition-all duration-150 group-hover/nav:translate-x-0 group-hover/nav:opacity-100">
      {label}
    </span>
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
      <div className="top-progress h-full w-1/2 rounded-full bg-gradient-to-r from-brand-400 via-violet-500 to-fuchsia-400 shadow-[0_0_10px_rgb(139_92_246/0.8)]" />
    </div>
  );
}

/** Sun ↔ moon, with a small spin as they swap. */
function ThemeToggle() {
  const { dark, setTheme } = useTheme();
  return (
    <button
      className="group relative grid h-9 w-9 place-items-center overflow-hidden rounded-xl border border-slate-200 bg-surface/70 text-slate-500 shadow-sm transition-all duration-200 hover:border-brand-300 hover:text-brand-600 hover:shadow-md"
      onClick={() => setTheme(dark ? 'light' : 'dark')}
      title={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
    >
      <Sun className={clsx('absolute h-4 w-4 transition-all duration-500', dark ? 'rotate-90 scale-0 opacity-0' : 'rotate-0 scale-100 opacity-100')} />
      <Moon className={clsx('absolute h-4 w-4 transition-all duration-500', dark ? 'rotate-0 scale-100 opacity-100' : '-rotate-90 scale-0 opacity-0')} />
    </button>
  );
}

function useSignOut() {
  const logout = useLogout();
  const toast = useToast();
  const navigate = useNavigate();
  return {
    busy: logout.isPending,
    run: () =>
      logout.mutate(undefined, {
        onError: (e) => toast(errorMessage(e), { tone: 'error' }),
        onSettled: () => navigate('/login', { replace: true }),
      }),
  };
}

const THEMES: [ThemeChoice, string, LucideIcon][] = [
  ['light', 'Light', Sun],
  ['dark', 'Dark', Moon],
  ['system', 'Auto', Monitor],
];

function UserMenu({ onSignOut, busy }: { onSignOut: () => void; busy: boolean }) {
  const { data: user } = useMe();
  const { choice, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!user) return null;

  return (
    <div ref={box} className="relative">
      <button
        className={clsx(
          'flex items-center gap-2.5 rounded-xl border py-1 pl-1 pr-2 transition-all duration-200',
          open ? 'border-brand-300 bg-surface shadow-md' : 'border-transparent hover:border-slate-200 hover:bg-surface/70',
        )}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Avatar name={user.username} />
        <div className="hidden text-left sm:block">
          <div className="flex items-center gap-1.5 text-sm font-semibold leading-tight text-slate-900">
            {user.username}
            {user.role === 'ADMIN' && <Badge tone="violet">Admin</Badge>}
          </div>
          {user.factory && <div className="text-[11px] leading-tight text-slate-500">{user.factory.name}</div>}
        </div>
        <ChevronDown className={clsx('h-3.5 w-3.5 text-slate-400 transition-transform duration-200', open && 'rotate-180')} aria-hidden />
      </button>

      {open && (
        <div className="drop-in glass absolute right-0 top-full mt-2 w-64 overflow-hidden rounded-2xl border shadow-2xl ring-1 ring-black/5" role="menu">
          <div className="flex items-center gap-3 border-b border-slate-200/70 p-4">
            <Avatar name={user.username} big />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-slate-900">{user.username}</div>
              <div className="truncate text-xs text-slate-500">{user.factory?.name ?? (user.role === 'ADMIN' ? 'Administrator' : 'No factory')}</div>
            </div>
          </div>
          <div className="p-3">
            <div className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Theme</div>
            <div className="relative grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
              {/* Sliding highlight behind the chosen theme. */}
              <span
                className="absolute inset-y-1 left-1 w-[calc((100%-1rem)/3)] rounded-lg bg-surface shadow-sm ring-1 ring-slate-200 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{ transform: `translateX(calc(${THEMES.findIndex(([k]) => k === choice)} * (100% + 0.25rem)))` }}
                aria-hidden
              />
              {THEMES.map(([key, label, Icon]) => (
                <button
                  key={key}
                  role="menuitemradio"
                  aria-checked={choice === key}
                  onClick={() => setTheme(key)}
                  className={clsx('relative flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-colors', choice === key ? 'text-brand-700' : 'text-slate-500 hover:text-slate-800')}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden />
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="border-t border-slate-200/70 p-2">
            <button
              role="menuitem"
              className="group flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-50"
              onClick={onSignOut}
              disabled={busy}
            >
              <LogOut className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const AVATAR_GRADIENTS = ['from-brand-500 to-violet-500', 'from-sky-500 to-brand-500', 'from-emerald-500 to-teal-500', 'from-amber-500 to-rose-500', 'from-violet-500 to-fuchsia-500'];

function Avatar({ name, big }: { name: string; big?: boolean }) {
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_GRADIENTS.length;
  return (
    <span
      className={clsx(
        'grid shrink-0 place-items-center rounded-full bg-gradient-to-br font-semibold uppercase text-white shadow-md ring-2 ring-surface',
        AVATAR_GRADIENTS[hue],
        big ? 'h-10 w-10 text-sm' : 'h-8 w-8 text-xs',
      )}
      aria-hidden
    >
      {name.slice(0, 2)}
    </span>
  );
}
