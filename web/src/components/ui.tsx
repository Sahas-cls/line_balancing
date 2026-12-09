/** Small presentational pieces with the prototype's look (badge, KPI card, page header, empty state). */
import type { ReactNode } from 'react';
import { Sparkles } from 'lucide-react';
import clsx from 'clsx';
import { AnimatedValue } from './motion';

export { AnimatedValue, Skeleton, PageSkeleton, useCountUp } from './motion';

const TONES = {
  slate: 'bg-slate-100 text-slate-700',
  green: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
  amber: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200',
  red: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200',
  brand: 'bg-brand-50 text-brand-700 ring-1 ring-brand-200',
  violet: 'bg-lavender-100 text-violet-700 ring-1 ring-lavender-200',
} as const;
export type Tone = keyof typeof TONES;

export function Badge({ tone = 'slate', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={clsx('chip', TONES[tone])}>{children}</span>;
}

export const ActiveBadge = ({ active }: { active: boolean }) =>
  active ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>;

export function Kpi({ label, value, sub }: { label: ReactNode; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="card card-hover rise-in p-4">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
        <AnimatedValue value={value} />
      </div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="rise-in mb-6">
      {eyebrow && <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-brand-600">{eyebrow}</div>}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
          {description && <p className="mt-1 max-w-2xl text-sm text-slate-500">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: ReactNode; action?: ReactNode }) {
  return (
    <div className="fade-in flex flex-col items-center justify-center px-6 py-12 text-center">
      <span className="pop grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-brand-50 to-lavender-100 ring-1 ring-brand-100">
        <Sparkles className="h-7 w-7 animate-pulse text-brand-500" aria-hidden />
      </span>
      <h3 className="mt-3 text-sm font-semibold text-slate-800">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-slate-500">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      className={clsx('inline-block h-4 w-4 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600', className)}
      role="status"
      aria-label="Loading"
    />
  );
}
