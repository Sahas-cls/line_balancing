/**
 * Step 3: two-sided line layout. Odd stations on the left, even on the right, like the workbook.
 * Drag an operator onto another station to swap, from the bench to replace, or onto the bench to free a station.
 * Drag an operation onto another station to move that station's share of it there. A station that cannot take it
 * (skill, operations or machine types per operator, the line's machine count) turns red; dropping there shows why
 * and changes nothing.
 */
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { AlertTriangle, Ban, ChevronDown, GripVertical, Redo2, Undo2, Zap } from 'lucide-react';
import clsx from 'clsx';
import { Badge } from '@/components/ui';
import { useBalancing } from '../store';
import { evaluate, moveOperation, operatorById, presentOperators, targetHour, type EvalStation, type Evaluation } from '../engine';
import { fmt, pct, stationLabel } from '../format';
import { Delta, LevelChip, sectionDot, SectionTitle, STATUS } from '../parts';
import { useOperationMove, usePlanEdit } from '../use-plan-edit';
import type { StepProps } from '../BalancingPage';
import type { OperatorId } from '../types';

type Drag =
  /** An operator; from 0 = the bench. */
  | { kind: 'emp'; emp: OperatorId; from: number }
  /** A station's share of an operation. */
  | { kind: 'op'; no: string; from: number };

/** Where the pointer is while dragging, and whether that station can take the dragged operation. */
type Over = { pos: number; ok: boolean } | 'bench' | null;

export function LayoutStep({ plan, select, openStation, drawerPos }: StepProps & { drawerPos: number | null }) {
  const store = useBalancing();
  const { state } = store;
  const ev = evaluate(state, plan);
  const active = state.plans.find((p) => p.status === 'ACTIVE');
  const base = active && active.id !== plan.id ? evaluate(state, active) : null;
  const edit = usePlanEdit(plan, select);
  const moveOp = useOperationMove(plan, select);
  const drag = useRef<Drag | null>(null);
  const [over, setOver] = useState<Over>(null);
  const [dragging, setDragging] = useState<Drag | null>(null);
  const [rejected, setRejected] = useState<number | null>(null);

  const stations = ev.stations.slice().sort((a, b) => a.pos - b.pos);
  const rows: [EvalStation, EvalStation | undefined][] = [];
  for (let i = 0; i < stations.length; i += 2) rows.push([stations[i], stations[i + 1]]);
  const inPlan = new Set(plan.stations.map((x) => x.emp));
  const bench = presentOperators(state).filter((o) => !inPlan.has(o.id));
  const T = targetHour(state);

  const start = (e: DragEvent, d: Drag) => {
    e.stopPropagation();
    drag.current = d;
    setDragging(d);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', d.kind === 'emp' ? d.emp : d.no);
  };
  const end = () => {
    drag.current = null;
    setDragging(null);
    setOver(null);
  };
  const allow = (e: DragEvent, target: number | 'bench') => {
    const d = drag.current;
    if (!d) return;
    if (target === 'bench') {
      if (d.kind !== 'emp') return; // operations cannot be benched
      e.preventDefault();
      if (over !== 'bench') setOver('bench');
      return;
    }
    e.preventDefault();
    // Operations: check the rules while hovering so the card shows whether it can take it.
    const ok = d.kind === 'emp' || d.from === target || moveOperation(state, plan, d.from, target, d.no).ok;
    if (!over || over === 'bench' || over.pos !== target || over.ok !== ok) setOver({ pos: target, ok });
  };
  const reject = (pos: number) => {
    setRejected(pos);
    setTimeout(() => setRejected((r) => (r === pos ? null : r)), 450);
  };
  const dropOn = async (e: DragEvent, pos: number) => {
    e.preventDefault();
    const d = drag.current;
    end();
    if (!d || d.from === pos) return;
    if (d.kind === 'emp') return void edit(pos, d.emp);
    // A refused move shows the reason (toast) and leaves the plan as it was.
    if (!(await moveOp(d.from, pos, d.no))) reject(pos);
  };
  const dropBench = (e: DragEvent) => {
    e.preventDefault();
    const d = drag.current;
    end();
    if (!d || d.kind !== 'emp' || !d.from) return;
    edit(d.from, null);
  };

  const card = (s: EvalStation) => (
    <StationCard
      s={s}
      ev={ev}
      selected={drawerPos === s.pos}
      dragOver={over && over !== 'bench' && over.pos === s.pos ? (over.ok ? 'ok' : 'bad') : null}
      rejected={rejected === s.pos}
      draggingOp={dragging?.kind === 'op' && dragging.from === s.pos ? dragging.no : null}
      onOpen={() => openStation(s.pos)}
      onDragStart={(e, emp) => start(e, { kind: 'emp', emp, from: s.pos })}
      onOpDragStart={(e, no) => start(e, { kind: 'op', no, from: s.pos })}
      onDragEnd={end}
      onDragOver={(e) => allow(e, s.pos)}
      onDragLeave={() => setOver((o) => (o && o !== 'bench' && o.pos === s.pos ? null : o))}
      onDrop={(e) => void dropOn(e, s.pos)}
    />
  );

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
      <section className="card p-5">
        <SectionTitle
          title="Two-sided line layout"
          sub="Same numbering as the workbook: odd stations on the left, even on the right. Drag an operator to swap people, or drag an operation to move it to another station."
          right={
            <div className="flex gap-1">
              <button className="btn-secondary btn-sm" onClick={store.undo} disabled={!store.canUndo} title="Undo (Ctrl+Z)">
                <Undo2 className="h-3.5 w-3.5" aria-hidden /> Undo
              </button>
              <button className="btn-secondary btn-sm" onClick={store.redo} disabled={!store.canRedo} title="Redo (Ctrl+Y)" aria-label="Redo">
                <Redo2 className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          }
        />
        {plan.status === 'ACTIVE' && (
          <Notice>This is the active plan. Your first change creates an editable copy — the floor keeps running the active plan.</Notice>
        )}
        {(plan.status === 'SUBMITTED' || plan.status === 'APPROVED') && (
          <Notice>This plan is {STATUS[plan.status][0].toLowerCase()}. Editing it creates a new draft.</Notice>
        )}
        <div className="mb-3 grid grid-cols-[1fr_28px_1fr] items-center text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          <span>Left side</span>
          <ChevronDown className="mx-auto h-4 w-4" aria-hidden />
          <span>Right side</span>
        </div>
        <div className="stagger space-y-3">
          {rows.map(([a, b]) => (
            <div key={a.pos} className="grid grid-cols-[1fr_28px_1fr]">
              <div>{card(a)}</div>
              {/* The conveyor between the two sides: work moves along it. */}
              <div className="mx-auto w-1 overflow-hidden rounded bg-slate-100">
                <div className="h-full w-full animate-pulse bg-gradient-to-b from-brand-200 via-slate-100 to-brand-100" />
              </div>
              <div>{b ? card(b) : <div className="h-full rounded-xl border border-dashed border-slate-200" />}</div>
            </div>
          ))}
        </div>
        <p className="mt-4 text-center text-[11px] text-slate-400">Bundle flow ↓ · Feeding end at the top</p>
      </section>

      <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
        <section className="card p-4">
          <SectionTitle title="Live result" sub="Updates as you edit" />
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Output</dt>
              <dd className="font-semibold">
                {fmt(ev.output, 1)} pcs/h
                <Delta value={ev.output} base={base?.output} />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Per day</dt>
              <dd className="font-semibold">{fmt(ev.daily, 0)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Balance</dt>
              <dd className="font-semibold">{pct(ev.lbe)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Target</dt>
              <dd className={clsx('font-semibold', ev.meetsTarget ? 'text-emerald-700' : 'text-rose-700')}>{ev.meetsTarget ? 'Met' : `Short ${fmt(T - ev.output, 1)}`}</dd>
            </div>
          </dl>
          {ev.issues.length ? (
            <div className="mt-3 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">
              {ev.issues.length} issue{ev.issues.length > 1 ? 's' : ''} — {ev.issues[0].text}
              {ev.issues.length > 1 ? '…' : ''}
            </div>
          ) : (
            <div className="mt-3 rounded-lg bg-emerald-50 p-2.5 text-xs text-emerald-800">No rule violations</div>
          )}
        </section>

        <section
          className={clsx('card p-4 transition', over === 'bench' && 'ring-2 ring-brand-400')}
          onDragOver={(e) => allow(e, 'bench')}
          onDragLeave={() => setOver((o) => (o === 'bench' ? null : o))}
          onDrop={dropBench}
        >
          <SectionTitle title="Available, not on this plan" sub="Drag onto a station to replace. Drop an operator here to free the station." />
          {bench.length ? (
            <div className="space-y-1.5">
              {bench.map((o) => (
                <div
                  key={o.id}
                  draggable
                  onDragStart={(e) => start(e, { kind: 'emp', emp: o.id, from: 0 })}
                  onDragEnd={end}
                  className="flex cursor-grab items-center gap-2 rounded-lg border border-slate-200 bg-surface px-2 py-1.5 text-xs active:cursor-grabbing"
                >
                  <GripVertical className="h-3.5 w-3.5 text-slate-400" aria-hidden />
                  <span className="grid h-6 w-6 place-items-center rounded-full bg-slate-100 text-[10px] font-semibold">{o.grade}</span>
                  <span className="flex-1 font-medium">{o.name}</span>
                  {o.kind !== 'ROSTER' && <span className="text-[10px] text-violet-600">{o.kind.toLowerCase()}</span>}
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">Everyone available is on the plan.</p>
          )}
        </section>

        <section className="rounded-xl bg-gradient-to-br from-ink-900 to-ink-850 p-4 text-xs text-ink-300 ring-1 ring-white/5">
          <div className="mb-1 flex items-center gap-2 font-semibold text-white">
            <Zap className="h-3.5 w-3.5 text-[#fcd34d]" aria-hidden /> Tips
          </div>
          Click a station for the best replacement candidates, ranked by line output. Drag an operation by its row to move it: stations that can't take it turn red. Ctrl+Z undoes any change.
        </section>
      </aside>
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return <div className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{children}</div>;
}

interface CardProps {
  s: EvalStation;
  ev: Evaluation;
  selected: boolean;
  /** Something is dragged over this card: ok = it can be dropped here, bad = an operation this station can't take. */
  dragOver: 'ok' | 'bad' | null;
  /** A drop was just refused: the card shakes. */
  rejected: boolean;
  /** The operation being dragged out of this card. */
  draggingOp: string | null;
  onOpen: () => void;
  onDragStart: (e: DragEvent, emp: OperatorId) => void;
  onOpDragStart: (e: DragEvent, no: string) => void;
  onDragEnd: () => void;
  onDragOver: (e: DragEvent) => void;
  onDragLeave: () => void;
  onDrop: (e: DragEvent) => void;
}

function StationCard({ s, ev, selected, dragOver, rejected, draggingOp, onOpen, onDragStart, onOpDragStart, onDragEnd, onDragOver, onDragLeave, onDrop }: CardProps) {
  const { state } = useBalancing();
  const isB = s === ev.bottleneck;
  const load = ev.maxCycle ? s.cycle / ev.maxCycle : 0;
  const e = operatorById(state, s.emp);
  const bar = isB ? 'bg-rose-500' : load > 0.9 ? 'bg-amber-400' : 'bg-brand-500';
  const seqs = s.items.map((x) => x.op.seq);
  const seqLabel = seqs.length ? (Math.min(...seqs) === Math.max(...seqs) ? `${seqs[0]}` : `${Math.min(...seqs)}–${Math.max(...seqs)}`) : '';
  const warn = s.items.some((x) => x.invalid || x.level < state.settings.minSkillLevel) || s.machines.length > state.settings.maxMachineTypesPerOperator;

  return (
    <div
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onClick={onOpen}
      onKeyDown={(k) => (k.key === 'Enter' || k.key === ' ') && (k.preventDefault(), onOpen())}
      role="button"
      tabIndex={0}
      aria-label={`Station ${s.pos}${e ? `, ${e.name}` : ', no operator'}`}
      className={clsx(
        'group relative cursor-pointer rounded-xl border bg-surface p-3 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
        isB ? 'border-rose-300 ring-1 ring-rose-200' : 'border-slate-200 hover:border-brand-300',
        selected && 'ring-2 ring-brand-400',
        dragOver === 'ok' && 'scale-[1.03] border-brand-400 bg-brand-50/60 shadow-lift ring-2 ring-brand-300',
        dragOver === 'bad' && 'border-rose-400 bg-rose-50/70 ring-2 ring-rose-300',
        rejected && 'shake border-rose-400 ring-2 ring-rose-300',
      )}
    >
      {dragOver === 'bad' && (
        <span className="fade-in pointer-events-none absolute inset-x-3 top-2 z-10 flex items-center justify-center gap-1 rounded-md bg-rose-600 px-2 py-1 text-[11px] font-medium text-white shadow">
          <Ban className="h-3.5 w-3.5" aria-hidden /> Can't take this operation
        </span>
      )}
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-1">
          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600">{stationLabel(s.pos)}</span>
          {seqs.length > 0 && (
            <span className="rounded-md bg-violet-50 px-1.5 py-0.5 font-mono text-[10px] text-violet-700" title={`Sewing sequence covered by this station: ${seqLabel}`}>
              Seq {seqLabel}
            </span>
          )}
        </span>
        <span className="flex items-center gap-1">
          {isB && (
            <span className="relative inline-flex">
              <span className="absolute inset-0 animate-ping rounded-full bg-rose-300/50" aria-hidden />
              <Badge tone="red">Bottleneck</Badge>
            </span>
          )}
          {warn && (
            <span className="text-amber-500" title="Check skill or machine rules">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
            </span>
          )}
        </span>
      </div>
      {e ? (
        <div
          draggable
          onDragStart={(ev) => onDragStart(ev, e.id)}
          onDragEnd={onDragEnd}
          onClick={(ev) => ev.stopPropagation()}
          className="mb-2 flex cursor-grab items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 transition-all duration-150 hover:border-brand-300 hover:bg-surface hover:shadow-sm active:scale-95 active:cursor-grabbing"
          title="Drag onto another station to swap"
        >
          <GripVertical className="h-3.5 w-3.5 text-slate-400" aria-hidden />
          <span className="grid h-6 w-6 place-items-center rounded-full bg-brand-100 text-[10px] font-semibold text-brand-700">{e.grade}</span>
          <span className="truncate text-xs font-medium text-slate-800">{e.name}</span>
        </div>
      ) : (
        <div className="mb-2 rounded-lg border border-dashed border-rose-300 bg-rose-50 px-2 py-1.5 text-xs text-rose-700">No operator — drop one here</div>
      )}
      <ul className="space-y-1">
        {s.items.map((it) => (
          <li
            key={it.no}
            draggable
            onDragStart={(ev) => onOpDragStart(ev, it.no)}
            onDragEnd={onDragEnd}
            onClick={(ev) => ev.stopPropagation()}
            title={`Drag op ${it.no} to another station`}
            className={clsx(
              'group/op -mx-1 flex cursor-grab items-center gap-1.5 rounded-md px-1 py-0.5 text-[11px] transition-all duration-150 hover:bg-brand-50 hover:ring-1 hover:ring-brand-200 active:cursor-grabbing',
              draggingOp === it.no && 'opacity-40 outline-dashed outline-1 outline-brand-300',
            )}
          >
            <GripVertical className="-ml-0.5 h-3 w-3 shrink-0 text-slate-300 transition-colors group-hover/op:text-brand-500" aria-hidden />
            <span className={clsx('h-1.5 w-1.5 shrink-0 rounded-full', sectionDot(it.op.section))} />
            <span className="w-6 shrink-0 rounded bg-violet-50 text-center font-mono text-[10px] text-violet-700" title={`Sequence ${it.op.seq}`}>
              {it.op.seq}
            </span>
            <span className="font-mono text-slate-500">{it.no}</span>
            <span className="min-w-0 flex-1 truncate text-slate-700" title={it.op.name}>
              {it.op.name}
            </span>
            {it.share < 0.999 && <span className="text-slate-400">{pct(it.share)}</span>}
            {s.emp && <LevelChip level={it.level} invalid={it.invalid} />}
          </li>
        ))}
      </ul>
      <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-500">
        <span>{s.machines.join(' + ')}</span>
        <span className={clsx('font-medium tabular-nums', isB ? 'text-rose-600' : 'text-slate-700')}>{s.emp ? `${fmt(s.cycle, 3)} min` : 'idle'}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div className={clsx('h-full rounded-full transition-[width] duration-700 ease-out', bar)} style={{ width: `${s.emp ? load * 100 : 0}%` }} />
      </div>
      {/* The workbook's Layout box: ΣSMV, pieces per hour at 100%, BLS LVL (pitch ÷ station SMV). */}
      {s.std > 0 && (
        <div className="mt-2 grid grid-cols-3 gap-1 border-t border-slate-100 pt-2 text-center text-[10px] text-slate-500" title="As on the workbook's Layout sheet (100% standard)">
          <span>
            <b className="block text-[11px] tabular-nums text-slate-700">{fmt(s.std, 4)}</b>ΣSMV
          </span>
          <span>
            <b className="block text-[11px] tabular-nums text-slate-700">{fmt(60 / s.std, 1)}</b>pcs/h
          </span>
          <span>
            <b className={clsx('block text-[11px] tabular-nums', ev.pitch / s.std < 0.9 ? 'text-rose-600' : 'text-emerald-700')}>{pct(ev.pitch / s.std)}</b>BLS LVL
          </span>
        </div>
      )}
    </div>
  );
}
