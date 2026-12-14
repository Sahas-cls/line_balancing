/**
 * Plan → Line balancing. Four steps from the v3 prototype:
 *   1 Set up (target, goal, who is here) → 2 Results (output, bottleneck, why) → 3 Layout (fine-tune stations)
 *   → 4 Approve & export (sign-off and IE documents).
 *
 * Line, step and plan live in the URL (?line=&step=&plan=) so refresh, Back and shared links keep the view.
 * Data comes from GET /api/balancing/context; runs go to the CP-SAT optimiser through the API (see store.tsx).
 */
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Cpu, Play, Plus, SlidersHorizontal } from 'lucide-react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { EmptyState, PageHeader, PageSkeleton } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { useBalancingContext, useBalancingLines } from './balancing-api';
import { Modal } from '@/components/Modal';
import { useToast } from '@/components/toast';
import { useMe } from '@/features/auth/auth-api';
import { BalancingProvider, useBalancing } from './store';
import { evaluate, OBJECTIVES, presentOperators } from './engine';
import { fmt } from './format';
import { STATUS_DOT } from './parts';
import { SetupStep } from './steps/SetupStep';
import { ResultsStep } from './steps/ResultsStep';
import { LayoutStep } from './steps/LayoutStep';
import { ApproveStep } from './steps/ApproveStep';
import { StationDrawer } from './StationDrawer';
import { SEARCH_OPTIONS, type Plan } from './types';

const STEPS: [string, string][] = [
  ['Set up', 'Target, goal, who is here'],
  ['Results', 'Output, bottleneck, why'],
  ['Layout', 'Fine-tune stations'],
  ['Approve & export', 'Sign-off and IE documents'],
];

export function BalancingPage() {
  const [params, setParams] = useSearchParams();
  const lines = useBalancingLines();
  const running = (lines.data ?? []).filter((l) => l.style);
  const lineId = Number(params.get('line')) || running[0]?.id || null;
  const ctx = useBalancingContext(lineId);

  useEffect(() => {
    document.title = 'Line balancing · LineIQ';
  }, []);

  const picker = (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-slate-500">Line</span>
      <select
        className="input w-auto py-1.5"
        value={lineId ?? ''}
        onChange={(e) => setParams({ line: e.target.value }, { replace: false })}
        aria-label="Line to balance"
      >
        {running.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name} · {l.style!.code}
            {l.active ? ` · Proposal ${l.active.number} active` : ''}
          </option>
        ))}
      </select>
    </label>
  );

  if (lines.isLoading || (lineId && ctx.isLoading)) {
    return <PageSkeleton kpis={6} />;
  }
  if (lines.error || ctx.error) {
    return (
      <>
        <PageHeader eyebrow="Plan" title="Line balancing" actions={running.length > 1 ? picker : undefined} />
        <EmptyState title="Cannot load this line" body={errorMessage(lines.error ?? ctx.error)} />
      </>
    );
  }
  if (!lineId || !ctx.data) {
    return (
      <>
        <PageHeader eyebrow="Plan" title="Line balancing" />
        <EmptyState
          title="No line is running a style"
          body="Set a current style on a line (Master setup → Lines) and import its OB GSD, then come back to balance it."
          action={
            <Link className="btn-primary" to="/master/lines">
              Open Lines
            </Link>
          }
        />
      </>
    );
  }
  return (
    <BalancingProvider key={lineId} lineId={lineId} context={ctx.data}>
      <Balancing picker={running.length > 1 ? picker : null} />
    </BalancingProvider>
  );
}

/** What every step gets from the page. */
export interface StepProps {
  plan: Plan;
  who: string;
  goStep: (n: number) => void;
  select: (id: string) => void;
  openStation: (pos: number) => void;
  run: () => void;
}

function Balancing({ picker }: { picker: React.ReactNode }) {
  const store = useBalancing();
  const { state } = store;
  const toast = useToast();
  const who = useMe().data?.username ?? 'You';
  const [params, setParams] = useSearchParams();
  const [running, setRunning] = useState(0);
  const [drawer, setDrawer] = useState<number | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const visible = state.plans.filter((p) => p.status !== 'ARCHIVED');
  const fallback = visible.find((p) => p.status === 'ACTIVE') ?? visible[visible.length - 1] ?? state.plans[state.plans.length - 1];
  const plan = state.plans.find((p) => p.id === params.get('plan')) ?? fallback;
  // Without any plan only the setup step makes sense.
  const step = plan ? Math.min(4, Math.max(1, Number(params.get('step')) || 1)) : 1;

  const nav = useCallback(
    (next: { step?: number; plan?: string }) =>
      setParams(
        (p) => {
          const q = new URLSearchParams(p);
          if (next.step) q.set('step', String(next.step));
          if (next.plan) q.set('plan', next.plan);
          return q;
        },
        { replace: !next.step },
      ),
    [setParams],
  );
  const goStep = useCallback(
    (n: number) => {
      setDrawer(null);
      nav({ step: n });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [nav],
  );
  const select = useCallback(
    (id: string) => {
      setDrawer(null);
      nav({ plan: id });
    },
    [nav],
  );

  const run = useCallback(async () => {
    if (running) return;
    setDrawer(null);
    // CP-SAT searches for up to ~10 s: the stages show roughly where it is.
    setRunning(1);
    const t1 = setTimeout(() => setRunning(2), 600);
    const t2 = setTimeout(() => setRunning(3), 5000);
    const r = await store.run();
    clearTimeout(t1);
    clearTimeout(t2);
    setRunning(0);
    if (!r.ok) {
      setFailure(r.note);
      return;
    }
    nav({ step: 2, plan: r.plan.id });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    toast(`${r.plan.short} ready: ${fmt(r.P, 1)} pcs/h${r.plan.solve?.status === 'OPTIMAL' ? ' (proven best under the rules)' : ''}`);
  }, [running, store, nav, toast]);

  // Ctrl+Z / Ctrl+Y undo layout edits (not while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test((document.activeElement as HTMLElement | null)?.tagName ?? '');
      if (typing || !(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        store.undo();
      } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
        e.preventDefault();
        store.redo();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [store]);

  const props: StepProps = { plan: plan!, who, goStep, select, openStation: setDrawer, run: () => void run() };
  const { line } = state;

  return (
    <>
      <PageHeader
        eyebrow="Plan"
        title="Line balancing"
        description="Get a recommended operator allocation, check why it works, adjust it on the layout, then send it for approval."
        actions={
          <>
            {picker}
            {step > 1 && (
            <>
              <button className="btn-secondary" onClick={() => goStep(1)}>
                <SlidersHorizontal className="h-4 w-4" aria-hidden /> Change setup
              </button>
              <button className="btn-primary" onClick={run} disabled={!!running}>
                <Play className="h-4 w-4" aria-hidden /> Run again
              </button>
            </>
            )}
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium text-slate-900">{line.name}</span>
        <span className="text-slate-300">·</span>
        <span className="text-slate-600">{line.item}</span>
        <span className="text-slate-300">·</span>
        <span className="font-mono text-xs text-slate-500">{line.styleCode}</span>
        <span className="text-slate-300">·</span>
        <span className="text-slate-600">{line.buyer}</span>
        <span
          className={clsx(
            'ml-auto flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium',
            state.solver?.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700',
          )}
          title={state.solver?.ok ? 'The optimiser service is running' : 'Start the optimiser with npm run dev (or npm run dev:solver)'}
        >
          <Cpu className="h-3 w-3" aria-hidden />
          {state.solver?.ok ? state.solver.engine ?? 'Optimiser ready' : 'Optimiser not running'}
        </span>
      </div>

      <ol className="mb-6 grid grid-cols-2 gap-2 md:grid-cols-4">
        {STEPS.map(([t, d], i) => {
          const n = i + 1;
          const cur = step === n;
          const done = step > n;
          return (
            <li key={t}>
              <button
                onClick={() => goStep(n)}
                className={clsx(
                  'group flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-all duration-200 active:scale-[0.98]',
                  cur ? 'border-brand-300 bg-surface shadow-soft ring-1 ring-brand-200' : 'border-transparent bg-slate-100/70 hover:-translate-y-0.5 hover:bg-surface hover:shadow-soft',
                )}
                aria-current={cur ? 'step' : undefined}
              >
                <span
                  className={clsx(
                    'grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-semibold transition-colors duration-300',
                    cur ? 'pulse-ring bg-brand-600 text-white' : done ? 'bg-emerald-500 text-white' : 'bg-surface text-slate-500 ring-1 ring-slate-200 group-hover:ring-brand-300',
                  )}
                >
                  {done ? <Check className="pop h-3.5 w-3.5" aria-hidden /> : n}
                </span>
                <span className="min-w-0">
                  <span className={clsx('block text-sm font-medium', cur ? 'text-slate-900' : 'text-slate-600')}>{t}</span>
                  <span className="block truncate text-[11px] text-slate-500">{d}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      {step > 1 && plan && (
        <div className="stagger mb-5 flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-medium text-slate-500">Viewing</span>
          {visible.map((p) => {
            const on = p.id === plan.id;
            return (
              <button
                key={p.id}
                onClick={() => select(p.id)}
                className={clsx(
                  'flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition-all duration-200 active:scale-95',
                  on ? 'border-brand-400 bg-brand-50 text-brand-800 shadow-sm ring-1 ring-brand-200' : 'border-slate-200 bg-surface text-slate-600 hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-soft',
                )}
                aria-pressed={on}
              >
                <span className={clsx('h-2 w-2 rounded-full', STATUS_DOT[p.status], p.status === 'ACTIVE' && 'animate-pulse')} />
                <span className="font-medium">{p.short}</span>
                <span className="text-slate-400">{fmt(evaluate(state, p).output, 0)} pcs/h</span>
              </button>
            );
          })}
          <button className="btn-ghost btn-sm text-brand-700" onClick={() => goStep(1)}>
            <Plus className="h-3.5 w-3.5" aria-hidden /> New run
          </button>
        </div>
      )}

      {/* Each step (and each plan) slides in when it changes. */}
      <div key={`${step}-${plan?.id ?? ''}`} className="page-enter">
        {step === 1 && <SetupStep {...props} />}
        {step === 2 && <ResultsStep {...props} />}
        {step === 3 && <LayoutStep {...props} drawerPos={drawer} />}
        {step === 4 && <ApproveStep {...props} />}
      </div>

      {drawer != null && <StationDrawer {...props} pos={drawer} onClose={() => setDrawer(null)} />}

      {running > 0 && <RunProgress stage={running} />}

      {failure && (
        <Modal
          title="No plan possible"
          onClose={() => setFailure(null)}
          footer={
            <button
              className="btn-primary"
              onClick={() => {
                setFailure(null);
                goStep(1);
              }}
            >
              Back to setup
            </button>
          }
        >
          <p className="text-sm text-slate-700">{failure}</p>
          <p className="mt-3 text-sm text-slate-500">The optimiser checks each rule to find which one blocks every plan; the message above names it.</p>
        </Modal>
      )}

    </>
  );
}

function RunProgress({ stage }: { stage: number }) {
  const { state } = useBalancing();
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSecs((s) => s + 0.1), 100);
    return () => clearInterval(t);
  }, []);
  const search = state.setup.search ?? 'standard';
  const limit = SEARCH_OPTIONS[search].seconds;
  const steps = ['Building the model from today’s data', 'Searching allocations (OR-Tools CP-SAT)', 'Ordering stations along the line'];
  return (
    <div className="overlay-in fixed inset-0 z-[70] grid place-items-center bg-ink-950/50 p-4 backdrop-blur-sm">
      <div className="scale-in w-full max-w-sm overflow-hidden rounded-2xl bg-surface shadow-2xl ring-1 ring-slate-900/5" role="status" aria-live="polite">
        <div className="relative h-1 overflow-hidden bg-brand-100">
          <div
            className="h-full rounded-full bg-gradient-to-r from-brand-400 via-violet-500 to-brand-500 transition-[width] duration-100 ease-linear"
            style={{ width: `${Math.min(98, (100 * secs) / limit)}%` }}
          />
        </div>
        <div className="p-6">
        <div className="flex items-center gap-3">
          <span className="relative grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-violet-500 text-white shadow-lg shadow-brand-600/30">
            <Cpu className="h-5 w-5 animate-pulse" aria-hidden />
            <span className="absolute inset-0 animate-ping rounded-xl bg-brand-400/30" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-slate-900">Optimising {state.line.name}…</span>
            <span className="block text-xs tabular-nums text-slate-500">
              {secs.toFixed(0)} s of up to {limit} s · {SEARCH_OPTIONS[search].label.toLowerCase()} search
            </span>
          </span>
        </div>
        <ol className="mt-5 space-y-2.5">
          {steps.map((t, i) => (
            <li key={t} className={clsx('flex items-center gap-2 text-sm transition-colors duration-300', i < stage ? 'text-slate-700' : 'text-slate-400')}>
              {i < stage - 1 ? (
                <Check className="pop h-4 w-4 text-emerald-500" aria-hidden />
              ) : i === stage - 1 ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-200 border-t-brand-500" />
              ) : (
                <span className="h-4 w-4" />
              )}
              {t}
            </li>
          ))}
        </ol>
        <p className="mt-5 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
          {OBJECTIVES[state.setup.objective].label} · {presentOperators(state).length} operators · {state.operations.length} operations
        </p>
        </div>
      </div>
    </div>
  );
}
