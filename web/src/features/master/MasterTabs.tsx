import { NavLink } from 'react-router-dom';
import clsx from 'clsx';
import { useCan } from '@/features/auth/auth-api';
import { useMasterCounts } from './master-api';
import { MASTER_NAV, masterPath } from './nav';

export function MasterTabs({ active }: { active: string }) {
  const counts = useMasterCounts().data;
  const can = useCan();
  return (
    <nav className="mb-5 flex gap-1 overflow-x-auto border-b border-slate-200 scroll-thin" aria-label="Master data">
      {MASTER_NAV.filter((m) => can(m.resource)).map(({ resource, title, icon: Icon }) => (
        <NavLink
          key={resource}
          to={masterPath(resource)}
          className={clsx(
            'flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm',
            resource === active ? 'border-brand-600 font-semibold text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800',
          )}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden />
          {title}
          {counts?.[resource] != null && <span className="rounded-full bg-slate-100 px-1.5 text-[10px] font-semibold text-slate-500">{counts[resource]}</span>}
        </NavLink>
      ))}
    </nav>
  );
}
