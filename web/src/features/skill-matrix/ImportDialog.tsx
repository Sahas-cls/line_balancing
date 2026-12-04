import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FileSpreadsheet } from 'lucide-react';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/ui';
import { useToast } from '@/components/toast';
import { errorMessage } from '@/lib/api';
import { plural } from '@/lib/format';
import { masterKeys, useOptions } from '@/features/master/master-api';
import { SkillImportPreview } from './SkillImportPreview';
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
        <div className="mt-5">
          <SkillImportPreview preview={preview} map={map} onRemap={remap} busy={busy} refreshing={dryRun.isPending} />
        </div>
      )}
    </Modal>
  );
}
