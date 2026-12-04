/**
 * Data → Machine capacity. How many machines of each type a line has. The optimiser will never plan more stations
 * of a type than this. Until balancing plans exist, "Style needs" shows what the line's current style uses.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, Cpu, RotateCcw } from 'lucide-react';
import clsx from 'clsx';
import { Badge, EmptyState, PageHeader, Spinner, type Tone } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api, ApiError, errorMessage, qs } from '@/lib/api';
import { fmt, plural } from '@/lib/format';
import { masterKeys, useOptions } from '@/features/master/master-api';
import { masterPath } from '@/features/master/nav';
import { useCan } from '@/features/auth/auth-api';

type Status = 'MANUAL' | 'SHORT' | 'IN_USE' | 'SPARE' | 'NONE';

interface MachineRow {
  id: number;
  code: string;
  name: string;
  stitchClass: string | null;
  isManual: boolean;
  available: number | null;
  styleOps: number;
  styleSmv: number;
  status: Status;
}

interface Capacity {
  line: { id: number; code: string; name: string; factory: { code: string; name: string } };
  style: { id: number; code: string; product: string | null } | null;
  machines: MachineRow[];
  styleOpsWithoutMachine: number;
  totalMachines: number;
}

interface Spelling {
  spelling: string;
  code: string | null;
  rows: number;
  lastSeen: string;
  fileName: string;
  /** Only helper / QC rows use it: they need no machine. */
  onlyTables: boolean;
  machine: { id: number; code: string; name: string; isActive: boolean } | null;
}

const keys = {
  capacity: (lineId: number) => [...masterKeys.all, 'machine-capacity', lineId] as const,
  spellings: () => [...masterKeys.all, 'machine-capacity', 'spellings'] as const,
};

const STATUS: Record<Exclude<Status, 'MANUAL'>, [string, Tone, string]> = {
  SHORT: ['Short', 'red', 'The style needs this type but the line has none'],
  IN_USE: ['Needed by style', 'brand', 'The current style has operations on this type'],
  SPARE: ['Spare', 'green', 'The line has these but the current style does not use them'],
  NONE: ['—', 'slate', ''],
};

export function MachineCapacityPage() {
  const [params, setParams] = useSearchParams();
  const lines = useOptions('lines');
  const lineId = Number(params.get('lineId')) || (lines.data?.[0]?.value as number | undefined) || null;

  useEffect(() => {
    document.title = 'Machine capacity · LineIQ';
  }, []);

  return (
    <>
      <PageHeader
        eyebrow="Data"
        title="Machine capacity"
        description="How many machines of each type a line has. The optimiser never plans more stations of a type than you have here."
        actions={
          <>
            <select
              className="input w-56"
              aria-label="Line"
              value={lineId ?? ''}
              onChange={(e) => setParams(e.target.value ? { lineId: e.target.value } : {}, { replace: true })}
            >
              {!lines.data?.length && <option value="">No lines</option>}
              {lines.data?.map((o) => <option key={o.value} value={String(o.value)}>{o.label}</option>)}
            </select>
            <Link className="btn-secondary" to={masterPath('machine-types')}>
              <Cpu className="h-4 w-4" aria-hidden /> Manage machine types
            </Link>
          </>
        }
      />
      {lines.isPending ? (
        <div className="card grid place-items-center p-12"><Spinner /></div>
      ) : !lineId ? (
        <div className="card">
          <EmptyState title="No lines yet" body="Add a line in Master setup first, then set its machines here." action={<Link className="btn-primary" to={masterPath('lines')}>Add a line</Link>} />
        </div>
      ) : (
        <CapacityTable key={lineId} lineId={lineId} />
      )}
      <Spellings />
    </>
  );
}

/* ---------------- counts ---------------- */

function CapacityTable({ lineId }: { lineId: number }) {
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: keys.capacity(lineId),
    queryFn: () => api.get<{ data: Capacity }>(`/machine-capacity${qs({ lineId })}`).then((r) => r.data),
  });
  const [draft, setDraft] = useState<Record<number, string>>({});
  const mayEdit = useCan()('machine-capacity', 'edit');
  const save = useMutation({
    mutationFn: (counts: Record<number, number>) => api.put<{ data: { saved: number } }>(`/machine-capacity/${lineId}`, { counts }),
    onSuccess: async () => {
      setDraft({});
      await qc.invalidateQueries({ queryKey: keys.capacity(lineId) });
    },
  });

  const machines = useMemo(() => q.data?.machines.filter((m) => !m.isManual) ?? [], [q.data]);
  const manual = useMemo(() => q.data?.machines.filter((m) => m.isManual) ?? [], [q.data]);
  const changed = machines.filter((m) => m.id in draft && Number(draft[m.id] || 0) !== (m.available ?? 0));
  const invalid = Object.values(draft).some((v) => v !== '' && (!/^\d+$/.test(v) || Number(v) > 999));

  // warn before leaving with unsaved counts
  useEffect(() => {
    if (!changed.length) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed.length]);

  if (q.isPending) return <div className="card grid place-items-center p-12"><Spinner /></div>;
  if (q.error) return <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{errorMessage(q.error)}</p>;
  const d = q.data;
  const fieldErrors = save.error instanceof ApiError ? save.error.fields : {};
  const short = machines.filter((m) => m.status === 'SHORT');

  const submit = () =>
    save.mutate(Object.fromEntries(changed.map((m) => [m.id, Number(draft[m.id] || 0)])), {
      onSuccess: () => toast(`Machine counts of ${d.line.code} saved (${plural(changed.length, 'type')})`),
    });

  return (
    <section className="mb-6 space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
        <span>
          <b className="text-slate-900">{d.line.code}</b> · {d.line.name} · {d.line.factory.name}
        </span>
        <Badge>{plural(d.totalMachines, 'machine')}</Badge>
        {d.style ? (
          <Badge tone="brand">Running style {d.style.code}{d.style.product ? ` · ${d.style.product}` : ''}</Badge>
        ) : (
          <Badge tone="amber">No current style: set one on the Lines page to see what it needs</Badge>
        )}
      </div>

      {(short.length > 0 || d.styleOpsWithoutMachine > 0) && (
        <div className="flex gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <div>
            {short.length > 0 && (
              <p>
                Style {d.style?.code} has operations on {short.map((m) => m.code).join(', ')}, but {d.line.code} has none of
                {short.length === 1 ? ' that type' : ' those types'}. Enter the count below, or the line cannot run this style.
              </p>
            )}
            {d.styleOpsWithoutMachine > 0 && (
              <p>
                {plural(d.styleOpsWithoutMachine, 'sewing operation')} of style {d.style?.code} {d.styleOpsWithoutMachine === 1 ? 'has' : 'have'} no machine yet.{' '}
                <Link className="font-medium underline" to={`${masterPath('operations')}?styleId=${d.style?.id}`}>Set them on Operations</Link>
              </p>
            )}
          </div>
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead className="bg-slate-50">
              <tr>
                <th className="th">Type</th>
                <th className="th">Description</th>
                <th className="th w-40">Available on {d.line.code}</th>
                <th className="th text-right" title="Sewing and finishing operations of the current style on this machine type">Style needs</th>
                <th className="th text-right">Style SMV</th>
                <th className="th">Status</th>
              </tr>
            </thead>
            <tbody>
              {!machines.length && (
                <tr>
                  <td className="td py-8 text-center text-slate-500" colSpan={6}>
                    No machine types yet. <Link className="text-brand-700 underline" to={masterPath('machine-types')}>Add them in Master setup</Link>.
                  </td>
                </tr>
              )}
              {machines.map((m) => {
                const value = draft[m.id] ?? String(m.available ?? 0);
                const isChanged = m.id in draft && Number(draft[m.id] || 0) !== (m.available ?? 0);
                const now = Number(value || 0);
                const status: Exclude<Status, 'MANUAL'> = m.styleOps && !now ? 'SHORT' : m.styleOps ? 'IN_USE' : now ? 'SPARE' : 'NONE';
                const err = fieldErrors[String(m.id)];
                return (
                  <tr key={m.id} className={clsx('border-t border-slate-100', isChanged && 'bg-brand-50/40')}>
                    <td className="td font-mono font-semibold">{m.code}</td>
                    <td className="td">
                      {m.name}
                      {m.stitchClass && <span className="ml-1 text-xs text-slate-400">[{m.stitchClass}]</span>}
                    </td>
                    <td className="td">
                      <input
                        type="number"
                        min={0}
                        max={999}
                        step={1}
                        className={clsx('input w-24 tabular-nums', err && 'input-error')}
                        value={value}
                        disabled={!mayEdit}
                        onChange={(e) => setDraft((cur) => ({ ...cur, [m.id]: e.target.value }))}
                        aria-label={`${m.code} available on ${d.line.code}`}
                        aria-invalid={err ? true : undefined}
                      />
                      {err && <p className="mt-1 text-xs text-rose-600">{err}</p>}
                    </td>
                    <td className="td text-right tabular-nums">{m.styleOps ? plural(m.styleOps, 'op') : '—'}</td>
                    <td className="td text-right tabular-nums">{m.styleOps ? fmt(m.styleSmv, 4) : '—'}</td>
                    <td className="td">
                      {status !== 'NONE' && (
                        <span title={STATUS[status][2]}>
                          <Badge tone={STATUS[status][1]}>{STATUS[status][0]}</Badge>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {manual.map((m) => (
                <tr key={m.id} className="border-t border-slate-100 text-slate-500">
                  <td className="td font-mono">{m.code}</td>
                  <td className="td">{m.name}</td>
                  <td className="td text-xs">Manual workplace · no limit</td>
                  <td className="td text-right tabular-nums">{m.styleOps ? plural(m.styleOps, 'op') : '—'}</td>
                  <td className="td text-right tabular-nums">{m.styleOps ? fmt(m.styleSmv, 4) : '—'}</td>
                  <td className="td" />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3">
          <span className="text-xs text-slate-500">
            {changed.length ? `${plural(changed.length, 'count')} changed, not saved` : 'Plan and proposal usage will appear here once Line balancing is built.'}
          </span>
          {mayEdit && <div className="flex gap-2">
            <button className="btn-ghost btn-sm" disabled={!changed.length || save.isPending} onClick={() => { setDraft({}); save.reset(); }}>
              <RotateCcw className="h-4 w-4" aria-hidden /> Discard
            </button>
            <button className="btn-primary" disabled={!changed.length || invalid || save.isPending} onClick={submit}>
              {save.isPending ? <Spinner className="border-white/40 border-t-white" /> : <Check className="h-4 w-4" aria-hidden />}
              Save counts
            </button>
          </div>}
        </div>
      </div>
      {save.error && !Object.keys(fieldErrors).length && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{errorMessage(save.error)}</p>}
    </section>
  );
}

/* ---------------- workbook spellings ---------------- */

function Spellings() {
  const q = useQuery({
    queryKey: keys.spellings(),
    queryFn: () => api.get<{ data: Spelling[] }>('/machine-capacity/spellings').then((r) => r.data),
  });
  const unmatched = q.data?.filter((s) => !s.machine && !s.onlyTables).length ?? 0;

  return (
    <section className="card p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Workbook spellings</h2>
          <p className="mt-0.5 max-w-2xl text-xs text-slate-500">
            Machine names found in imported bulletins. The factory code is dropped and the next word is the machine code
            ("CAL 4OL Machine [514]" → 4OL). A code that is not a machine type is never guessed: add the type, then re-check the import.
          </p>
        </div>
        {unmatched > 0 && <Badge tone="amber">{unmatched} not matched</Badge>}
      </div>
      {q.isPending ? (
        <div className="grid place-items-center py-6"><Spinner /></div>
      ) : q.error ? (
        <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{errorMessage(q.error)}</p>
      ) : !q.data.length ? (
        <p className="text-sm text-slate-500">
          No bulletin imports yet. <Link className="text-brand-700 underline" to="/imports">Import an OB GSD workbook</Link> to see its machine spellings here.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full max-w-4xl">
            <thead>
              <tr className="border-b border-slate-100">
                <th className="th pl-0">Spelling in Excel</th>
                <th className="th">Code read</th>
                <th className="th">Maps to</th>
                <th className="th text-right">Rows</th>
                <th className="th">Status</th>
              </tr>
            </thead>
            <tbody>
              {q.data.map((s) => (
                <tr key={s.spelling} className="border-b border-slate-50">
                  <td className="td pl-0 font-mono text-xs" title={`Last seen in ${s.fileName}`}>{s.spelling}</td>
                  <td className="td font-mono text-xs">{s.code ?? '—'}</td>
                  <td className="td">{s.machine ? <span><b className="font-mono text-xs">{s.machine.code}</b> · {s.machine.name}</span> : '—'}</td>
                  <td className="td text-right tabular-nums">{s.rows}</td>
                  <td className="td">
                    {s.machine ? (
                      s.machine.isActive ? <Badge tone="green">Matched</Badge> : <Badge tone="amber">Type is inactive</Badge>
                    ) : s.onlyTables ? (
                      <span title="Only helper and QC operations use it; they need no machine">
                        <Badge>Not needed (helper / QC)</Badge>
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <Badge tone="amber">Not in machine types</Badge>
                        <Link className="text-xs text-brand-700 underline" to={masterPath('machine-types')}>Add type</Link>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
