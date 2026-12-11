/** Small pieces shared by the balancing steps. */
import type { ReactNode } from 'react';
import { Info, ShieldCheck } from 'lucide-react';
import clsx from 'clsx';
import { AnimatedValue, Badge, type Tone } from '@/components/ui';
import { fmt } from './format';
import { levelText, SkillBall } from '@/features/skill-matrix/levels';
import type { Plan, PlanStatus, Section } from './types';

export const STATUS: Record<PlanStatus, [string, Tone]> = {
  ACTIVE: ['Active on line', 'green'],
  DRAFT: ['Draft', 'slate'],
  SUBMITTED: ['Waiting for approval', 'amber'],
  APPROVED: ['Approved', 'brand'],
  ARCHIVED: ['Archived', 'slate'],
};

export const STATUS_DOT: Record<PlanStatus, string> = {
  ACTIVE: 'bg-emerald-500',
  SUBMITTED: 'bg-amber-400',
  APPROVED: 'bg-brand-500',
  DRAFT: 'bg-slate-300',
  ARCHIVED: 'bg-slate-200',
};

export const StatusBadge = ({ status }: { status: PlanStatus }) => <Badge tone={STATUS[status][1]}>{STATUS[status][0]}</Badge>;

export function BasisBadge({ plan, estimate }: { plan: Plan; estimate: boolean }) {
  if (estimate)
    return (
      <Badge tone="violet">
        <Info className="h-3 w-3" aria-hidden /> Estimate
      </Badge>
    );
  return (
    <Badge tone="green">
      <ShieldCheck className="h-3 w-3" aria-hidden /> {plan.basis === 'standard' ? '100% standard' : 'Confirmed efficiencies'}
    </Badge>
  );
}

/** Section colours: hex for the SVG chart, class for dots. Sections are free text from the bulletin. */
const PALETTE: [string, string][] = [
  ['#6366f1', 'bg-brand-500'],
  ['#a78bfa', 'bg-violet-400'],
  ['#0ea5e9', 'bg-sky-500'],
  ['#14b8a6', 'bg-teal-500'],
  ['#f59e0b', 'bg-amber-500'],
  ['#ec4899', 'bg-pink-500'],
  ['#84cc16', 'bg-lime-500'],
  ['#64748b', 'bg-slate-500'],
];
const KNOWN: Record<string, number> = { neck: 0, body: 1, assembly: 2, hemming: 3, sewing: 2, helper: 7 };
function slot(section: Section) {
  const k = (section ?? '').trim().toLowerCase();
  if (k in KNOWN) return KNOWN[k]!;
  let h = 0;
  for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return 4 + (h % 3);
}
export const sectionHex = (s: Section) => PALETTE[slot(s)]![0];
export const sectionDot = (s: Section) => PALETTE[slot(s)]![1];

/** Skill level as the skill matrix shows it: the factory's Harvey ball (◔ ◑ ◕ ●). */
export function LevelChip({ level, invalid, size = 'sm' }: { level: number; invalid?: boolean; size?: 'sm' | 'md' }) {
  const px = size === 'sm' ? 16 : 18;
  if (invalid)
    return (
      <span
        className="inline-grid shrink-0 place-items-center rounded-full bg-rose-600 text-[9px] font-bold text-white ring-2 ring-rose-300"
        style={{ width: px, height: px }}
        title="Unreadable skill value"
      >
        !
      </span>
    );
  return (
    <span className="inline-flex shrink-0 align-middle" title={level ? `Skill level ${level} · ${levelText(level)}` : 'No skill'}>
      <SkillBall level={level} size={px} />
    </span>
  );
}

/** ▲ 3.2 / ▼ 1.0 next to a value, green when the change is good. */
export function Delta({ value, base, digits = 1, goodUp = true, suffix = '' }: { value: number; base: number | null | undefined; digits?: number; goodUp?: boolean; suffix?: string }) {
  if (base == null || !Number.isFinite(base) || Math.abs(value - base) < 0.5 * Math.pow(10, -digits)) return null;
  const up = value > base;
  return (
    <span className={clsx('ml-1.5 text-xs font-semibold', up === goodUp ? 'text-emerald-600' : 'text-rose-600')}>
      {up ? '▲' : '▼'} {fmt(Math.abs(value - base), digits)}
      {suffix}
    </span>
  );
}

export function KpiCard({ label, value, sub, extra, tip }: { label: string; value: ReactNode; sub?: ReactNode; extra?: ReactNode; tip?: string }) {
  return (
    <div className="card card-hover p-4" title={tip}>
      <div className="flex items-center gap-1 text-xs font-medium text-slate-500">
        {label}
        {tip && <Info className="h-3 w-3 text-slate-400" aria-hidden />}
      </div>
      <div className="mt-1.5 flex flex-wrap items-baseline text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
        <AnimatedValue value={value} />
        {extra}
      </div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

export function SectionTitle({ title, sub, right }: { title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {sub && <p className="text-xs text-slate-500">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export const initials = (name: string) => name.split(' ').pop()!.slice(0, 2).toUpperCase();
