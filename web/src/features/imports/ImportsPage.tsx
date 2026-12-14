/**
 * Data → Excel imports. Upload an IE workbook (OB GSD operation bulletin or skill matrix), decide every problem
 * it has, then save it. Nothing is written to the masters until "Save import".
 */
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, FileSpreadsheet, Info, RefreshCw, Trash2, Upload } from 'lucide-react';
import clsx from 'clsx';
import { Badge, EmptyState, PageHeader, Spinner, type Tone } from '@/components/ui';
import { useToast } from '@/components/toast';
import { errorMessage } from '@/lib/api';
import { fmt, plural } from '@/lib/format';
import { masterPath } from '@/features/master/nav';
import { sequencePath } from '@/features/sequence/sequence-api';
import { useOptions } from '@/features/master/master-api';
import { SkillImportPreview } from '@/features/skill-matrix/SkillImportPreview';
import type { Resolution } from '@/features/skill-matrix/skill-matrix-api';
import {
  importKeys,
  importsApi,
  useImport,
  useImportMutation,
  useImports,
  type BulletinRow,
  type BulletinSummary,
  type Category,
  type Decision,
  type ImportDetail,
  type ImportKind,
  type ImportStatus,
  type Issue,
  type SkillSummary,
} from './imports-api';
import { useCan } from '@/features/auth/auth-api';

const KIND_LABEL: Record<ImportKind, string> = { OPERATION_BULLETIN: 'Operation bulletin', SKILL_MATRIX: 'Skill matrix' };
const STATUS: Record<ImportStatus, [string, Tone]> = {
  NEEDS_DECISIONS: ['Needs decisions', 'amber'],
  READY: ['Ready to save', 'brand'],
  COMMITTED: ['Saved', 'green'],
  DISCARDED: ['Discarded', 'slate'],
};

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function ImportsPage() {
  const [params, setParams] = useSearchParams();
  const list = useImports();
  const mayAdd = useCan()('imports', 'add');
  const selectedId = Number(params.get('id')) || list.data?.data[0]?.id || null;
  const select = (id: number | null) => setParams(id ? { id: String(id) } : {}, { replace: true });

  useEffect(() => {
    document.title = 'Excel imports · LineIQ';
  }, []);

  return (
    <>
      <PageHeader
        eyebrow="Data"
        title="Excel imports"
        description="Upload the IE workbooks you already maintain. Nothing is saved until every problem has a decision."
      />
      {mayAdd && <DropZone onUploaded={(d) => select(d.id)} />}

      <div className="grid gap-6 xl:grid-cols-[1fr_1.4fr]">
        <section className="card self-start overflow-hidden">
          <div className="flex items-center justify-between p-5 pb-2">
            <h2 className="text-sm font-semibold text-slate-900">Recent imports</h2>
            {list.isFetching && <Spinner />}
          </div>
          {list.isPending ? (
            <div className="grid place-items-center py-10"><Spinner /></div>
          ) : list.error ? (
            <p className="m-5 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{errorMessage(list.error)}</p>
          ) : !list.data.data.length ? (
            <EmptyState title="No imports yet" body={mayAdd ? 'Drop an OB GSD workbook or a skill matrix above to start.' : 'Nothing has been imported yet.'} />
          ) : (
            <ul className="divide-y divide-slate-100">
              {list.data.data.map((i) => (
                <li key={i.id}>
                  <button
                    onClick={() => select(i.id)}
                    className={clsx('flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-slate-50', i.id === selectedId && 'bg-brand-50/50')}
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-600">
                      <FileSpreadsheet className="h-4 w-4" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-slate-800">{i.fileName}</div>
                      <div className="truncate text-xs text-slate-500">
                        {KIND_LABEL[i.kind]}{i.label ? ` · ${i.label}` : ''} · {plural(i.rows, 'row')} · {when(i.createdAt)} · {i.createdBy}
                      </div>
                    </div>
                    <Badge tone={STATUS[i.status][1]}>{STATUS[i.status][0]}</Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {selectedId ? <Review key={selectedId} id={selectedId} onGone={() => select(null)} /> : <div />}
      </div>
    </>
  );
}

/* ---------------- upload ---------------- */

function DropZone({ onUploaded }: { onUploaded: (d: ImportDetail) => void }) {
  const [over, setOver] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const upload = useImportMutation(importsApi.upload);

  const send = (file: File | undefined) => {
    if (!file || upload.isPending) return;
    setFileName(file.name);
    upload.mutate(file, { onSuccess: onUploaded });
    if (input.current) input.current.value = '';
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    send(e.dataTransfer.files[0]);
  };

  return (
    <div className="mb-6">
      <label
        className={clsx(
          'flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed bg-surface px-6 py-10 text-center transition',
          over ? 'border-brand-500 bg-brand-50/50' : 'border-slate-300 hover:border-brand-400 hover:bg-brand-50/30',
          upload.isPending && 'pointer-events-none opacity-70',
        )}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <span className="grid h-12 w-12 place-items-center rounded-full bg-brand-50 text-brand-600">
          {upload.isPending ? <Spinner className="h-6 w-6" /> : <Upload className="h-6 w-6" aria-hidden />}
        </span>
        <span className="mt-3 text-sm font-semibold text-slate-800">
          {upload.isPending ? `Checking ${fileName}…` : 'Drop an Excel workbook here, or click to browse'}
        </span>
        <span className="mt-1 text-xs text-slate-500">
          Operation bulletin (the workbook's OB GSD sheet) · Skill matrix · The type is detected from the file's contents
        </span>
        <input
          ref={input}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          onChange={(e) => send(e.target.files?.[0])}
        />
      </label>
      {upload.error && (
        <p className="mt-3 flex gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-700" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {fileName}: {errorMessage(upload.error)}
        </p>
      )}
    </div>
  );
}

/* ---------------- review ---------------- */

function Review({ id, onGone }: { id: number; onGone: () => void }) {
  const toast = useToast();
  const can = useCan();
  const [mayAdd, mayEdit, mayDelete] = [can('imports', 'add'), can('imports', 'edit'), can('imports', 'delete')];
  const q = useImport(id);
  const update = useImportMutation((body: Parameters<typeof importsApi.update>[1]) => importsApi.update(id, body));
  const recheck = useImportMutation(() => importsApi.recheck(id));
  const commit = useImportMutation(() => importsApi.commit(id), { invalidateMaster: true });
  const qc = useQueryClient();
  const discard = useMutation({
    mutationFn: () => importsApi.discard(id),
    onSuccess: async () => {
      qc.removeQueries({ queryKey: importKeys.detail(id) });
      await qc.invalidateQueries({ queryKey: importKeys.list() });
    },
  });

  if (q.isPending) return <section className="card grid place-items-center p-10"><Spinner /></section>;
  if (q.error) return <section className="card p-5"><p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{errorMessage(q.error)}</p></section>;
  const d = q.data;
  const busy = update.isPending || recheck.isPending || commit.isPending || discard.isPending;
  const error = update.error ?? recheck.error ?? commit.error ?? discard.error;
  // Decisions and options can only be changed with edit access.
  const locked = busy || !mayEdit;
  const open = d.issues.filter((i) => !i.decision).length;
  const fix = d.issues.filter((i) => i.decision === 'fix').length;
  const committed = d.status === 'COMMITTED';

  const decide = (issueId: string, decision: Decision | null, value?: string) => update.mutate({ decisions: { [issueId]: { decision, value: value ?? null } } });
  const decideAll = (issues: Issue[], decision: Decision) =>
    update.mutate({ decisions: Object.fromEntries(issues.map((i) => [i.id, { decision, value: null }])) });

  const save = () =>
    commit.mutate(undefined, {
      onSuccess: (r) => toast(resultText(r)),
    });

  return (
    <section className="card self-start p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-slate-900">{d.fileName}</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {KIND_LABEL[d.kind]}{d.summary.label ? ` · ${d.summary.label}` : ''} · {plural(d.errors, 'error')} · {plural(d.warnings, 'warning')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {busy && <Spinner />}
          <Badge tone={STATUS[d.status][1]}>{STATUS[d.status][0]}</Badge>
        </div>
      </div>

      {error && <p className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700" role="alert">{errorMessage(error)}</p>}

      {committed ? (
        <Committed d={d} />
      ) : (
        <>
          {d.kind === 'SKILL_MATRIX' && <SkillSettings d={d} busy={locked} onChange={(options) => update.mutate({ options })} />}
          {d.kind === 'OPERATION_BULLETIN' && <HeadcountSettings d={d} busy={locked} onChange={(options) => update.mutate({ options })} />}

          {d.issues.length > 0 && (
            <>
              <BulkBar issues={d.issues} busy={locked} onDecideAll={decideAll} />
              <ul className="space-y-2">
                {d.issues.map((issue) => (
                  <IssueItem key={issue.id} issue={issue} busy={locked} onDecide={decide} />
                ))}
              </ul>
            </>
          )}

          <Notes notes={d.summary.notes} />

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <span className="text-xs text-slate-500">
              {open ? `${open} without a decision` : fix ? `${plural(fix, 'issue')} marked "Fix in workbook": upload the corrected file` : 'Every issue has a decision'}
            </span>
            <div className="flex flex-wrap gap-2">
              {mayDelete && (
                <button
                  className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50"
                  disabled={busy}
                  onClick={() => discard.mutate(undefined, { onSuccess: () => { toast('Import discarded', { tone: 'info' }); onGone(); } })}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden /> Discard
                </button>
              )}
              {mayEdit && (
                <button className="btn-secondary btn-sm" disabled={busy} onClick={() => recheck.mutate(undefined)} title="Check again against the current master data, e.g. after adding a machine type">
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Re-check
                </button>
              )}
              {mayAdd && (
                <button className="btn-primary" disabled={busy || d.status !== 'READY'} onClick={save}>
                  {commit.isPending ? <Spinner className="border-white/40 border-t-white" /> : <Check className="h-4 w-4" aria-hidden />}
                  Save import
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {d.kind === 'OPERATION_BULLETIN' ? (
        <BulletinPreview s={d.summary as BulletinSummary} />
      ) : (
        !committed && (d.summary as SkillSummary).preview && (
          <SkillPreview d={d} busy={locked} onRemap={(columnMap) => update.mutate({ options: { columnMap } })} refreshing={update.isPending} />
        )
      )}
    </section>
  );
}

function resultText(d: ImportDetail) {
  const r = d.result ?? {};
  if (d.kind === 'OPERATION_BULLETIN') {
    const parts = [
      r.created && `${r.created} new`,
      r.updated && `${r.updated} changed`,
      r.removed && `${r.removed} removed`,
      r.noMachine && `${r.noMachine} without a machine`,
    ].filter(Boolean);
    return `Bulletin ${r.styleCode} saved${parts.length ? `: ${parts.join(', ')}` : ''}`;
  }
  return `Skill matrix for ${r.line} saved: ${plural(Number(r.ratingsChanged ?? 0), 'rating')} changed`;
}

/* ---------------- issues ---------------- */

const DECISION_LABEL: Record<Decision, string> = {
  value: 'Use op number',
  blank: 'Import, leave machine blank',
  skip: 'Skip row',
  fix: 'Fix in workbook',
  remove: 'Remove from style',
  keep: 'Keep it',
};

function decidedText(i: Issue) {
  if (i.decision === 'value') return `Op number ${i.value}`;
  if (i.decision === 'blank') return 'Imported without a machine: set it on the Operations page';
  if (i.decision === 'fix') return 'Will fix in workbook and upload again';
  return i.decision ? DECISION_LABEL[i.decision] : '';
}

function IssueItem({ issue: x, busy, onDecide }: { issue: Issue; busy: boolean; onDecide: (id: string, d: Decision | null, value?: string) => void }) {
  const [value, setValue] = useState(x.value ?? '');
  const isError = x.severity === 'error';
  return (
    <li className={clsx('rounded-lg border p-3', x.decision ? 'border-slate-200 bg-slate-50' : isError ? 'border-rose-200' : 'border-amber-200')}>
      <div className="flex items-start gap-2">
        <AlertTriangle className={clsx('mt-0.5 h-4 w-4 shrink-0', x.decision ? 'text-slate-400' : isError ? 'text-rose-600' : 'text-amber-500')} aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="text-sm text-slate-800">{x.text}</div>
          <div className="text-xs text-slate-500">{x.where}</div>
        </div>
      </div>
      {x.options.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-6">
          {x.decision ? (
            <>
              <span className="text-xs font-medium text-slate-600">
                <Check className="mr-1 inline h-3 w-3 text-emerald-600" aria-hidden />
                {decidedText(x)}
              </span>
              <button className="text-xs text-brand-700 underline disabled:opacity-50" disabled={busy} onClick={() => onDecide(x.id, null)}>
                change
              </button>
            </>
          ) : (
            x.options.map((o) =>
              o === 'value' ? (
                <form
                  key={o}
                  className="flex items-center gap-1"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (value.trim()) onDecide(x.id, 'value', value.trim());
                  }}
                >
                  <input
                    className="input w-24 py-1 font-mono text-xs"
                    placeholder="Op no"
                    maxLength={20}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    aria-label="Op number"
                    disabled={busy}
                  />
                  <button type="submit" className="btn-secondary btn-sm" disabled={busy || !value.trim()}>
                    {DECISION_LABEL.value}
                  </button>
                </form>
              ) : (
                <button key={o} className={o === 'fix' ? 'btn-ghost btn-sm' : 'btn-secondary btn-sm'} disabled={busy} onClick={() => onDecide(x.id, o)}>
                  {DECISION_LABEL[o]}
                </button>
              ),
            )
          )}
        </div>
      )}
    </li>
  );
}

/** One click for many issues of the same kind (e.g. every unknown machine). */
function BulkBar({ issues, busy, onDecideAll }: { issues: Issue[]; busy: boolean; onDecideAll: (issues: Issue[], d: Decision) => void }) {
  const groups = (['UNKNOWN_MACHINE', 'MISSING_IN_SHEET'] as const)
    .map((kind) => ({ kind, items: issues.filter((i) => i.kind === kind && !i.decision) }))
    .filter((g) => g.items.length > 1);
  if (!groups.length) return null;
  const title = { UNKNOWN_MACHINE: 'unknown machines', MISSING_IN_SHEET: 'operations missing from the workbook' };
  return (
    <div className="mb-3 space-y-2">
      {groups.map((g) => (
        <div key={g.kind} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <span className="font-medium">All {g.items.length} undecided {title[g.kind]}:</span>
          {g.items[0]!.options.filter((o) => o !== 'value').map((o) => (
            <button key={o} className="btn-secondary btn-sm" disabled={busy} onClick={() => onDecideAll(g.items, o)}>
              {DECISION_LABEL[o]}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

function Notes({ notes }: { notes: string[] }) {
  if (!notes?.length) return null;
  return (
    <div className="mt-4 rounded-lg bg-slate-50 p-3">
      <h3 className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
        <Info className="h-3.5 w-3.5" aria-hidden /> Notes (accepted when you save)
      </h3>
      <ul className="list-disc space-y-0.5 pl-5 text-xs text-slate-600">
        {notes.map((n, i) => <li key={i}>{n}</li>)}
      </ul>
    </div>
  );
}

function Committed({ d }: { d: ImportDetail }) {
  const r = d.result ?? {};
  const link =
    d.kind === 'OPERATION_BULLETIN'
      ? { to: `${masterPath('operations')}?styleId=${r.styleId}`, label: 'Open the operations' }
      : { to: `${masterPath('skill-matrix')}`, label: 'Open the skill matrix' };
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">
      <span>
        <Check className="mr-1 inline h-4 w-4" aria-hidden />
        {resultText(d)}. {d.committedAt && `Saved ${when(d.committedAt)}.`}
      </span>
      <span className="flex gap-3">
        {d.kind === 'OPERATION_BULLETIN' && r.styleId && (
          <Link to={sequencePath(Number(r.styleId))} className="font-medium text-emerald-900 underline">Arrange sequence</Link>
        )}
        <Link to={link.to} className="font-medium text-emerald-900 underline">{link.label}</Link>
      </span>
    </div>
  );
}

/* ---------------- bulletin preview ---------------- */

const CATEGORY: Record<Category, [string, Tone]> = {
  SEWING: ['Sewing', 'brand'],
  HELPER: ['Helper', 'violet'],
  QC: ['QC', 'slate'],
  FINISHING: ['Finishing', 'slate'],
};
const ACTION: Record<BulletinRow['action'], [string, Tone]> = {
  create: ['New', 'green'],
  update: ['Changed', 'amber'],
  same: ['Same', 'slate'],
  skip: ['Skipped', 'red'],
  pending: ['Waiting', 'amber'],
};

function BulletinPreview({ s }: { s: BulletinSummary }) {
  const c = s.counts;
  return (
    <div className="mt-6">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-800">
          Style {s.style.code}
          <span className="ml-2 font-normal text-slate-500">{[s.style.product, s.style.buyer].filter(Boolean).join(' · ')}</span>
          {!s.style.exists && <span className="ml-2"><Badge tone="green">New style</Badge></span>}
        </h3>
        <span className="text-xs text-slate-500">
          Sheet {s.sheet} · balancing SMV {fmt(c.sewingSmv, 4)}
          {s.obd && <> · line SMV {fmt(s.obd.lineSmv, 4)}{s.obd.pitch != null && <> · pitch {fmt(s.obd.pitch, 4)} · REQ EMP {fmt(s.obd.reqEmployees, 1)} · REQ MC's {s.obd.reqMachines}</>}</>}
        </span>
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {c.create > 0 && <Badge tone="green">{c.create} new</Badge>}
        {c.update > 0 && <Badge tone="amber">{c.update} changed</Badge>}
        {c.same > 0 && <Badge>{c.same} same</Badge>}
        {c.skip > 0 && <Badge tone="red">{c.skip} skipped</Badge>}
        {c.pending > 0 && <Badge tone="amber">{c.pending} waiting</Badge>}
        {c.remove > 0 && <Badge tone="red">{c.remove} removed</Badge>}
        {c.noMachine > 0 && <Badge tone="red">{c.noMachine} without machine</Badge>}
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 scroll-thin">
        <table className="w-full min-w-[960px]">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">Seq</th>
              <th className="th">Op</th>
              <th className="th">Operation</th>
              <th className="th">Category</th>
              <th className="th">Machine</th>
              <th className="th text-right">SMV</th>
              <th className="th">Work aids</th>
              <th className="th text-right" title="60 ÷ SMV">100% TGT</th>
              <th className="th text-right" title="SMV ÷ pitch time">MAN LVL</th>
              <th className="th text-right" title="Suggested: MAN LVL in half-person steps adding up to the headcount">REQ EMP</th>
              <th className="th text-right" title="Suggested: REQ EMP rounded up">REQ MC's</th>
              <th className="th text-right" title="REQ EMP ÷ MAN LVL">BLS LVL</th>
              <th className="th">Action</th>
            </tr>
          </thead>
          <tbody>
            {s.preview.map((r) => (
              <tr key={r.rowNo} className={clsx('border-t border-slate-100', (r.action === 'skip' || r.action === 'pending') && 'opacity-60')}>
                <td className="td py-1.5 text-slate-400 tabular-nums">{r.seq ?? '—'}</td>
                <td className="td py-1.5 font-mono text-xs">{r.opNo ?? '—'}</td>
                <td className="td py-1.5">
                  <div className="font-medium text-slate-800">{r.name}</div>
                  {r.section && <div className="text-[11px] text-slate-400">{r.section}</div>}
                </td>
                <td className="td py-1.5"><Badge tone={CATEGORY[r.category][1]}>{CATEGORY[r.category][0]}</Badge></td>
                <td className="td py-1.5" title={r.machineText}>
                  {r.machine ? (
                    <span className="font-mono text-xs">{r.machine.code}</span>
                  ) : r.category === 'HELPER' || r.category === 'QC' ? (
                    <span className="text-slate-400">—</span>
                  ) : (
                    <Badge tone="red">{r.machineCode ? `${r.machineCode}?` : 'Missing'}</Badge>
                  )}
                </td>
                <td className="td py-1.5 text-right tabular-nums">{fmt(r.smv, 4)}</td>
                <td className="td py-1.5 whitespace-nowrap">{r.workAid || <span className="text-slate-400">—</span>}</td>
                <td className="td py-1.5 text-right tabular-nums">{r.target100 == null ? '—' : fmt(r.target100, 1)}</td>
                <td className="td py-1.5 text-right tabular-nums" title={r.inLineSmv === false ? 'Not in the line SMV' : undefined}>
                  {r.manLevel == null ? <span className="text-slate-400">—</span> : fmt(r.manLevel, 2)}
                </td>
                <td className="td py-1.5 text-right tabular-nums">{r.reqEmployees == null ? <span className="text-slate-400">—</span> : fmt(r.reqEmployees, 1)}</td>
                <td className="td py-1.5 text-right tabular-nums">{r.reqMachines ?? <span className="text-slate-400">—</span>}</td>
                <td className="td py-1.5 text-right tabular-nums">
                  {r.balanceLevel == null ? (
                    <span className="text-slate-400">—</span>
                  ) : (
                    <span className={r.balanceLevel < 0.9 ? 'text-rose-600' : r.balanceLevel > 1.1 ? 'text-amber-600' : 'text-emerald-700'}>
                      {fmt(r.balanceLevel * 100, 0)}%
                    </span>
                  )}
                </td>
                <td className="td py-1.5">
                  <span title={r.changes.join(', ')}>
                    <Badge tone={ACTION[r.action][1]}>{ACTION[r.action][0]}</Badge>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Row order is the sewing sequence. Only Sewing operations are balanced; helper, QC and finishing rows are stored for the IE documents.
        Helper and QC operations need no machine.
      </p>
    </div>
  );
}

/**
 * Planned headcount for the OBD. Prefilled from the OB GSD "MO + HLP" cells (or the style as saved); typing a value
 * overrides it, and "Use workbook" clears the override.
 */
function HeadcountSettings({ d, busy, onChange }: { d: ImportDetail; busy: boolean; onChange: (o: ImportDetail['options']) => void }) {
  const obd = (d.summary as BulletinSummary).obd;
  const typed = d.options.operators != null || d.options.helpers != null;
  const [mo, setMo] = useState('');
  const [hel, setHel] = useState('');
  useEffect(() => {
    setMo(obd?.operators == null ? '' : String(obd.operators));
    setHel(obd?.helpers == null ? '' : String(obd.helpers));
  }, [obd?.operators, obd?.helpers]);

  const whole = (s: string) => (s.trim() === '' ? null : Number(s));
  const valid = (s: string) => s.trim() === '' || (/^\d{1,3}$/.test(s.trim()));
  const dirty = whole(mo) !== (obd?.operators ?? null) || whole(hel) !== (obd?.helpers ?? null);
  const from = !obd?.source ? 'Not in the workbook: enter it' : { typed: 'Typed here', sheet: 'From the OB GSD "MO + HLP"', style: 'As saved on the style' }[obd.source];

  return (
    <form
      className="mb-4 rounded-lg border border-slate-200 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid(mo) && valid(hel) && (mo.trim() || hel.trim())) onChange({ operators: whole(mo), helpers: whole(hel) });
      }}
    >
      <div className="mb-2 text-sm font-medium text-slate-800">Planned headcount</div>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="hc-mo">Machine operators (MO's)</label>
          <input id="hc-mo" className="input w-28" inputMode="numeric" value={mo} disabled={busy} onChange={(e) => setMo(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="hc-hel">Helpers (HEL's)</label>
          <input id="hc-hel" className="input w-28" inputMode="numeric" value={hel} disabled={busy} onChange={(e) => setHel(e.target.value)} />
        </div>
        <button type="submit" className="btn-secondary btn-sm" disabled={busy || !dirty || !valid(mo) || !valid(hel) || !(mo.trim() || hel.trim())}>
          Apply
        </button>
        {typed && obd?.sheetHeadcount && (
          <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => onChange({ operators: null, helpers: null })}>
            Use workbook ({obd.sheetHeadcount.operators ?? 0} + {obd.sheetHeadcount.helpers ?? 0})
          </button>
        )}
      </div>
      <p className="mt-1.5 text-xs text-slate-500">
        {from}. Pitch time = line SMV ÷ headcount; MAN LVL = SMV ÷ pitch time. Saved on the style with the import.
      </p>
    </form>
  );
}

/* ---------------- skill matrix ---------------- */

function SkillSettings({ d, busy, onChange }: { d: ImportDetail; busy: boolean; onChange: (o: ImportDetail['options']) => void }) {
  const lines = useOptions('lines');
  return (
    <div className="mb-4 max-w-xs">
      <label className="label" htmlFor="import-line">Line</label>
      <select
        id="import-line"
        className="input"
        value={d.options.lineId ? String(d.options.lineId) : ''}
        disabled={busy}
        onChange={(e) => onChange({ lineId: e.target.value ? Number(e.target.value) : null })}
      >
        <option value="">Pick a line</option>
        {lines.data?.map((o) => <option key={o.value} value={String(o.value)}>{o.label}</option>)}
      </select>
      <p className="mt-1 text-xs text-slate-500">New operators are added to this line.</p>
    </div>
  );
}

function SkillPreview({ d, busy, refreshing, onRemap }: { d: ImportDetail; busy: boolean; refreshing: boolean; onRemap: (m: Record<string, Resolution>) => void }) {
  const preview = (d.summary as SkillSummary).preview!;
  const map = { ...Object.fromEntries(preview.columns.map((c) => [c.key, c.resolution])), ...(d.options.columnMap ?? {}) };
  const remap = (key: string, value: string) => {
    const resolution: Resolution = value === 'create' || value === 'ignore' ? value : Number(value);
    onRemap({ ...map, [key]: resolution });
  };
  return (
    <div className="mt-6">
      <SkillImportPreview preview={preview} map={map} onRemap={remap} busy={busy} refreshing={refreshing} hideWarnings />
    </div>
  );
}
