import { Award } from 'lucide-react';
import { ActiveBadge } from '@/components/ui';
import { plural } from '@/lib/format';
import { CODE_PATTERN } from '../form-values';
import type { MasterConfig } from '../types';

export interface OperationGradeRow {
  id: number;
  code: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  operationCount: number;
}

export const operationGradesConfig: MasterConfig<OperationGradeRow> = {
  resource: 'operation-grades',
  title: 'Operation grades',
  single: 'operation grade',
  addLabel: 'Add grade',
  icon: Award,
  description: 'Grades of the skill matrix (A, B, C…). Each grade is a column group holding its skill operations.',
  keyField: 'code',
  label: (r) => `grade ${r.code} · ${r.name}`,
  searchPlaceholder: 'Search code, name',

  columns: [
    { header: 'Code', sortKey: 'code', cell: (r) => <span className="font-mono font-semibold">{r.code}</span> },
    { header: 'Name', sortKey: 'name', cell: (r) => <span className="font-medium text-slate-800">{r.name}</span> },
    { header: 'Order', sortKey: 'sortOrder', className: 'text-center', cell: (r) => <span className="tabular-nums">{r.sortOrder}</span> },
    { header: 'Skill operations', cell: (r) => (r.operationCount ? plural(r.operationCount, 'operation') : <span className="text-slate-400">none</span>) },
    { header: 'Status', cell: (r) => <ActiveBadge active={r.isActive} /> },
  ],

  fields: [
    { name: 'code', label: 'Grade code', type: 'text', required: true, lockOnEdit: true, mono: true, maxLength: 5, pattern: CODE_PATTERN, placeholder: 'A' },
    { name: 'sortOrder', label: 'Order in the matrix', type: 'number', required: true, min: 0, max: 999, step: 1, hint: 'Lower numbers come first' },
    { name: 'name', label: 'Name', type: 'text', required: true, maxLength: 60, placeholder: 'A grade operations', wide: true },
    { name: 'isActive', label: 'Active: show this grade in the skill matrix', type: 'checkbox', wide: true },
  ],
  blank: () => ({ code: '', name: '', sortOrder: '1', isActive: true }),
  toForm: (r) => ({ code: r.code, name: r.name, sortOrder: String(r.sortOrder), isActive: r.isActive }),
  blockHint: 'Move or delete its skill operations first, or untick Active to hide the grade.',
};
