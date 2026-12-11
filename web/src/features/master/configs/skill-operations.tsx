import { ListChecks } from 'lucide-react';
import { ActiveBadge, Badge } from '@/components/ui';
import { plural } from '@/lib/format';
import type { MasterConfig } from '../types';

export interface SkillOperationRow {
  id: number;
  gradeId: number;
  grade: { code: string; name: string };
  name: string;
  sortOrder: number;
  isActive: boolean;
  showInSkillMatrix: boolean;
  ratedCount: number;
}

export const skillOperationsConfig: MasterConfig<SkillOperationRow> = {
  resource: 'skill-operations',
  title: 'Skill operations',
  single: 'skill operation',
  addLabel: 'Add skill operation',
  icon: ListChecks,
  description:
    'Operation families rated in the skill matrix, grouped by grade. Each active one is a column of the matrix. These are not the operations of a style bulletin.',
  keyField: 'name',
  label: (r) => `skill operation ${r.grade.code} · ${r.name}`,
  searchPlaceholder: 'Search operation, grade',
  filters: [
    {
      param: 'gradeId',
      label: 'Grade',
      optionsFrom: 'operation-grades',
      allLabel: 'All grades',
    },
  ],

  columns: [
    { header: 'Grade', sortKey: 'grade', cell: (r) => <Badge tone="brand">{r.grade.code}</Badge> },
    { header: 'Operation', sortKey: 'name', cell: (r) => <span className="font-medium text-slate-800">{r.name}</span> },
    { header: 'Order', className: 'text-center', cell: (r) => <span className="tabular-nums">{r.sortOrder}</span> },
    { header: 'Rated operators', cell: (r) => (r.ratedCount ? plural(r.ratedCount, 'operator') : <span className="text-slate-400">none</span>) },
    {
      header: 'Show in skill matrix',
      className: 'text-center',
      // Read-only view; users with edit access get a live checkbox through `inline`.
      cell: (r) => <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={r.showInSkillMatrix} disabled readOnly aria-label="Show in skill matrix" />,
      inline: { field: 'showInSkillMatrix', label: 'Show in skill matrix', type: 'checkbox', value: (r) => String(r.showInSkillMatrix) },
    },
    { header: 'Status', cell: (r) => <ActiveBadge active={r.isActive} /> },
  ],

  fields: [
    { name: 'gradeId', label: 'Grade', type: 'select', required: true, optionsFrom: 'operation-grades' },
    { name: 'sortOrder', label: 'Order within the grade', type: 'number', required: true, min: 0, max: 999, step: 1, hint: 'Lower numbers come first' },
    { name: 'name', label: 'Operation', type: 'text', required: true, maxLength: 160, placeholder: 'Zipper att / Collar att close', wide: true },
    {
      name: 'showInSkillMatrix',
      label: 'Show in skill matrix',
      type: 'radio',
      wide: true,
      hint: 'No keeps the operation in the master but hides its column from the skill matrix',
    },
    { name: 'isActive', label: 'Active', type: 'checkbox', wide: true },
  ],
  blank: (f) => ({ gradeId: f.gradeId ?? '', name: '', sortOrder: '1', isActive: true, showInSkillMatrix: true }),
  toForm: (r) => ({ gradeId: String(r.gradeId), name: r.name, sortOrder: String(r.sortOrder), isActive: r.isActive, showInSkillMatrix: r.showInSkillMatrix }),
};
