/**
 * Admin → Factory settings: the business rules every line of a factory uses (shift, planning, skill-level
 * efficiencies, balancing rule defaults). Admins edit; everyone else reads. Every change is logged.
 * Skill-level efficiencies are assumptions until an admin confirms them; changing one clears the confirmation.
 * Settings are versioned: each save adds a version and old versions never change, so past results keep theirs.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, History, Info, Lock, RotateCcw, ShieldCheck } from 'lucide-react';
import clsx from 'clsx';
import { Badge, EmptyState, PageHeader, Spinner } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, ApiError, errorMessage, qs } from '@/lib/api';
import { fmt } from '@/lib/format';
import { useMe } from '@/features/auth/auth-api';
import { useOptions } from '@/features/master/master-api';

type Field =
  | 'hoursPerDay'
  | 'breakMinutes'
  | 'planEfficiency'
  | 'rampUp'
  | 'effLevel1'
  | 'effLevel2'
  | 'effLevel3'
  | 'effLevel4'
  | 'minSkillLevel'
  | 'maxOpsPerOperator'
  | 'maxMachineTypesPerOperator'
  | 'maxOperatorsPerOperation'
  | 'minShareMinutes';

type Values = Record<Exclude<Field, 'rampUp'>, number> & { rampUp: number[] };

interface Settings {
  factory: { id: number; code: string; name: string };
  values: Values;
  saved: boolean;
  availableMinutes: number;
  efficiencyConfirmed: { at: string; by: string | null } | null;
  updated: { at: string; by: string | null } | null;
  canEdit: boolean;
  version: { id: number; version: number } | null;
  versions: Version[];
}

/** One saved version. Versions are never changed: anything calculated from settings keeps the version it used. */
interface Version {
  id: number;
  version: number;
  at: string;
  by: string | null;
  values: Values;
  availableMinutes: number;
  efficiencyConfirmed: { at: string; by: string | null } | null;
  changes: { id: number; field: string; label: string; from: string | null; to: string | null }[];
}

const EFF: Field[] = ['effLevel1', 'effLevel2', 'effLevel3', 'effLevel4'];
const key = (factoryId: number) => ['settings', factoryId] as const;

/** Form text for each field (inputs hold strings while typing). */
type Draft = Record<Field, string>;
const toDraft = (v: Values): Draft =>
  Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Array.isArray(x) ? x.join(', ') : String(x)])) as Draft;
const parseRamp = (s: string) =>
  s
    .split(/[,\s]+/)
    .filter(Boolean)
    .map(Number);

export function FactorySettingsPage() {
  const me = useMe();
  const factories = useOptions('factories');
  const [params, setParams] = useSearchParams();
  const factoryId =
    Number(params.get('factoryId')) || me.data?.factory?.id || (factories.data?.[0]?.value as number | undefined) || null;

  useEffect(() => {
    document.title = 'Factory settings · LineIQ';
  }, []);

  return (
    <>
      <PageHeader
        eyebrow="Admin"
        title="Factory settings"
        description="Values every line of the factory uses. Changes are logged; balancing results only count as final once the IE team confirms the skill-level efficiencies."
        actions={
          (factories.data?.length ?? 0) > 1 && (
            <select
              className="input w-56"
              aria-label="Factory"
              value={factoryId ?? ''}
              onChange={(e) => setParams({ factoryId: e.target.value }, { replace: true })}
            >
              {factories.data?.map((o) => <option key={o.value} value={String(o.value)}>{o.label}</option>)}
            </select>
          )
        }
      />
      {factories.isPending || me.isPending ? (
        <div className="card grid place-items-center p-12"><Spinner /></div>
      ) : !factoryId ? (
        <div className="card"><EmptyState title="No factories yet" body="Add a factory in Master setup first." /></div>
      ) : (
        <SettingsForm key={factoryId} factoryId={factoryId} />
      )}
    </>
  );
}

function SettingsForm({ factoryId }: { factoryId: number }) {
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: key(factoryId),
    queryFn: () => api.get<{ data: Settings }>(`/settings${qs({ factoryId })}`).then((r) => r.data),
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => {
    if (q.data && !draft) setDraft(toDraft(q.data.values));
  }, [q.data, draft]);

  const save = useMutation({
    mutationFn: (body: Partial<Record<Field, number | number[]>>) =>
      api.put<{ data: Settings & { changed: number } }>(`/settings/${factoryId}`, body).then((r) => r.data),
    onSuccess: (d) => {
      qc.setQueryData(key(factoryId), d);
      setDraft(toDraft(d.values));
    },
  });
  const confirm = useMutation({
    mutationFn: (value: boolean) => api.post<{ data: Settings }>(`/settings/${factoryId}/confirm`, { confirm: value }).then((r) => r.data),
    onSuccess: (d, value) => {
      qc.setQueryData(key(factoryId), d);
      toast(value ? 'Skill-level efficiencies confirmed' : 'Confirmation revoked');
    },
  });

  const changed = useMemo(() => {
    if (!q.data || !draft) return [] as Field[];
    const saved = toDraft(q.data.values);
    return (Object.keys(draft) as Field[]).filter((f) =>
      f === 'rampUp' ? parseRamp(draft[f]).join(',') !== parseRamp(saved[f]).join(',') : Number(draft[f]) !== Number(saved[f]) || draft[f].trim() === '',
    );
  }, [q.data, draft]);

  useEffect(() => {
    if (!changed.length) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed.length]);

  if (q.isPending || !draft) return <div className="card grid place-items-center p-12"><Spinner /></div>;
  if (q.error) return <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{errorMessage(q.error)}</p>;
  const d = q.data;
  const ro = !d.canEdit;
  const errors = save.error instanceof ApiError ? save.error.fields : {};
  const effChanged = changed.some((f) => EFF.includes(f));
  const hours = Number(draft.hoursPerDay) || 0;
  const avail = hours * 60 - (Number(draft.breakMinutes) || 0);

  const set = (f: Field) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setDraft({ ...draft, [f]: e.target.value });
  const submit = () =>
    save.mutate(
      Object.fromEntries(changed.map((f) => [f, f === 'rampUp' ? parseRamp(draft[f]) : draft[f].trim() === '' ? NaN : Number(draft[f])])),
      {
        onSuccess: (r) =>
          toast(r.changed ? `Saved as version ${r.version?.version}: ${r.changed} setting${r.changed === 1 ? '' : 's'} changed${effChanged && d.efficiencyConfirmed ? ': efficiency confirmation cleared' : ''}` : 'Nothing changed'),
      },
    );

  const num = (f: Field, props: { step?: number; min?: number; max?: number; suffix?: string } = {}) => (
    <div className="relative">
      <input
        type="number"
        className={clsx('input tabular-nums', props.suffix && 'pr-12', errors[f] && 'input-error')}
        step={props.step ?? 1}
        min={props.min}
        max={props.max}
        value={draft[f]}
        onChange={set(f)}
        disabled={ro}
        aria-invalid={errors[f] ? true : undefined}
      />
      {props.suffix && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-slate-400">{props.suffix}</span>}
    </div>
  );

  return (
    <div className="space-y-6 pb-20">
      {ro && (
        <div className="flex items-center gap-2 rounded-lg bg-slate-100 p-3 text-sm text-slate-700">
          <Lock className="h-4 w-4" aria-hidden /> Only an administrator can change these settings.
        </div>
      )}
      {!d.saved && !ro && (
        <div className="flex items-center gap-2 rounded-lg bg-brand-50 p-3 text-sm text-brand-900">
          <Info className="h-4 w-4" aria-hidden /> {d.factory.name} still uses the defaults from the IE workbook. Save to make them its own.
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Shift" aside={<Badge tone="brand">{fmt(avail)} min available per day</Badge>}>
          <Field label="Working hours per day" error={errors.hoursPerDay}>{num('hoursPerDay', { step: 0.25, min: 1, max: 24, suffix: 'h' })}</Field>
          <Field label="Breaks & planned downtime" error={errors.breakMinutes} hint="Deducted from the working time. The workbook uses 9 h with no breaks.">
            {num('breakMinutes', { step: 5, min: 0, max: 600, suffix: 'min' })}
          </Field>
        </Section>

        <Section title="Planning">
          <Field label="Plan efficiency" error={errors.planEfficiency} hint="Used for plan targets (workbook: 80 %).">
            {num('planEfficiency', { min: 10, max: 100, suffix: '%' })}
          </Field>
          <Field label="Ramp-up ladder" error={errors.rampUp} hint="% of target on day 1, 2, 3… of a new style, comma separated.">
            <input className={clsx('input', errors.rampUp && 'input-error')} value={draft.rampUp} onChange={set('rampUp')} disabled={ro} />
          </Field>
        </Section>
      </div>

      <Section
        title="Skill-level planning efficiency"
        sub="How fast an operator at each skill level is assumed to work, as a share of standard. These drive every estimate, and are the cut-offs the mobile skill assessment uses to propose a level (performance ≥ L4 value → L4, and so on)."
        aside={
          d.efficiencyConfirmed ? (
            <Badge tone="green">Confirmed by {d.efficiencyConfirmed.by ?? 'a removed user'} · {new Date(d.efficiencyConfirmed.at).toLocaleDateString()}</Badge>
          ) : (
            <Badge tone="violet">Assumption, not confirmed</Badge>
          )
        }
        wide
      >
        <div className="grid gap-4 sm:col-span-2 sm:grid-cols-4">
          {EFF.map((f, i) => (
            <Field key={f} label={`Level ${i + 1}`} error={errors[f]}>{num(f, { min: 5, max: 120, suffix: '%' })}</Field>
          ))}
        </div>
        <div className={clsx('flex flex-wrap items-center gap-3 rounded-lg p-3 sm:col-span-2', d.efficiencyConfirmed ? 'bg-emerald-50' : 'bg-lavender-50')}>
          <span className={clsx('flex-1 text-sm', d.efficiencyConfirmed ? 'text-emerald-800' : 'text-violet-800')}>
            {d.efficiencyConfirmed
              ? 'Balancing results based on skill are final. Changing a value clears this confirmation.'
              : 'While these are assumptions, skill-based results are labelled Estimate and cannot be sent for approval.'}
          </span>
          {!ro &&
            (d.efficiencyConfirmed ? (
              <button className="btn-secondary btn-sm" disabled={confirm.isPending} onClick={() => confirm.mutate(false)}>Revoke confirmation</button>
            ) : (
              <button
                className="btn-primary btn-sm"
                disabled={confirm.isPending || effChanged}
                title={effChanged ? 'Save the changed efficiencies first' : undefined}
                onClick={() => confirm.mutate(true)}
              >
                <ShieldCheck className="h-4 w-4" aria-hidden /> Confirm as IE manager
              </button>
            ))}
        </div>
        {confirm.error && <p className="text-sm text-rose-600 sm:col-span-2">{errorMessage(confirm.error)}</p>}
      </Section>

      <Section title="Balancing rules" sub="Defaults for every balancing run. A run can override them for one line." wide>
        <div className="grid gap-4 sm:col-span-2 sm:grid-cols-3">
          <Field label="Lowest skill level allowed" error={errors.minSkillLevel} hint="Operators below this level on an operation are not planned on it.">
            <select className="input" value={draft.minSkillLevel} onChange={set('minSkillLevel')} disabled={ro}>
              {[1, 2, 3, 4].map((l) => <option key={l} value={l}>Level {l}</option>)}
            </select>
          </Field>
          <Field label="Max operations per operator" error={errors.maxOpsPerOperator}>{num('maxOpsPerOperator', { min: 1, max: 6 })}</Field>
          <Field label="Max machine types per operator" error={errors.maxMachineTypesPerOperator}>{num('maxMachineTypesPerOperator', { min: 1, max: 10 })}</Field>
          <Field label="Max operators sharing one operation" error={errors.maxOperatorsPerOperation}>{num('maxOperatorsPerOperation', { min: 1, max: 10 })}</Field>
          <Field label="Smallest useful share" error={errors.minShareMinutes} hint="Shorter pieces of an operator's hour are not planned.">
            {num('minShareMinutes', { min: 0, max: 60, suffix: 'min/h' })}
          </Field>
        </div>
      </Section>

      <VersionHistory versions={d.versions} />

      {!ro && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-surface/95 backdrop-blur lg:pl-[var(--sidebar-w)] transition-[padding] duration-300">
          <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-3 px-4 py-3 lg:px-8">
            <span className="flex-1 text-sm text-slate-600">
              {changed.length
                ? `${changed.length} unsaved change${changed.length === 1 ? '' : 's'}${effChanged && d.efficiencyConfirmed ? ' · saving clears the efficiency confirmation' : ''}`
                : d.updated
                  ? `Version ${d.version?.version} · saved by ${d.updated.by ?? 'a removed user'} on ${new Date(d.updated.at).toLocaleString()}`
                  : 'No changes'}
            </span>
            {save.error && !Object.keys(errors).length && <span className="text-sm text-rose-600">{errorMessage(save.error)}</span>}
            <button
              className="btn-ghost btn-sm"
              disabled={!changed.length || save.isPending}
              onClick={() => {
                setDraft(toDraft(d.values));
                save.reset();
              }}
            >
              <RotateCcw className="h-4 w-4" aria-hidden /> Discard
            </button>
            <button className="btn-primary" disabled={!changed.length || save.isPending} onClick={submit}>
              {save.isPending ? <Spinner className="border-white/40 border-t-white" /> : <Check className="h-4 w-4" aria-hidden />} Save settings
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Section({ title, sub, aside, wide, children }: { title: string; sub?: string; aside?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <section className={clsx('card p-5', wide && 'lg:col-span-2')}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
          {sub && <p className="mt-0.5 max-w-2xl text-xs text-slate-500">{sub}</p>}
        </div>
        {aside}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-xs text-rose-600">{error}</span> : hint && <span className="mt-1 block text-[11px] text-slate-500">{hint}</span>}
    </label>
  );
}

const VALUE_ROWS: [string, (v: Values, minutes: number) => string][] = [
  ['Working hours per day', (v) => `${v.hoursPerDay} h`],
  ['Breaks & planned downtime', (v) => `${v.breakMinutes} min`],
  ['Available per day', (_v, m) => `${fmt(m)} min`],
  ['Plan efficiency', (v) => `${v.planEfficiency} %`],
  ['Ramp-up ladder', (v) => `${v.rampUp.join(', ')} %`],
  ['Skill-level efficiency (1 / 2 / 3 / 4)', (v) => `${v.effLevel1} / ${v.effLevel2} / ${v.effLevel3} / ${v.effLevel4} %`],
  ['Lowest skill level allowed', (v) => `Level ${v.minSkillLevel}`],
  ['Max operations per operator', (v) => String(v.maxOpsPerOperator)],
  ['Max machine types per operator', (v) => String(v.maxMachineTypesPerOperator)],
  ['Max operators sharing one operation', (v) => String(v.maxOperatorsPerOperation)],
  ['Smallest useful share', (v) => `${v.minShareMinutes} min/h`],
];

function VersionHistory({ versions }: { versions: Version[] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <section className="card p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <History className="h-4 w-4 text-slate-400" aria-hidden /> Version history
      </h2>
      <p className="mb-3 mt-0.5 max-w-2xl text-xs text-slate-500">
        Every save adds a version and old versions never change. Balancing plans keep the version they were made with, so a
        later change does not alter their results. Open a version to see every value it had.
      </p>
      {!versions.length ? (
        <p className="text-sm text-slate-500">No versions yet: the defaults are in use until the first save.</p>
      ) : (
        <ul className="divide-y divide-slate-100 border-y border-slate-100">
          {versions.map((v, i) => (
            <li key={v.id}>
              <button
                type="button"
                className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-left text-sm hover:bg-slate-50"
                aria-expanded={open === v.id}
                onClick={() => setOpen(open === v.id ? null : v.id)}
              >
                <span className="w-10 font-mono font-semibold text-slate-900">v{v.version}</span>
                <span className="w-44 whitespace-nowrap text-slate-500">{new Date(v.at).toLocaleString()}</span>
                <span className="w-32 truncate text-slate-700">{v.by ?? (v.version === 1 && !v.changes.length ? 'Defaults' : '—')}</span>
                <span className="min-w-0 flex-1 truncate text-slate-600">
                  {v.changes.length ? v.changes.map((c) => `${c.label}: ${c.from ?? '—'} → ${c.to ?? '—'}`).join(' · ') : 'Starting values'}
                </span>
                {i === 0 && <Badge tone="brand">Current</Badge>}
                {v.efficiencyConfirmed ? <Badge tone="green">Efficiencies confirmed</Badge> : <Badge tone="violet">Estimate</Badge>}
              </button>
              {open === v.id && (
                <dl className="mb-3 grid gap-x-6 gap-y-1 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-2">
                  {VALUE_ROWS.map(([label, get]) => (
                    <div key={label} className="flex justify-between gap-3">
                      <dt className="text-slate-500">{label}</dt>
                      <dd className="tabular-nums text-slate-900">{get(v.values, v.availableMinutes)}</dd>
                    </div>
                  ))}
                  <div className="flex justify-between gap-3 sm:col-span-2">
                    <dt className="text-slate-500">Efficiency confirmation</dt>
                    <dd className="text-slate-900">
                      {v.efficiencyConfirmed
                        ? `Confirmed by ${v.efficiencyConfirmed.by ?? 'a removed user'} on ${new Date(v.efficiencyConfirmed.at).toLocaleDateString()}`
                        : 'Not confirmed (assumption)'}
                    </dd>
                  </div>
                </dl>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
