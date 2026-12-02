import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, FileSpreadsheet } from 'lucide-react';
import { Modal } from '@/components/Modal';
import { Badge, Spinner } from '@/components/ui';
import { useToast } from '@/components/toast';
import { errorMessage } from '@/lib/api';
import { plural } from '@/lib/format';
import { masterKeys, useOptions } from '@/features/master/master-api';
import { LevelChip } from './levels';
import { skillApi, type ImportPreview, type ImportResult, type Resolution } from './skill-matrix-api';

export function ImportDialog({ defaultLineId, onClose }: { defaultLineId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const lines = useOptions('lines');
  const [lineId, setLineId] = useState(defaultLineId);
  const [file, setFile] = useState<File | null>(null);
  const [map, setMap] = useState<Record<string, Resolution>>({});
  const [preview, setPreview] = useState<ImportPreview | null>(null);

  const dryRun = useMutation({
    mutationFn: (columnMap: Record<string, Resolution>) => skillApi.importFile(file!, lineId, true, columnMap) as Promise<ImportPreview>,
    onSuccess: (p) => {
      setPreview(p);
      setMap(Object.fromEntries(p.columns.map((c) => [c.key, c.resolution])));
    },
  });

  const commit = useMutation({
    mutationFn: () => skillApi.importFile(file!, lineId, false, map) as Promise<ImportResult>,
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: masterKeys.all });
      const parts = [
        plural(r.ratingsChanged, 'rating'),
        r.operatorsCreated && `${plural(r.operatorsCreated, 'new operator')}`,
        r.operatorsUpdated && `${plural(r.operatorsUpdated, 'grade')} updated`,
        r.columnsCreated && `${plural(r.columnsCreated, 'new column')}`,
      ].filter(Boolean);
      toast(`Skill matrix imported: ${parts.join(', ')}`);
      onClose();
    },
  });

  const reset = () => {
    setPreview(null);
    setMap({});
    dryRun.reset();
  };

  const remap = (key: string, value: string) => {
    const resolution: Resolution = value === 'create' || value === 'ignore' ? value : Number(value);
    const next = { ...map, [key]: resolution };
    setMap(next);
    dryRun.mutate(next); // refresh the change counts for the new mapping
  };

  const busy = dryRun.isPending || commit.isPending;
  const error = dryRun.error ?? commit.error;

  return (
    <Modal
      wide
      title="Import skill matrix from Excel"
      onClose={onClose}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose} disabled={commit.isPending}>Cancel</button>
          {preview ? (
            <button className="btn-primary" onClick={() => commit.mutate()} disabled={busy || preview.changes.total + preview.newOperators.length + preview.operatorUpdates.length === 0}>
              {commit.isPending && <Spinner className="h-4 w-4" />} Import {plural(preview.changes.total, 'change')}
            </button>
          ) : (
            <button className="btn-primary" onClick={() => dryRun.mutate({})} disabled={!file || !lineId || busy}>
              {dryRun.isPending && <Spinner className="h-4 w-4" />} Preview
            </button>
          )}
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="import-line">Line</label>
          <select id="import-line" className="input" value={lineId} disabled={busy} onChange={(e) => { setLineId(e.target.value); reset(); }}>
            <option value="">Pick a line</option>
            {lines.data?.map((o) => <option key={o.value} value={String(o.value)}>{o.label}</option>)}
          </select>
          <p className="mt-1 text-xs text-slate-500">New operators are added to this line.</p>
        </div>
        <div>
          <label className="label" htmlFor="import-file">Excel file (.xlsx)</label>
          <input
            id="import-file"
            className="input py-1.5"
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            disabled={busy}
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); reset(); }}
          />
          <p className="mt-1 text-xs text-slate-500">The "SKILL MATRIX - LINE xx" sheet layout.</p>
        </div>
      </div>

      {error && <p className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{errorMessage(error)}</p>}

      {!preview && !error && (
        <p className="mt-4 flex items-start gap-2 text-sm text-slate-500">
          <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0" />
          Nothing is saved until you confirm. The preview shows new operators, how each sheet column maps to a machine type or
          skill operation, and every rating that will change. Blank cells clear an existing rating. The count columns of the
          sheet are ignored: the app calculates them.
        </p>
      )}

      {preview && (
        <div className="mt-5 space-y-5">
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge tone="brand">Sheet {preview.sheet}</Badge>
            <Badge>{plural(preview.operatorCount, 'operator')}</Badge>
            <Badge tone="green">{preview.changes.added} added</Badge>
            <Badge tone="amber">{preview.changes.updated} changed</Badge>
            <Badge tone="red">{preview.changes.removed} cleared</Badge>
            {dryRun.isPending && <Spinner className="h-4 w-4" />}
          </div>

          <section>
            <h3 className="mb-2 text-sm font-semibold text-slate-800">Columns</h3>
            <div className="overflow-hidden rounded-lg border border-slate-200">
              <table className="w-full">
                <tbody>
                  {preview.columns.map((c) => {
                    const targets =
                      c.kind === 'machine'
                        ? preview.targets.machines
                        : preview.targets.operations.filter((o) => o.gradeCode === c.gradeCode);
                    return (
                      <tr key={c.key} className="border-t border-slate-100 first:border-t-0">
                        <td className="td">
                          <div className="font-medium text-slate-800">{c.label}</div>
                          <div className="text-xs text-slate-500">
                            {c.kind === 'machine' ? 'Machine' : `${c.gradeCode} grade operation${c.machineHint ? ` · ${c.machineHint}` : ''}`}
                          </div>
                        </td>
                        <td className="td w-64">
                          <select
                            className="input py-1 text-xs"
                            value={String(map[c.key] ?? c.resolution)}
                            onChange={(e) => remap(c.key, e.target.value)}
                            disabled={busy}
                            aria-label={`Map column ${c.label}`}
                          >
                            <option value="create">{c.kind === 'machine' ? '+ Create machine type' : '+ Create skill operation'}</option>
                            <option value="ignore">Skip this column</option>
                            {targets.map((t) => <option key={t.id} value={String(t.id)}>{t.label}</option>)}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {preview.newOperators.length > 0 && (
            <section>
              <h3 className="mb-2 text-sm font-semibold text-slate-800">New operators ({preview.newOperators.length})</h3>
              <p className="text-xs text-slate-600">
                {preview.newOperators.map((o) => `${o.epf} ${o.callingName}${o.kind === 'TRAINEE' ? ' (trainee)' : ''}`).join(' · ')}
              </p>
            </section>
          )}

          {preview.operatorUpdates.length > 0 && (
            <section>
              <h3 className="mb-2 text-sm font-semibold text-slate-800">Grade changes ({preview.operatorUpdates.length})</h3>
              <ul className="text-xs text-slate-600">
                {preview.operatorUpdates.map((u) => <li key={u.epf}>{u.epf} {u.name}: {u.from} → {u.to}</li>)}
              </ul>
            </section>
          )}

          {preview.changes.total > 0 && (
            <section>
              <h3 className="mb-2 text-sm font-semibold text-slate-800">
                Rating changes ({preview.changes.total}{preview.changes.total > preview.changes.sample.length ? `, first ${preview.changes.sample.length} shown` : ''})
              </h3>
              <div className="max-h-64 overflow-auto rounded-lg border border-slate-200 scroll-thin">
                <table className="w-full">
                  <tbody>
                    {preview.changes.sample.map((c, i) => (
                      <tr key={i} className="border-t border-slate-100 first:border-t-0">
                        <td className="td py-1 font-mono text-xs">{c.epf}</td>
                        <td className="td py-1 text-xs">{c.column}</td>
                        <td className="td whitespace-nowrap py-1 text-center"><LevelChip level={c.from} /> → <LevelChip level={c.to} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {preview.warnings.length > 0 && (
            <section className="rounded-lg bg-amber-50 p-3">
              <h3 className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-amber-800">
                <AlertTriangle className="h-4 w-4" /> {plural(preview.warnings.length, 'warning')}
              </h3>
              <ul className="list-disc pl-5 text-xs text-amber-900">
                {preview.warnings.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}
