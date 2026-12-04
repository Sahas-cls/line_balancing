/** The skill-matrix import preview: column mapping, new operators, grade changes, rating changes and warnings. */
import { AlertTriangle } from 'lucide-react';
import { Badge, Spinner } from '@/components/ui';
import { plural } from '@/lib/format';
import { LevelChip } from './levels';
import type { ImportPreview, Resolution } from './skill-matrix-api';

interface Props {
  preview: ImportPreview;
  map: Record<string, Resolution>;
  onRemap: (key: string, value: string) => void;
  busy: boolean;
  refreshing: boolean;
  /** Hide the warnings block (the imports page lists them as notes). */
  hideWarnings?: boolean;
}

export function SkillImportPreview({ preview, map, onRemap, busy, refreshing, hideWarnings }: Props) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2 text-sm">
        <Badge tone="brand">Sheet {preview.sheet}</Badge>
        <Badge>{plural(preview.operatorCount, 'operator')}</Badge>
        <Badge tone="green">{preview.changes.added} added</Badge>
        <Badge tone="amber">{preview.changes.updated} changed</Badge>
        <Badge tone="red">{preview.changes.removed} cleared</Badge>
        {refreshing && <Spinner className="h-4 w-4" />}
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
                        onChange={(e) => onRemap(c.key, e.target.value)}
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

      {!hideWarnings && preview.warnings.length > 0 && (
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
  );
}
