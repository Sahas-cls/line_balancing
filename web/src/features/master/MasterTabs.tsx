import { NavLink } from 'react-router-dom';
import clsx from 'clsx';
import { useCan } from '@/features/auth/auth-api';
import { useMasterCounts } from './master-api';
import { MASTER_NAV, masterPath } from './nav';

/** Pill tabs across every master page, with the record count of each. */
export function MasterTabs({ active }: { active: string }) {
  const counts = useMasterCounts().data;
  const can = useCan();
  return (
    <nav className="rise-in mb-5 flex gap-1 overflow-x-auto rounded-2xl border border-slate-200/70 bg-surface/60 p-1 shadow-sm backdrop-blur scroll-thin" aria-label="Master data">
      {MASTER_NAV.filter((m) => can(m.resource)).map(({ resource, title, icon: Icon }) => {
        const on = resource === active;
        return (
          <NavLink
            key={resource}
            to={masterPath(resource)}
            className={clsx(
              'group flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-sm transition-all duration-200',
              on
                ? 'bg-gradient-to-br from-brand-500 to-violet-600 font-semibold text-white shadow-md shadow-brand-600/30'
                : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800',
            )}
          >
            <Icon className={clsx('h-3.5 w-3.5 transition-transform duration-200', !on && 'group-hover:-rotate-6 group-hover:scale-110')} aria-hidden />
            {title}
            {counts?.[resource] != null && (
              <span className={clsx('rounded-full px-1.5 text-[10px] font-semibold tabular-nums', on ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500 group-hover:bg-surface')}>
                {counts[resource]}
              </span>
            )}
          </NavLink>
        );
      })}
    </nav>
  );
}
