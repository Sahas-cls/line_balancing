/** Side panel for one station: its work, and the best replacements ranked by resulting line output. */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, ChevronDown, Lightbulb, Lock, X } from 'lucide-react';
import clsx from 'clsx';
import { Badge } from '@/components/ui';
import { HelpTip, TipFormula } from '@/components/HelpTip';
import { useBalancing } from './store';
import { candidates, evaluate, operatorById } from './engine';
import { fmt, pct, stationLabel } from './format';
import { Delta, LevelChip, SectionTitle } from './parts';
import { SkillBall } from '@/features/skill-matrix/levels';
import { useOperationMove, usePlanEdit } from './use-plan-edit';
import { bottleneckInsight, type BottleneckInsight } from './bottleneck';
import type { StepProps } from './BalancingPage';
import type { Plan } from './types';

export function StationDrawer({ plan, select, pos, onClose }: StepProps & { pos: number; onClose: () => void }) {
  const { state } = useBalancing();
  const edit = usePlanEdit(plan, select);
  const move = useOperationMove(plan, select);
  const ev = evaluate(state, plan);
  const insight = useMemo(() => bottleneckInsight(state, plan, pos), [state, plan, pos]);
  const s = ev.stations.find((x) => x.pos === pos);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!s) return null;
  const e = operatorById(state, s.emp);
  const cands = candidates(state, plan, pos);
  const invalidItem = s.items.find((x) => x.invalid);

  return createPortal(
    <div
      className="overlay-in fixed inset-0 z-50 flex justify-end bg-ink-950/25 backdrop-blur-[1px]"
      onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}
    >
      <aside className="drawer-in flex h-full w-full max-w-md flex-col bg-surface shadow-2xl" role="dialog" aria-label={`Station ${s.pos}`}>
        <div className="flex items-start justify-between border-b border-slate-100 p-5">
          <div>
            <div className="text-xs font-medium text-slate-500">Station {stationLabel(s.pos)}</div>
            <h2 className="mt-0.5 text-lg font-semibold text-slate-900">{e ? e.name : 'No operator'}</h2>
            {e && (
              <div className="mt-1 flex gap-1.5">
                <Badge>Grade {e.grade}</Badge>
                <Badge>{e.id}</Badge>
                {s === ev.bottleneck && <Badge tone="red">Bottleneck</Badge>}
              </div>
            )}
          </div>
          <button className="btn-ghost btn-sm" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          <div className="grid grid-cols-3 gap-3 text-center">
            <Stat
              value={s.emp ? fmt(s.cycle, 3) : '—'}
              label="min / pc"
              tip={
                <HelpTip title="Minutes per piece">
                  The time this station needs for one garment: the min/pc column below, added up.
                  <TipFormula>Σ min/pc = {s.items.map((i) => fmt(i.min, 3)).join(' + ') || '0'}</TipFormula>
                </HelpTip>
              }
            />
            <Stat
              value={s.emp ? pct(ev.maxCycle ? s.cycle / ev.maxCycle : 0) : '—'}
              label="of bottleneck"
              tip={
                <HelpTip title="Compared with the slowest station">
                  This station's time as a share of the bottleneck's. 100% means this is the slowest station, so it sets the output of the whole line.
                  Lower means it has spare time.
                  <TipFormula>
                    {fmt(s.cycle, 3)} ÷ {fmt(ev.maxCycle, 3)} min
                  </TipFormula>
                </HelpTip>
              }
            />
            <Stat
              value={s.emp && s.cycle ? fmt(60 / s.cycle, 0) : '—'}
              label="pcs/h alone"
              tip={
                <HelpTip title="Pieces per hour on its own">
                  How many pieces this station could make in an hour if no other station held it back. The line runs at the speed of its slowest
                  station.
                  <TipFormula>60 ÷ {fmt(s.cycle, 3)} min</TipFormula>
                </HelpTip>
              }
            />
          </div>

          {insight?.isBottleneck && <WhyBottleneck key={pos} insight={insight} plan={plan} pos={pos} move={move} />}

          <div>
            <SectionTitle title="Work at this station" />
            <table className="w-full">
              <thead>
                <tr className="border-b border-slate-100">
                  <th className="th pl-0">
                    <HeadTip label="Op">
                      <HelpTip title="Operation">
                        The operation number and name from the style's operation list. Below it: its place in the sewing sequence, the machine it needs and its SMV (standard minutes
                        for one piece at 100% speed).
                      </HelpTip>
                    </HeadTip>
                  </th>
                  <th className="th text-right">
                    <HeadTip label="Share" end>
                      <HelpTip title="Share of the operation">
                        How much of this operation this station does. 100% means it does all of it; 38% means it does 38 of every 100 pieces and other
                        stations do the rest.
                      </HelpTip>
                    </HeadTip>
                  </th>
                  <th className="th text-right">
                    <HeadTip label="Level" end>
                      <HelpTip title="Skill level (1–4)">
                        The operator's level on the machine this operation needs, from the skill matrix. This run needs level{' '}
                        {state.settings.minSkillLevel} or more.
                        <div className="mt-1.5 flex items-center gap-2.5">
                          {[1, 2, 3, 4].map((l) => (
                            <span key={l} className="flex items-center gap-1">
                              <SkillBall level={l} size={14} /> {l}
                            </span>
                          ))}
                        </div>
                      </HelpTip>
                    </HeadTip>
                  </th>
                  <th className="th pr-0 text-right">
                    <HeadTip label="min/pc" end>
                      <HelpTip title="Minutes per piece">
                        The real time this station spends on the operation for each garment. A higher level works faster:
                        <TipFormula>SMV × Share ÷ level speed</TipFormula>
                        <div className="mt-1.5">
                          {plan.basis === 'standard'
                            ? 'This plan uses the 100% standard basis, so every level counts as 100%.'
                            : `Level speeds (Factory settings): L1 ${state.settings.effLevel1}% · L2 ${state.settings.effLevel2}% · L3 ${state.settings.effLevel3}% · L4 ${state.settings.effLevel4}%.`}
                        </div>
                        {s.items[0] && (
                          <div className="mt-1.5 text-slate-400">
                            Op {s.items[0].no}: {fmt(s.items[0].op.smv, 4)} × {pct(s.items[0].share)} ÷ {pct(s.items[0].eff)} ={' '}
                            {fmt(s.items[0].min, 3)} min
                          </div>
                        )}
                      </HelpTip>
                    </HeadTip>
                  </th>
                </tr>
              </thead>
              <tbody>
                {s.items.map((it) => (
                  <tr key={it.no} className="border-b border-slate-50">
                    <td className="td pl-0">
                      <div className="font-medium">
                        {it.no} · {it.op.name}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Seq {it.op.seq} · {it.op.machine} · SMV {fmt(it.op.smv, 4)}
                      </div>
                    </td>
                    <td className="td text-right">{pct(it.share)}</td>
                    <td className="td text-right">{s.emp ? <LevelChip level={it.level} invalid={it.invalid} size="md" /> : '—'}</td>
                    <td className="td pr-0 text-right tabular-nums">{fmt(it.min, 3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {invalidItem && (
              <p className="mt-2 rounded-lg bg-rose-50 p-2.5 text-xs text-rose-700">
                A skill value here is unreadable ({state.invalid[`${s.emp}|${invalidItem.no}`]}). It is evaluated at level{' '}
                {state.settings.minSkillLevel} until fixed.{' '}
                <Link className="font-semibold underline" to="/master/skill-matrix">
                  Fix in skill matrix
                </Link>
              </p>
            )}
          </div>

          <div>
            <SectionTitle
              title="Best replacements"
              sub="Ranked by line output if this person takes the station (and the current operator takes theirs)"
            />
            <ul className="stagger space-y-2">
              {cands.map((c) => {
                const o = operatorById(state, c.id)!;
                return (
                  <li
                    key={c.id}
                    className="flex items-center gap-3 rounded-lg border border-slate-200 p-2.5 transition-all duration-200 hover:-translate-x-0.5 hover:border-brand-200 hover:bg-brand-50/40 hover:shadow-sm"
                  >
                    <span className="grid h-8 w-8 place-items-center rounded-full bg-slate-100 text-[11px] font-semibold">{o.grade}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{o.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {c.swapWith ? `swaps with #${c.swapWith}` : 'from available pool'} · lowest level here {c.lowestLevel}
                        {c.issues ? ` · ${c.issues} issue${c.issues > 1 ? 's' : ''}` : ''}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-semibold tabular-nums">{fmt(c.output, 1)}</div>
                      <div className="text-[11px]">
                        <Delta value={c.output} base={ev.output} />{' '}
                        {Math.abs(c.output - ev.output) < 0.05 && <span className="text-slate-400">no change</span>}
                      </div>
                    </div>
                    <button className="btn-secondary btn-sm" onClick={() => edit(pos, c.id)}>
                      Use
                    </button>
                  </li>
                );
              })}
            </ul>
            {s.emp && (
              <button className="btn-ghost btn-sm mt-3 text-rose-600" onClick={() => edit(pos, null)}>
                Free this station
              </button>
            )}
          </div>
        </div>
      </aside>
    </div>,
    document.body,
  );
}

function Stat({ value, label, tip }: { value: string; label: string; tip?: ReactNode }) {
  return (
    <div className="rounded-lg bg-slate-50 p-2.5">
      <div className="text-base font-semibold">{value}</div>
      <div className="flex items-center justify-center gap-1 text-[11px] text-slate-500">
        {label}
        {tip}
      </div>
    </div>
  );
}

/** A column heading with its help icon, kept on one line. */
function HeadTip({ label, end, children }: { label: string; end?: boolean; children: ReactNode }) {
  return (
    <span className={clsx('inline-flex items-center gap-1', end && 'justify-end')}>
      {label}
      {children}
    </span>
  );
}

const SEG = ['bg-rose-500', 'bg-amber-400', 'bg-violet-400', 'bg-sky-400', 'bg-emerald-400', 'bg-slate-400'];
const CAUSE_TONE = {
  red: 'border-rose-400 bg-rose-50/60',
  amber: 'border-amber-400 bg-amber-50/60',
  slate: 'border-slate-300 bg-slate-50',
};

function WhyBottleneck({
  insight: b,
  pos,
  move,
}: {
  insight: BottleneckInsight;
  plan: Plan;
  pos: number;
  move: (from: number, to: number, no: string, amount?: number) => Promise<boolean>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  // Hidden until asked for: the station's work and replacements stay the first thing you see.
  const [open, setOpen] = useState(false);
  const bodyId = `why-${pos}`;
  return (
    <section
      className={clsx(
        'rise-in overflow-hidden rounded-xl border transition-[border-color,box-shadow,background-color] duration-300',
        open ? 'border-rose-200 bg-surface shadow-sm' : 'border-rose-100 bg-rose-50/40 hover:border-rose-200 hover:bg-rose-50/70',
      )}
    >
      <button
        type="button"
        className="group flex w-full items-center gap-3 p-3.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-rose-300"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="relative grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-rose-100 text-rose-600">
          <AlertTriangle className="h-4 w-4" aria-hidden />
          {!open && <span className="pulse-ring-rose absolute inset-0 rounded-lg" aria-hidden />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-900">Why this is the bottleneck</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
            <span className="tabular-nums">
              {fmt(b.cycle, 3)} min/pc · caps the line at {fmt(b.output, 1)} pcs/h
            </span>
            <span className="chip bg-rose-100 text-rose-700">
              {b.causes.length} reason{b.causes.length === 1 ? '' : 's'}
            </span>
            {b.fixes.length > 0 && (
              <span className="chip bg-emerald-100 text-emerald-700">
                {b.fixes.length} fix{b.fixes.length === 1 ? '' : 'es'}
              </span>
            )}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-rose-600 transition group-hover:bg-rose-100">
          {open ? 'Hide' : 'Show'}
          <ChevronDown className={clsx('h-3.5 w-3.5 transition-transform duration-300', open && 'rotate-180')} aria-hidden />
        </span>
      </button>

      <div
        id={bodyId}
        className={clsx(
          'grid transition-[grid-template-rows,opacity] duration-300 ease-out',
          open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        )}
        inert={!open}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="space-y-4 border-t border-rose-100 px-4 pb-4 pt-3">
            <p className="text-xs text-slate-600">
              It needs <b>{fmt(b.cycle, 3)} min</b> per piece, the most on the line, so the whole line can't run faster than{' '}
              <b>{fmt(b.output, 1)} pcs/h</b> (60 ÷ {fmt(b.cycle, 3)}).
            </p>

            <div>
              <div className="mb-1.5 flex justify-between text-[11px] font-medium text-slate-500">
                <span>Where its time goes</span>
                <span className="tabular-nums">{fmt(b.cycle, 3)} min</span>
              </div>
              <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
                {b.parts.map((p, i) => (
                  <div
                    key={p.no}
                    className={clsx('h-full border-r border-white transition-[width] duration-500 last:border-r-0', SEG[i % SEG.length])}
                    style={{ width: `${p.frac * 100}%` }}
                    title={`Op ${p.no}: ${fmt(p.min, 3)} min`}
                  />
                ))}
              </div>
              <ul className="mt-2 space-y-1">
                {b.parts.map((p, i) => (
                  <li key={p.no} className="flex items-center gap-2 text-[11px] text-slate-600">
                    <span className={clsx('h-2 w-2 shrink-0 rounded-full', SEG[i % SEG.length])} />
                    <span className="min-w-0 flex-1 truncate">
                      Op {p.no} · {p.name}
                    </span>
                    <span className="tabular-nums text-slate-500">{fmt(p.min, 3)} min</span>
                    <span className="w-9 text-right font-medium tabular-nums text-slate-700">{pct(p.frac)}</span>
                  </li>
                ))}
              </ul>
              {b.next && (
                <div className="mt-3 space-y-1">
                  <Compare label="This station" value={b.cycle} max={b.cycle} tone="bg-rose-500" />
                  <Compare label={`Next slowest (#${b.next.pos})`} value={b.next.cycle} max={b.cycle} tone="bg-amber-400" />
                  <Compare label="Line average" value={b.avg} max={b.cycle} tone="bg-slate-400" />
                </div>
              )}
            </div>

            <ul className="space-y-2">
              {b.causes.map((c) => (
                <li key={c.title} className={clsx('rounded-r-lg border-l-[3px] px-3 py-2', CAUSE_TONE[c.tone])}>
                  <div className="text-xs font-semibold text-slate-800">{c.title}</div>
                  <div className="mt-0.5 text-[11px] leading-relaxed text-slate-600">{c.text}</div>
                </li>
              ))}
            </ul>

            {b.fixes.length > 0 ? (
              <div>
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Lightbulb className="h-3.5 w-3.5 text-amber-500" aria-hidden /> What would help
                </div>
                <ul className="space-y-1.5">
                  {b.fixes.map((f) => {
                    const key = `${f.no}>${f.to}`;
                    return (
                      <li
                        key={key}
                        className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/50 p-2 transition hover:border-emerald-300"
                      >
                        <div className="min-w-0 flex-1 text-[11px] text-slate-700">
                          <div className="flex items-center gap-1 font-medium">
                            Move {f.whole ? 'op' : `${pct(f.amount)} of op`} {f.no} <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden />{' '}
                            {stationLabel(f.to)}
                          </div>
                          <div className="truncate text-slate-500">
                            {f.toName} · {f.name}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs font-semibold tabular-nums text-emerald-700">+{fmt(f.gain, 1)}</div>
                          <div className="text-[10px] tabular-nums text-slate-500">{fmt(f.output, 1)} pcs/h</div>
                        </div>
                        <button
                          className="btn-secondary btn-sm"
                          disabled={busy !== null}
                          onClick={async () => {
                            setBusy(key);
                            await move(pos, f.to, f.no, f.whole ? undefined : f.amount);
                            setBusy(null);
                          }}
                        >
                          {busy === key ? '…' : 'Apply'}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              b.blockers.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Lock className="h-3.5 w-3.5 text-slate-400" aria-hidden /> Why its work can't move
                  </div>
                  <ul className="space-y-2">
                    {b.blockers.map((x) => (
                      <li key={x.no} className="rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-600">
                        <div className="font-medium text-slate-800">
                          Op {x.no} · {x.name}
                        </div>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4">
                          {x.lines.map((l) => (
                            <li key={l}>{l}</li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function Compare({ label, value, max, tone }: { label: string; value: number; max: number; tone: string }) {
  return (
    <div className="flex items-center gap-2 text-[11px]">
      <span className="w-28 shrink-0 truncate text-slate-500">{label}</span>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
        <span
          className={clsx('block h-full rounded-full transition-[width] duration-500', tone)}
          style={{ width: `${max ? (100 * value) / max : 0}%` }}
        />
      </span>
      <span className="w-12 text-right tabular-nums text-slate-600">{fmt(value, 3)}</span>
    </div>
  );
}
