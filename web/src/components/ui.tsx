/** Small presentational pieces shared by every page (badge, KPI card, page header, empty state, spinner). */
import type { ReactNode } from 'react';
import { Sparkles } from 'lucide-react';
import clsx from 'clsx';
import { AnimatedValue } from './motion';

export { AnimatedValue, Skeleton, PageSkeleton, useCountUp } from './motion';

const TONES = {
  slate: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200/70',
  green: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
  amber: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200',
  red: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200',
  brand: 'bg-brand-50 text-brand-700 ring-1 ring-brand-200',
  violet: 'bg-lavender-100 text-violet-700 ring-1 ring-lavender-200',
} as const;
export type Tone = keyof typeof TONES;

const DOTS: Record<Tone, string> = {
  slate: 'bg-slate-400',
  green: 'bg-emerald-500',
  amber: 'bg-amber-500',
  red: 'bg-rose-500',
  brand: 'bg-brand-500',
  violet: 'bg-violet-500',
};

export function Badge({ tone = 'slate', dot, children }: { tone?: Tone; dot?: boolean; children: ReactNode }) {
  return (
    <span className={clsx('chip', TONES[tone])}>
      {dot && <span className={clsx('h-1.5 w-1.5 rounded-full', DOTS[tone])} aria-hidden />}
      {children}
    </span>
  );
}

export const ActiveBadge = ({ active }: { active: boolean }) =>
  active ? (
    <Badge tone="green" dot>
      Active
    </Badge>
  ) : (
    <Badge dot>Inactive</Badge>
  );

export function Kpi({ label, value, sub }: { label: ReactNode; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="card card-hover rise-in group overflow-hidden p-4">
      {/* Accent line that sweeps in on hover. */}
      <span className="absolute inset-x-0 top-0 h-0.5 origin-left scale-x-0 bg-gradient-to-r from-brand-500 via-violet-500 to-fuchsia-500 transition-transform duration-500 group-hover:scale-x-100" aria-hidden />
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
        <AnimatedValue value={value} />
      </div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="rise-in mb-7">
      {eyebrow && (
        <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-brand-700 ring-1 ring-brand-200/70">
          <span className="relative flex h-1.5 w-1.5" aria-hidden>
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-400 opacity-60" />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-brand-500" />
          </span>
          {eyebrow}
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px]">{title}</h1>
          {description && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-500">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: ReactNode; action?: ReactNode }) {
  return (
    <div className="fade-in flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="relative">
        {/* Dashed orbit with a small satellite. */}
        <span className="spin-slow absolute -inset-4 rounded-full border border-dashed border-brand-200" aria-hidden>
          <span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-gradient-to-br from-brand-400 to-violet-500 shadow-glow" />
        </span>
        <span className="pop float relative grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-brand-50 via-surface to-lavender-100 shadow-lift ring-1 ring-brand-100">
          <Sparkles className="h-7 w-7 text-brand-500" aria-hidden />
        </span>
      </div>
      <h3 className="mt-7 text-base font-semibold text-slate-800">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-slate-500">{body}</p>
      {action && <div className="mt-5">{action}</div>}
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
