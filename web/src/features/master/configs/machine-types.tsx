import { Cpu } from 'lucide-react';
import { ActiveBadge, Badge } from '@/components/ui';
import { plural } from '@/lib/format';
import { CODE_PATTERN } from '../form-values';
import type { MasterConfig } from '../types';

export interface MachineTypeRow {
  id: number;
  code: string;
  name: string;
  stitchClass: string | null;
  isManual: boolean;
  isActive: boolean;
  showInSkillMatrix: boolean;
  operationCount: number;
}

export const machineTypesConfig: MasterConfig<MachineTypeRow> = {
  resource: 'machine-types',
  title: 'Machines',
  single: 'machine type',
  addLabel: 'Add machine type',
  icon: Cpu,
  description: 'Machine types and manual workplaces used on operation bulletins.',
  keyField: 'code',
  label: (r) => `machine type ${r.code} · ${r.name}`,
  searchPlaceholder: 'Search code, description, stitch class',

  columns: [
    { header: 'Code', sortKey: 'code', cell: (r) => <span className="font-mono font-semibold">{r.code}</span> },
    { header: 'Description', sortKey: 'name', cell: (r) => <span className="font-medium text-slate-800">{r.name}</span> },
    { header: 'ISO', sortKey: 'stitchClass', cell: (r) => r.stitchClass || '—' },
    { header: 'Kind', cell: (r) => (r.isManual ? <Badge>Manual</Badge> : <Badge tone="brand">Machine</Badge>) },
    { header: 'Used by', cell: (r) => (r.operationCount ? plural(r.operationCount, 'operation') : <span className="text-slate-400">none</span>) },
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
    { name: 'code', label: 'Type code', type: 'text', required: true, lockOnEdit: true, mono: true, maxLength: 20, pattern: CODE_PATTERN, placeholder: 'BTK', hint: 'Short code used on bulletins, e.g. 4OL' },
    { name: 'stitchClass', label: 'Stitch class (ISO 4915)', type: 'text', maxLength: 10, placeholder: '301' },
    { name: 'name', label: 'Description', type: 'text', required: true, maxLength: 120, placeholder: 'Bartack machine', wide: true },
    { name: 'isManual', label: 'Manual workplace (helper, press or check table): no machine-count limit', type: 'checkbox', wide: true },
    {
      name: 'showInSkillMatrix',
      label: 'Show in skill matrix',
      type: 'radio',
      wide: true,
      hint: 'No keeps the machine type in the master but hides its column from the skill matrix (manual workplaces are never shown)',
    },
    { name: 'isActive', label: 'Active: can be used on new operations', type: 'checkbox', wide: true },
  ],
  blank: () => ({ code: '', stitchClass: '', name: '', isManual: false, isActive: true, showInSkillMatrix: true }),
  toForm: (r) => ({ code: r.code, stitchClass: r.stitchClass ?? '', name: r.name, isManual: r.isManual, isActive: r.isActive, showInSkillMatrix: r.showInSkillMatrix }),

  blockHint: <>Change those operations to another machine first (Master setup → Operations → Edit).</>,
};
