/** Step 1: production target, objective, attendance and run rules, with readiness checks before the run. */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Check, ChevronDown, Play, Scale, TrendingUp, Users, ArrowLeftRight, type LucideIcon } from 'lucide-react';
import clsx from 'clsx';
import { useBalancing } from '../store';
import { ConfirmEfficiencyButton } from '../ConfirmEfficiency';
import { availMinutes, OBJECTIVES, presentOperators, readiness, targetHour, totalSmv } from '../engine';
import { fmt, pct } from '../format';
import { initials, SectionTitle } from '../parts';
import { SEARCH_OPTIONS, type Objective, type RunSettings, type Search } from '../types';
import type { StepProps } from '../BalancingPage';

const OBJECTIVE_ICON: Record<Objective, LucideIcon> = { MAX_OUTPUT: TrendingUp, MIN_MANPOWER: Users, MIN_MOVEMENTS: ArrowLeftRight, BALANCE: Scale };

const KIND_LABEL = { ROSTER: '', FLOATER: 'floater', TRAINEE: 'trainee' } as const;

function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-500">{hint}</span>}
    </label>
  );
}

export function SetupStep({ run, who }: StepProps) {
  const { state, setSetup, setRules, togglePresent } = useBalancing();
  const { settings: s, setup } = state;
  const [rulesOpen, setRulesOpen] = useState(false);
  const smv = totalSmv(state);
  const T = targetHour(state);
  const present = presentOperators(state).length;
  const checks = readiness(state);
  const blocking = checks.filter((c) => c.tone === 'red').length;
  const estimate = setup.basis === 'skill' && !s.effConfirmed;

  const num = (key: keyof RunSettings, min: number, max: number) => (
    <input
      className="input"
      type="number"
      min={min}
      max={max}
      step={1}
      value={s[key] as number}
      onChange={(e) => {
        const v = Math.round(Number(e.target.value));
        if (Number.isFinite(v)) setRules({ [key]: Math.min(max, Math.max(min, v)) });
      }}
    />
  );

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="stagger space-y-6 xl:col-span-2">
        <section className="card p-5">
          <SectionTitle title="1 · Production target" sub="From the production order. Everything else is calculated." />
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Target per day (pcs)">
              <input
                className="input"
                type="number"
                min={1}
                step={10}
                value={setup.targetDay}
                onChange={(e) => setSetup({ targetDay: Math.max(1, Math.round(Number(e.target.value)) || 1) })}
              />
            </Field>
            <Field label="Working time" hint="Factory setting">
              <div className="input flex items-center justify-between bg-slate-50">
                <span>
                  {fmt(s.hoursPerDay, 1)} h{s.breakMinutes ? ` − ${s.breakMinutes} min` : ''}
                </span>
                <Link to="/settings" className="text-xs font-medium text-brand-700">
                  Change
                </Link>
              </div>
            </Field>
            <Field label="Target per hour" hint={`Takt ${fmt(60 / T, 3)} min/pc`}>
              <div className="input bg-slate-50 font-semibold">{fmt(T, 1)} pcs/h</div>
            </Field>
          </div>
          <div className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600 sm:grid-cols-3">
            <div>
              <div className="text-slate-500">Operators needed at 100%</div>
              <div className="text-base font-semibold text-slate-900">{fmt((smv * T) / 60, 1)}</div>
            </div>
            <div>
              <div className="text-slate-500">At {s.planEfficiency}% plan efficiency</div>
              <div className="text-base font-semibold text-slate-900">{fmt((smv * T) / 60 / (s.planEfficiency / 100), 1)}</div>
            </div>
            <div>
              <div className="text-slate-500">100% capacity with {present} present</div>
              <div className="text-base font-semibold text-slate-900">{fmt((60 * present) / smv, 1)} pcs/h</div>
            </div>
          </div>
        </section>

        <section className="card p-5">
          <SectionTitle title="2 · What matters most today?" sub="The optimiser solves this first, then improves the others without making it worse." />
          <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Objective">
            {(Object.keys(OBJECTIVES) as Objective[]).map((k) => {
              const on = setup.objective === k;
              const Icon = OBJECTIVE_ICON[k];
              return (
                <button
                  key={k}
                  role="radio"
                  aria-checked={on}
                  onClick={() => setSetup({ objective: k })}
                  className={clsx(
                    'group flex gap-3 rounded-xl border p-4 text-left transition-all duration-200 active:scale-[0.98]',
                    on ? 'border-brand-400 bg-brand-50/60 shadow-sm ring-1 ring-brand-200' : 'border-slate-200 hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-soft',
                  )}
                >
                  <span
                    className={clsx(
                      'grid h-9 w-9 shrink-0 place-items-center rounded-lg transition-all duration-300',
                      on ? 'scale-110 bg-brand-600 text-white shadow-md shadow-brand-600/30' : 'bg-slate-100 text-slate-500 group-hover:bg-brand-50 group-hover:text-brand-600',
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                  <span>
                    <span className="block text-sm font-medium text-slate-900">{OBJECTIVES[k].label}</span>
                    <span className="mt-0.5 block text-xs text-slate-500">{OBJECTIVES[k].help}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-4">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-slate-900">Search time</div>
              <div className="text-xs text-slate-500">
                Longer searches find better plans on styles with many operations. Small styles finish early when the best plan is proven.
              </div>
            </div>
            <div className="inline-flex rounded-lg bg-slate-100 p-1" role="radiogroup" aria-label="Search time">
              {(Object.keys(SEARCH_OPTIONS) as Search[]).map((k) => {
                const on = (setup.search ?? 'standard') === k;
                const o = SEARCH_OPTIONS[k];
                return (
                  <button
                    key={k}
                    role="radio"
                    aria-checked={on}
                    title={o.help}
                    onClick={() => setSetup({ search: k })}
                    className={clsx(
                      'rounded-md px-3 py-1.5 text-left text-xs transition-all duration-200',
                      on ? 'bg-surface font-semibold text-brand-700 shadow-sm' : 'text-slate-600 hover:text-slate-900',
                    )}
                  >
                    {o.label}
                    <span className={clsx('ml-1 tabular-nums', on ? 'text-brand-500' : 'text-slate-400')}>
                      {o.seconds < 60 ? `${o.seconds} s` : `${o.seconds / 60} min`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <section className="card p-5">
          <SectionTitle
            title="3 · Who is here today?"
            sub="Tap to mark absent. Floaters and trainees can be added to the pool."
            right={
              <span className="text-xs text-slate-500">
                <b className="text-slate-900">{present}</b> available
              </span>
            }
          />
          <div className="flex flex-wrap gap-2">
            {state.operators.map((o) => {
              const on = !!state.present[o.id];
              return (
                <button
                  key={o.id}
                  onClick={() => togglePresent(o.id)}
                  aria-pressed={on}
                  title={`${o.id} · grade ${o.grade}`}
                  className={clsx(
                    'flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-xs transition-all duration-200 active:scale-95',
                    on ? 'border-slate-200 bg-surface text-slate-800 hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-sm' : 'border-dashed border-slate-300 bg-slate-50 text-slate-400 opacity-80 hover:opacity-100',
                  )}
                >
                  <span className={clsx('grid h-6 w-6 place-items-center rounded-full text-[10px] font-semibold transition-colors duration-200', on ? 'bg-brand-100 text-brand-700' : 'bg-slate-200 text-slate-400')}>
                    {initials(o.name)}
                  </span>
                  <span className={clsx(!on && 'line-through')}>{o.name}</span>
                  {KIND_LABEL[o.kind] && <span className="rounded bg-lavender-100 px-1 text-[10px] text-violet-700">{KIND_LABEL[o.kind]}</span>}
                </button>
              );
            })}
          </div>
        </section>

        <section className="card p-5">
          <button className="flex w-full items-center justify-between text-left" onClick={() => setRulesOpen((v) => !v)} aria-expanded={rulesOpen}>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Rules & assumptions</h2>
              <p className="text-xs text-slate-500">Defaults come from Factory settings. Change them here for this run only.</p>
            </div>
            <ChevronDown className={clsx('h-4 w-4 text-slate-400 transition', rulesOpen && 'rotate-180')} aria-hidden />
          </button>
          {rulesOpen && (
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <Field label="Efficiency basis" hint="Workbook uses 100%; skill basis is more realistic">
                <select className="input" value={setup.basis} onChange={(e) => setSetup({ basis: e.target.value as 'skill' | 'standard' })}>
                  <option value="skill">Skill-level efficiency</option>
                  <option value="standard">100% standard (workbook)</option>
                </select>
              </Field>
              <Field label="Lowest skill level allowed">
                <select className="input" value={s.minSkillLevel} onChange={(e) => setRules({ minSkillLevel: Number(e.target.value) })}>
                  {[1, 2, 3].map((l) => (
                    <option key={l} value={l}>
                      Level {l}
                      {l === 1 ? ' (trainees)' : ''}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Max operations per operator">{num('maxOpsPerOperator', 1, 6)}</Field>
              <Field label="Max machine types per operator">{num('maxMachineTypesPerOperator', 1, 3)}</Field>
              <Field label="Max operators sharing one operation">{num('maxOperatorsPerOperation', 1, 6)}</Field>
              <Field label="Smallest useful share (min/h)">{num('minShareMinutes', 0, 30)}</Field>
            </div>
          )}
        </section>
      </div>

      <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
        <section className="card p-5">
          <SectionTitle title="Ready to run?" sub={blocking ? `${blocking} item${blocking > 1 ? 's' : ''} will affect the result` : 'Checks before the optimiser runs'} />
          <ul className="stagger space-y-3">
            {checks.map((c) => (
              <li key={c.title} className="flex gap-3">
                <span
                  className={clsx(
                    'mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full',
                    c.ok ? 'bg-emerald-100 text-emerald-600' : c.tone === 'red' ? 'bg-rose-100 text-rose-600' : c.tone === 'violet' ? 'bg-lavender-100 text-violet-600' : 'bg-amber-100 text-amber-600',
                  )}
                >
                  {c.ok ? <Check className="h-3 w-3" aria-hidden /> : <AlertTriangle className="h-3 w-3" aria-hidden />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-slate-800">{c.title}</div>
                  <div className="text-xs text-slate-500">{c.text}</div>
                </div>
                {!c.ok && c.action === 'confirm-eff' && (
                  <ConfirmEfficiencyButton who={who} className="btn-ghost btn-sm self-start text-brand-700">
                    {c.cta}
                  </ConfirmEfficiencyButton>
                )}
                {!c.ok && c.go && (
                  <Link className="btn-ghost btn-sm self-start text-brand-700" to={c.go}>
                    {c.cta}
                  </Link>
                )}
              </li>
            ))}
          </ul>
          <div className={clsx('mt-4 rounded-lg p-3 text-xs', estimate ? 'bg-lavender-50 text-violet-800' : 'bg-emerald-50 text-emerald-800')}>
            {estimate ? (
              <>
                <b>Run mode: Estimate.</b> Good for exploring. To approve a plan, confirm the skill efficiencies first.
              </>
            ) : (
              <>
                <b>Run mode: Production.</b> Results can be sent for approval.
              </>
            )}
          </div>
          <button className="btn-primary mt-4 w-full py-2.5" onClick={run} disabled={!present}>
            <Play className="h-4 w-4" aria-hidden /> Run optimiser
          </button>
          <p className="mt-2 text-center text-[11px] text-slate-500">Takes a few seconds. Nothing changes on the floor until a plan is approved and activated.</p>
          <p className="mt-3 border-t border-slate-100 pt-3 text-[11px] text-slate-400">
            Level efficiencies: {[1, 2, 3, 4].map((l) => `L${l} ${pct((s[`effLevel${l}` as 'effLevel1'] ?? 0) / 100)}`).join(' · ')} · {fmt(availMinutes(state), 0)} min/day
          </p>
        </section>
      </aside>
    </div>
  );
}
