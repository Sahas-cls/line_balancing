import { Layers } from 'lucide-react';
import { ActiveBadge } from '@/components/ui';
import { CODE_PATTERN } from '../form-values';
import type { MasterConfig } from '../types';

export interface LineRow {
  id: number;
  code: string;
  name: string;
  factoryId: number;
  factory: { code: string; name: string; isActive: boolean };
  supervisor: string | null;
  currentStyleId: number | null;
  currentStyle: { code: string; product: string | null; buyer: string | null } | null;
  isActive: boolean;
  operatorCount: number;
}

export const linesConfig: MasterConfig<LineRow> = {
  resource: 'lines',
  title: 'Lines',
  single: 'line',
  addLabel: 'Add line',
  icon: Layers,
  description: 'Sewing lines, the factory they belong to and the style they are running.',
  keyField: 'code',
  label: (r) => `line ${r.code} · ${r.name}`,
  searchPlaceholder: 'Search line, supervisor, style, buyer',
  filters: [{ param: 'factoryId', label: 'Factory', optionsFrom: 'factories', allLabel: 'All factories' }],

  columns: [
    { header: 'Code', sortKey: 'code', cell: (r) => <span className="font-mono font-semibold">{r.code}</span> },
    { header: 'Name', sortKey: 'name', cell: (r) => <span className="font-medium text-slate-800">{r.name}</span> },
    { header: 'Factory', sortKey: 'factory', cell: (r) => r.factory.name },
    { header: 'Supervisor', cell: (r) => r.supervisor || '—' },
    {
      header: 'Current style',
      sortKey: 'style',
      cell: (r) =>
        r.currentStyle ? (
          <>
            {r.currentStyle.code} <span className="text-xs text-slate-400">{r.currentStyle.product}</span>
          </>
        ) : (
          '—'
        ),
    },
    { header: 'Buyer', cell: (r) => r.currentStyle?.buyer || '—' },
    { header: 'Operators', className: 'text-right tabular-nums', cell: (r) => r.operatorCount },
    { header: 'Status', cell: (r) => <ActiveBadge active={r.isActive} /> },
  ],

  fields: [
    { name: 'code', label: 'Line code', type: 'text', required: true, lockOnEdit: true, mono: true, maxLength: 20, pattern: CODE_PATTERN, placeholder: 'L05' },
    { name: 'name', label: 'Line name', type: 'text', required: true, maxLength: 60, placeholder: 'Line 05' },
    { name: 'factoryId', label: 'Factory', type: 'select', required: true, optionsFrom: 'factories' },
    { name: 'supervisor', label: 'Line supervisor', type: 'text', maxLength: 120, placeholder: 'Name' },
    { name: 'currentStyleId', label: 'Current style', type: 'select', optionsFrom: 'styles', emptyLabel: '— No style yet —', hint: 'Product and buyer come from the style.' },
    { name: 'isActive', label: 'Active: show on the dashboard', type: 'checkbox' },
  ],
  blank: (f) => ({ code: '', name: '', factoryId: f.factoryId ?? '', supervisor: '', currentStyleId: '', isActive: true }),
  toForm: (r) => ({
    code: r.code,
    name: r.name,
    factoryId: String(r.factoryId),
    supervisor: r.supervisor ?? '',
    currentStyleId: r.currentStyleId ? String(r.currentStyleId) : '',
    isActive: r.isActive,
  }),

  blockHint: (
    <>
      Move its operators to another line first (Master setup → Operators, filter by this line). To stop using a line but
      keep its history, edit it and untick <b>Active</b>.
    </>
  ),
};
