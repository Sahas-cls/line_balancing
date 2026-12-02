import { Wrench } from 'lucide-react';
import { Kpi } from '@/components/ui';
import { fmt } from '@/lib/format';
import { CODE_PATTERN } from '../form-values';
import type { BannerProps, MasterConfig } from '../types';

export const OP_GRADES = ['A', 'B', 'C', 'D'] as const;
const SECTION_DOT: Record<string, string> = {
  Neck: 'bg-brand-500',
  Body: 'bg-violet-400',
  Assembly: 'bg-sky-500',
  Hemming: 'bg-teal-500',
};

export interface OperationRow {
  id: number;
  styleId: number;
  style: { code: string; product: string | null };
  opNo: string;
  seq: number;
  name: string;
  section: string | null;
  machineTypeId: number;
  machineType: { code: string; name: string; isManual: boolean };
  smv: number;
  requiredGrade: string | null;
  workAid: string | null;
}

function OperationsBanner({ summary }: BannerProps) {
  const total = summary?.totalSmv ?? 0;
  const count = summary?.count ?? 0;
  return (
    <div className="mb-5 grid gap-4 sm:grid-cols-3">
      <Kpi label="Total SMV" value={fmt(total, 4)} sub="sum of this style's operations (minutes per garment)" />
      <Kpi label="Operations" value={fmt(count)} sub="in the bulletin of this style" />
      <Kpi label="100% output per operator-hour" value={total ? fmt(60 / total, 2) : '—'} sub="60 ÷ total SMV; multiply by operators on the line" />
    </div>
  );
}

export const operationsConfig: MasterConfig<OperationRow> = {
  resource: 'operations',
  title: 'Operations',
  single: 'operation',
  addLabel: 'Add operation',
  icon: Wrench,
  description: 'Sewing operations of a style, in sewing order. The optimiser balances these SMVs and machines.',
  keyField: 'opNo',
  label: (r) => `op ${r.opNo} · ${r.name}`,
  searchPlaceholder: 'Search op, name, section, machine',
  filters: [
    {
      param: 'styleId',
      label: 'Style',
      optionsFrom: 'styles',
      required: true,
      emptyHint: 'Operations belong to a style. Add a style first, then come back to enter its bulletin.',
    },
  ],
  Banner: OperationsBanner,

  columns: [
    { header: 'Seq', sortKey: 'seq', cell: (r) => <span className="text-slate-400 tabular-nums">{r.seq}</span> },
    { header: 'Op', sortKey: 'opNo', cell: (r) => <span className="font-mono text-xs">{r.opNo}</span> },
    { header: 'Operation', sortKey: 'name', cell: (r) => <span className="font-medium text-slate-800">{r.name}</span> },
    {
      header: 'Section',
      sortKey: 'section',
      cell: (r) =>
        r.section ? (
          <span className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${SECTION_DOT[r.section] ?? 'bg-slate-400'}`} />
            {r.section}
          </span>
        ) : (
          '—'
        ),
    },
    { header: 'Machine', sortKey: 'machine', cell: (r) => <span className="font-mono text-xs" title={r.machineType.name}>{r.machineType.code}</span> },
    { header: 'Grade', cell: (r) => r.requiredGrade ?? '—' },
    { header: 'SMV', sortKey: 'smv', className: 'text-right tabular-nums', cell: (r) => fmt(r.smv, 4) },
    { header: '100%/h', className: 'text-right tabular-nums', cell: (r) => fmt(60 / r.smv, 1) },
    { header: 'Work aid', cell: (r) => r.workAid || '—' },
  ],

  fields: [
    { name: 'opNo', label: 'Op number', type: 'text', required: true, lockOnEdit: true, mono: true, maxLength: 20, pattern: CODE_PATTERN, placeholder: '13', hint: 'Unique within the style' },
    { name: 'seq', label: 'Sewing sequence', type: 'number', required: true, min: 1, max: 9999, step: 1 },
    { name: 'name', label: 'Operation name', type: 'text', required: true, maxLength: 160, placeholder: 'Care label attach', wide: true },
    { name: 'section', label: 'Section', type: 'text', maxLength: 40, suggestions: Object.keys(SECTION_DOT), placeholder: 'Neck' },
    { name: 'machineTypeId', label: 'Machine', type: 'select', required: true, optionsFrom: 'machine-types' },
    { name: 'smv', label: 'SMV (minutes)', type: 'number', required: true, min: 0.0001, max: 60, step: 0.0001 },
    { name: 'requiredGrade', label: 'Required grade', type: 'select', emptyLabel: '— Any —', options: OP_GRADES.map((g) => ({ value: g, label: g })) },
    { name: 'workAid', label: 'Work aid', type: 'text', maxLength: 120, placeholder: 'Folder, guide, attachment', wide: true },
  ],
  // styleId is not a form field: it comes from the Style filter and cannot change after creation.
  blank: (f) => ({ styleId: f.styleId ?? '', opNo: '', seq: '', name: '', section: '', machineTypeId: '', smv: '', requiredGrade: 'B', workAid: '' }),
  toForm: (r) => ({
    styleId: String(r.styleId),
    opNo: r.opNo,
    seq: String(r.seq),
    name: r.name,
    section: r.section ?? '',
    machineTypeId: String(r.machineTypeId),
    smv: String(r.smv),
    requiredGrade: r.requiredGrade ?? '',
    workAid: r.workAid ?? '',
  }),
  afterSave: (isNew) => (isNew ? 'Rerun the optimiser: no one is allocated to it yet.' : undefined),
};
