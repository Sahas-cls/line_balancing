/** Step 2: what the plan achieves, where the bottleneck is, why, and how it compares with the other plans. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeftRight, Check, Cpu, Grid3x3, Info, List, Play, Target, Trash2, Users, type LucideIcon } from 'lucide-react';
import clsx from 'clsx';
import { Badge } from '@/components/ui';
import { useToast } from '@/components/toast';
import { Modal } from '@/components/Modal';
import { useBalancing } from '../store';
import { availMinutes, evaluate, explain, isEstimate, OBJECTIVES, operatorById, targetHour, type ExplainIcon, type Issue } from '../engine';
import { fmt, pct } from '../format';
import { BasisBadge, Delta, KpiCard, LevelChip, sectionDot, SectionTitle, StatusBadge } from '../parts';
import { Yamazumi } from '../Yamazumi';
import type { StepProps } from '../BalancingPage';
import type { Plan } from '../types';

const EXPLAIN_ICON: Record<ExplainIcon, LucideIcon> = { target: Target, swap: ArrowLeftRight, users: Users, list: List, cpu: Cpu, info: Info };

export const ISSUE_FIX: Record<Issue['fix'], string | null> = { layout: null, skills: '/master/skill-matrix', machines: '/capacity' };

export function ResultsStep({ plan, goStep, select, openStation, run }: StepProps) {
  const { state } = useBalancing();
  const ev = evaluate(state, plan);
  const active = state.plans.find((p) => p.status === 'ACTIVE') ?? null;
  const base = active && active.id !== plan.id ? active : null;
  const bev = base ? evaluate(state, base) : null;
  const T = targetHour(state);
  const reach = Math.min(1.2, T ? ev.output / T : 0);
  const name = (id: string | null) => operatorById(state, id)?.name ?? '—';
  const hasProposals = state.plans.some((p) => p.source === 'optimiser');
  const vs = base ? <span className="text-slate-400">vs {base.short}</span> : null;
  const [discard, setDiscard] = useState<Plan[] | null>(null);

  return (
    <>
      {plan.status === 'ACTIVE' && !hasProposals && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900">
          <Info className="h-5 w-5 text-brand-600" aria-hidden />
          <span className="flex-1">
            You are looking at the <b>active plan as drawn in the workbook</b>. Run the optimiser to get a proposal and compare.
          </span>
          <button className="btn-primary btn-sm" onClick={run}>
            <Play className="h-3.5 w-3.5" aria-hidden /> Run optimiser
          </button>
        </div>
      )}

      <div className="mb-5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <StatusBadge status={plan.status} />
        <BasisBadge plan={plan} estimate={isEstimate(state, plan)} />
        {plan.objective && <Badge>{OBJECTIVES[plan.objective].label}</Badge>}
        {plan.solve ? (
          <>
            <span>
              {plan.solve.engine ?? 'Optimiser'} · {fmt(plan.solve.ms / 1000, 1)} s · {plan.createdAt}
            </span>
            {plan.solve.status === 'OPTIMAL' && (
              <span title="CP-SAT proved no allocation does better under these rules">
                <Badge tone="green">
                  <Check className="h-3 w-3" aria-hidden /> Proven best
                </Badge>
              </span>
            )}
            {plan.solve.status === 'FEASIBLE' && (
              <span title="Best found within the time limit; a better one may exist">
                <Badge>Best found in time</Badge>
              </span>
            )}
            {plan.solve.status === 'TARGET_NOT_MET' && (
              <Badge tone="amber">
                <AlertTriangle className="h-3 w-3" aria-hidden /> {plan.solve.note}
              </Badge>
            )}
          </>
        ) : (
          <span>{plan.source === 'workbook' ? 'Imported from the workbook layout' : `Edited by hand · ${plan.createdAt}`}</span>
        )}
        {discardable(plan) && (
          <button className="btn-ghost btn-sm ml-auto text-rose-600 hover:bg-rose-50" onClick={() => setDiscard([plan])}>
            <Trash2 className="h-3.5 w-3.5" aria-hidden /> Discard {plan.short}
          </button>
        )}
      </div>

      <div className="stagger mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
        <KpiCard label="Output" value={fmt(ev.output, 1)} sub={<>pcs/h {vs}</>} extra={<Delta value={ev.output} base={bev?.output} />} />
        <KpiCard label="Per day" value={fmt(ev.daily, 0)} sub={`pcs in ${fmt(availMinutes(state) / 60, 1)} h`} extra={<Delta value={ev.daily} base={bev?.daily} digits={0} />} />
        <KpiCard label="Operators" value={ev.N} sub={`pitch ${fmt(ev.pitch, 3)} min`} extra={<Delta value={ev.N} base={bev?.N} digits={0} goodUp={false} />} />
        <KpiCard
          label="Line efficiency"
          value={pct(ev.lineEff)}
          sub="output × SMV ÷ (operators × 60)"
          extra={<Delta value={ev.lineEff * 100} base={bev ? bev.lineEff * 100 : null} suffix=" pt" />}
          tip="How much of the paid operator time produces standard minutes."
        />
        <KpiCard
          label="Balance (LBE)"
          value={pct(ev.lbe)}
          sub="Σ station ÷ (stations × max)"
          extra={<Delta value={ev.lbe * 100} base={bev ? bev.lbe * 100 : null} suffix=" pt" />}
          tip="Line balancing efficiency. Higher = less waiting at non-bottleneck stations."
        />
        <KpiCard
          label="Bottleneck"
          value={ev.bottleneck ? `St. ${ev.bottleneck.pos}` : '—'}
          sub={ev.bottleneck ? `${fmt(ev.maxCycle, 3)} min/pc · ${name(ev.bottleneck.emp)}` : undefined}
        />
      </div>

      <div className="card mb-6 p-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="font-medium text-slate-800">Target attainment</span>
          <span className={clsx('font-semibold', ev.meetsTarget ? 'text-emerald-700' : 'text-rose-700')}>
            {fmt(ev.output, 1)} of {fmt(T, 1)} pcs/h · {pct(T ? ev.output / T : 0)}
          </span>
        </div>
        <div className="relative h-3 overflow-hidden rounded-full bg-slate-100">
          <div className={clsx('h-full rounded-full', ev.meetsTarget ? 'bg-emerald-500' : 'bg-amber-400')} style={{ width: `${(reach / 1.2) * 100}%` }} />
          <div className="absolute inset-y-0 w-0.5 bg-slate-900" style={{ left: `${100 / 1.2}%` }} title="Target" />
        </div>
      </div>

      <section className="card mb-6 p-5">
        <SectionTitle
          title="Station load (yamazumi)"
          sub="Each bar is one operator. The tallest bar is the bottleneck and sets line output."
          right={
            <button className="btn-secondary btn-sm" onClick={() => goStep(3)}>
              <Grid3x3 className="h-3.5 w-3.5" aria-hidden /> Adjust on layout
            </button>
          }
        />
        <Yamazumi ev={ev} onStation={openStation} />
      </section>

      <div className="mb-6 grid gap-6 xl:grid-cols-2">
        <section className="card p-5">
          <SectionTitle title="Why this result" sub="Generated from the solver output — no free text" />
          <ul className="space-y-3">
            {explain(state, plan, ev, base).map((e) => {
              const Icon = EXPLAIN_ICON[e.icon];
              return (
                <li key={e.text} className="flex gap-3 text-sm text-slate-700">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500">
                    <Icon className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  <span className="pt-1">{e.text}</span>
                </li>
              );
            })}
          </ul>
          {ev.issues.length ? (
            <div className="mt-5 border-t border-slate-100 pt-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Issues in this plan</div>
              <ul className="space-y-2">
                {ev.issues.map((i) => (
                  <li key={i.text} className="flex items-start gap-2 text-sm">
                    <span className={clsx('mt-1.5 h-2 w-2 shrink-0 rounded-full', i.sev === 'error' ? 'bg-rose-500' : 'bg-amber-400')} />
                    <span className="flex-1 text-slate-700">{i.text}</span>
                    {ISSUE_FIX[i.fix] ? (
                      <Link className="btn-ghost btn-sm text-brand-700" to={ISSUE_FIX[i.fix]!}>
                        Fix
                      </Link>
                    ) : (
                      <button className="btn-ghost btn-sm text-brand-700" onClick={() => goStep(3)}>
                        Fix
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="mt-5 flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
              <Check className="h-4 w-4" aria-hidden /> No rule violations in this plan.
            </div>
          )}
        </section>

        <section className="card p-5">
          <SectionTitle title="Operation coverage" sub="Who does each operation and with what share" />
          <div className="scroll-thin max-h-[420px] overflow-auto">
            <table className="w-full">
              <thead className="sticky top-0 bg-surface">
                <tr className="border-b border-slate-100">
                  <th className="th">Op</th>
                  <th className="th">Operation</th>
                  <th className="th text-right">SMV</th>
                  <th className="th">Operators (share · level)</th>
                </tr>
              </thead>
              <tbody>
                {ev.coverage.map((c) => (
                  <tr key={c.op.no} className={clsx('border-b border-slate-50', c.share < 0.995 && 'bg-rose-50/60')}>
                    <td className="td font-mono text-xs">{c.op.no}</td>
                    <td className="td">
                      <div className="flex items-center gap-2">
                        <span className={clsx('h-2 w-2 rounded-full', sectionDot(c.op.section))} />
                        {c.op.name}
                      </div>
                      <div className="pl-4 text-[11px] text-slate-400">{c.op.machine}</div>
                    </td>
                    <td className="td text-right tabular-nums">{fmt(c.op.smv, 4)}</td>
                    <td className="td">
                      {c.who.length ? (
                        c.who.map((st) => {
                          const it = st.items.find((x) => x.no === c.op.no)!;
                          return (
                            <button
                              key={st.pos}
                              onClick={() => openStation(st.pos)}
                              className="mb-1 mr-1 inline-flex items-center gap-1 rounded-md border border-slate-200 px-1.5 py-0.5 text-[11px] hover:border-brand-300"
                            >
                              <span className="font-medium">{name(st.emp)}</span>
                              <span className="text-slate-400">{pct(it.share)}</span>
                              <LevelChip level={it.level} invalid={it.invalid} />
                            </button>
                          );
                        })
                      ) : (
                        <Badge tone="red">
                          <AlertTriangle className="h-3 w-3" aria-hidden /> Not allocated
                        </Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <CompareTable selected={plan.id} select={select} onDiscard={setDiscard} />
      {discard && <DiscardDialog plans={discard} onClose={() => setDiscard(null)} />}
    </>
  );
}

function CompareTable({ selected, select, onDiscard }: { selected: string; select: (id: string) => void; onDiscard: (plans: Plan[]) => void }) {
  const { state } = useBalancing();
  const visible = state.plans.filter((p) => p.status !== 'ARCHIVED');
  if (visible.length < 2) return null;
  const evs = visible.map((p) => [p, evaluate(state, p)] as const);
  // Everything you could clear away except the plan you are looking at and the running one.
  const others = visible.filter((p) => p.id !== selected && discardable(p));
  type E = (typeof evs)[number][1];
  const rows: [string, (e: E) => string | number, (e: E) => number][] = [
    ['Output (pcs/h)', (e) => fmt(e.output, 1), (e) => e.output],
    ['Per day', (e) => fmt(e.daily, 0), (e) => e.daily],
    ['Operators', (e) => e.N, (e) => -e.N],
    ['Line efficiency', (e) => pct(e.lineEff, 1), (e) => e.lineEff],
    ['Balance (LBE)', (e) => pct(e.lbe, 1), (e) => e.lbe],
    ['Issues', (e) => e.issues.length, (e) => -e.issues.length],
  ];

  return (
    <section className="card p-5">
      <SectionTitle
        title="Compare plans"
        sub="Best value in each row is highlighted. Proposals are kept until you discard them."
        right={
          others.length > 0 && (
            <button className="btn-secondary btn-sm text-rose-600 hover:border-rose-300 hover:bg-rose-50" onClick={() => onDiscard(others)}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden /> Discard the {others.length} other proposal{others.length > 1 ? 's' : ''}
            </button>
          )
        }
      />
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full min-w-[640px]">
          <thead>
            <tr className="border-b border-slate-100">
              <th className="th">Metric</th>
              {evs.map(([p]) => (
                <th key={p.id} className="th normal-case">
                  <div className="text-xs font-semibold text-slate-800">{p.short}</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <StatusBadge status={p.status} />
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, show, score]) => {
              const best = Math.max(...evs.map(([, e]) => score(e)));
              return (
                <tr key={label} className="border-b border-slate-50">
                  <td className="td text-slate-500">{label}</td>
                  {evs.map(([p, e]) => (
                    <td key={p.id} className={clsx('td tabular-nums', Math.abs(score(e) - best) < 1e-9 && 'font-semibold text-emerald-700')}>
                      {show(e)}
                    </td>
                  ))}
                </tr>
              );
            })}
            <tr>
              <td className="td" />
              {evs.map(([p]) => (
                <td key={p.id} className="td">
                  <div className="flex gap-1">
                    <button className="btn-secondary btn-sm" onClick={() => select(p.id)} disabled={p.id === selected}>
                      {p.id === selected ? 'Viewing' : 'View'}
                    </button>
                    {discardable(p) && (
                      <button
                        className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50"
                        aria-label={`Discard ${p.short}`}
                        title={p.status === 'DRAFT' ? 'Discard (delete) this proposal' : 'Discard (archive) this proposal'}
                        onClick={() => onDiscard([p])}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    )}
                  </div>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** The running plan and plans already archived stay. */
const discardable = (p: Plan) => p.status === 'DRAFT' || p.status === 'SUBMITTED' || p.status === 'APPROVED';

function DiscardDialog({ plans, onClose }: { plans: Plan[]; onClose: () => void }) {
  const { state, discardPlans } = useBalancing();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const drafts = plans.filter((p) => p.status === 'DRAFT');
  const kept = plans.filter((p) => p.status !== 'DRAFT');
  const one = plans.length === 1;

  const go = async () => {
    setBusy(true);
    const n = await discardPlans(plans.map((p) => p.id));
    setBusy(false);
    if (n) toast(one ? `${plans[0]!.short} discarded` : `${n} proposal${n > 1 ? 's' : ''} discarded`);
    onClose();
  };

  return (
    <Modal
      title={one ? `Discard ${plans[0]!.short}?` : `Discard ${plans.length} proposals?`}
      onClose={onClose}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose} disabled={busy}>
            Keep
          </button>
          <button className="btn-danger" onClick={go} disabled={busy}>
            <Trash2 className="h-4 w-4" aria-hidden /> {busy ? 'Discarding…' : one ? 'Discard' : `Discard ${plans.length}`}
          </button>
        </>
      }
    >
      <ul className="stagger max-h-64 space-y-1.5 overflow-y-auto">
        {plans.map((p) => {
          const e = evaluate(state, p);
          return (
            <li key={p.id} className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="font-medium text-slate-800">{p.short}</span>
                <span className="ml-2 text-xs text-slate-500">
                  {fmt(e.output, 1)} pcs/h · {e.N} operators{p.objective ? ` · ${OBJECTIVES[p.objective].label}` : ''}
                </span>
              </span>
              <StatusBadge status={p.status} />
            </li>
          );
        })}
      </ul>
      <div className="mt-4 space-y-1.5 text-xs text-slate-600">
        {drafts.length > 0 && (
          <p>
            <b>{drafts.length === 1 ? 'The draft is' : `${drafts.length} drafts are`} deleted</b> and can't be brought back.
          </p>
        )}
        {kept.length > 0 && (
          <p>
            <b>
              {kept.length === 1 ? 'The submitted or approved proposal is' : `${kept.length} submitted or approved proposals are`} archived
            </b>{' '}
            and kept in the history for the record.
          </p>
        )}
        <p className="text-slate-500">The active plan is never discarded.</p>
      </div>
    </Modal>
  );
}
