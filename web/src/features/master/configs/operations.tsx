import { AlertTriangle, CheckCircle2, ListOrdered, MinusCircle, Wrench, XCircle } from 'lucide-react';
import { masterPath } from '../nav';
import { Link } from 'react-router-dom';
import { sequencePath } from '@/features/sequence/sequence-api';
import { Badge, Kpi, type Tone } from '@/components/ui';
import { fmt } from '@/lib/format';
import { CODE_PATTERN } from '../form-values';
import type { BannerProps, MasterConfig } from '../types';

export const OP_GRADES = ['A', 'B', 'C', 'D'] as const;
export const OP_CATEGORIES: Record<OperationRow['category'], [string, Tone]> = {
  SEWING: ['Sewing', 'brand'],
  HELPER: ['Helper', 'violet'],
  QC: ['QC', 'slate'],
  FINISHING: ['Finishing', 'slate'],
};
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
  category: 'SEWING' | 'HELPER' | 'QC' | 'FINISHING';
  /** Null for an imported row whose machine was not in the machine master. */
  machineTypeId: number | null;
  machineType: { code: string; name: string; isManual: boolean } | null;
  smv: number;
  requiredGrade: string | null;
  workAid: string | null;
}

type CheckState = 'ok' | 'bad' | 'warn' | 'none';

interface Check {
  state: CheckState;
  text: string;
  link?: { to: string; label: string };
}

const CHECK_STYLE: Record<CheckState, { icon: typeof CheckCircle2; cls: string }> = {
  ok: { icon: CheckCircle2, cls: 'text-emerald-600' },
  bad: { icon: XCircle, cls: 'text-rose-600' },
  warn: { icon: AlertTriangle, cls: 'text-amber-500' },
  none: { icon: MinusCircle, cls: 'text-slate-400' },
};

/** Is this style ready to balance? One line per check, each with a link to where it is fixed. */
function Readiness({ summary, styleId }: { summary: Record<string, number>; styleId: string }) {
  const n = (k: string) => summary[k] ?? 0;
  const s = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const checks: Check[] = [
    n('unplaced')
      ? { state: 'bad', text: `${s(n('unplaced'), 'operation')} still to place in the sequence`, link: { to: sequencePath(styleId), label: 'Arrange sequence' } }
      : n('sequenceConfirmed')
        ? { state: 'ok', text: 'Sequence confirmed', link: { to: sequencePath(styleId), label: 'View' } }
        : { state: 'bad', text: 'Sequence not confirmed', link: { to: sequencePath(styleId), label: 'Arrange sequence' } },
    n('noMachine')
      ? { state: 'bad', text: `${s(n('noMachine'), 'sewing operation')} without a machine (red "Missing" below): edit them` }
      : { state: 'ok', text: 'Every sewing operation has a machine' },
    n('runningLines') === 0
      ? { state: 'none', text: 'No line is running this style yet (set it on the Lines page)', link: { to: masterPath('lines'), label: 'Lines' } }
      : n('shortLines')
        ? {
            state: 'bad',
            text: `${s(n('shortLines'), 'line')} running this style ${n('shortLines') === 1 ? 'lacks' : 'lack'} ${s(n('shortTypes'), 'machine type')} it needs`,
            link: { to: `/capacity?lineId=${n('firstShortLineId')}`, label: 'Machine capacity' },
          }
        : { state: 'ok', text: `Machines on ${s(n('runningLines'), 'line')} cover this style`, link: { to: `/capacity?lineId=${n('firstLineId')}`, label: 'View' } },
    n('noGrade')
      ? { state: 'warn', text: `${s(n('noGrade'), 'sewing operation')} with no required grade: any operator may be planned on ${n('noGrade') === 1 ? 'it' : 'them'}` }
      : { state: 'ok', text: 'Every sewing operation has a required grade' },
  ];
  const ready = checks.every((c) => c.state === 'ok' || c.state === 'warn');

  return (
    <div className="card mb-4 p-4">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-900">Ready to balance?</h3>
        {ready ? <Badge tone="green">Ready</Badge> : <Badge tone="amber">Not yet</Badge>}
      </div>
      <ul className="grid gap-x-6 gap-y-1.5 md:grid-cols-2">
        {checks.map((c) => {
          const { icon: Icon, cls } = CHECK_STYLE[c.state];
          return (
            <li key={c.text} className="flex items-start gap-2 text-sm text-slate-700">
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${cls}`} aria-hidden />
              <span className="flex-1">
                {c.text}
                {c.link && (
                  <>
                    {' · '}
                    <Link className="font-medium text-brand-700 underline" to={c.link.to}>{c.link.label}</Link>
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function OperationsBanner({ summary, filters }: BannerProps) {
  const total = summary?.totalSmv ?? 0;
  const count = summary?.count ?? 0;
  const otherCount = summary?.otherCount ?? 0;
  const noMachine = summary?.noMachine ?? 0;
  return (
    <>
      {summary && count + otherCount > 0 && filters.styleId && <Readiness summary={summary} styleId={filters.styleId} />}
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <Kpi
          label="Balancing SMV"
          value={fmt(total, 4)}
          sub={otherCount ? `sewing operations only · helper / QC / finishing: ${fmt(summary?.otherSmv ?? 0, 4)}` : 'sum of the sewing operations (minutes per garment)'}
        />
        <Kpi
          label="Sewing operations"
          value={fmt(count)}
          sub={
            noMachine ? (
              <span className="text-rose-600">{noMachine} without a machine: edit them before balancing</span>
            ) : otherCount ? (
              `plus ${otherCount} helper / QC / finishing, not balanced`
            ) : (
              'in the bulletin of this style'
            )
          }
        />
        <Kpi label="100% output per operator-hour" value={total ? fmt(60 / total, 2) : '—'} sub="60 ÷ total SMV; multiply by operators on the line" />
      </div>
    </>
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
  headerActions: (f) =>
    f.styleId ? (
      <Link className="btn-secondary" to={sequencePath(f.styleId)}>
        <ListOrdered className="h-4 w-4" aria-hidden /> Arrange sequence
      </Link>
    ) : null,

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
    { header: 'Category', cell: (r) => <Badge tone={OP_CATEGORIES[r.category][1]}>{OP_CATEGORIES[r.category][0]}</Badge> },
    {
      header: 'Machine',
      sortKey: 'machine',
      cell: (r) =>
        r.machineType ? (
          <span className="font-mono text-xs" title={r.machineType.name}>{r.machineType.code}</span>
        ) : r.category === 'HELPER' || r.category === 'QC' ? (
          <span className="text-slate-400" title="Helper and QC operations have no machine">—</span>
        ) : (
          <Badge tone="red">Missing</Badge>
        ),
    },
    { header: 'Grade', cell: (r) => r.requiredGrade ?? '—' },
    { header: 'SMV', sortKey: 'smv', className: 'text-right tabular-nums', cell: (r) => fmt(r.smv, 4) },
    { header: '100%/h', className: 'text-right tabular-nums', cell: (r) => fmt(60 / r.smv, 1) },
    { header: 'Work aid', cell: (r) => r.workAid || '—' },
  ],

  fields: [
    { name: 'opNo', label: 'Op number', type: 'text', required: true, lockOnEdit: true, mono: true, maxLength: 20, pattern: CODE_PATTERN, placeholder: '13', hint: 'Unique within the style' },
    { name: 'name', label: 'Operation name', type: 'text', required: true, maxLength: 160, placeholder: 'Care label attach', wide: true },
    { name: 'section', label: 'Section', type: 'text', maxLength: 40, suggestions: Object.keys(SECTION_DOT), placeholder: 'Neck' },
    {
      name: 'category',
      label: 'Category',
      type: 'select',
      required: true,
      options: Object.entries(OP_CATEGORIES).map(([value, [label]]) => ({ value, label })),
      hint: 'Only Sewing operations are balanced',
    },
    {
      name: 'machineTypeId',
      label: 'Machine',
      type: 'select',
      optionsFrom: 'machine-types',
      emptyLabel: '— None —',
      hint: 'Required, except for helper and QC operations',
    },
    { name: 'smv', label: 'SMV (minutes)', type: 'number', required: true, min: 0.0001, max: 60, step: 0.0001 },
    { name: 'requiredGrade', label: 'Required grade', type: 'select', emptyLabel: '— Any —', options: OP_GRADES.map((g) => ({ value: g, label: g })) },
    { name: 'workAid', label: 'Work aid', type: 'text', maxLength: 120, placeholder: 'Folder, guide, attachment', wide: true },
  ],
  // styleId is not a form field: it comes from the Style filter and cannot change after creation.
  blank: (f) => ({ styleId: f.styleId ?? '', opNo: '', name: '', section: '', category: 'SEWING', machineTypeId: '', smv: '', requiredGrade: 'B', workAid: '' }),
  toForm: (r) => ({
    styleId: String(r.styleId),
    opNo: r.opNo,
    name: r.name,
    section: r.section ?? '',
    category: r.category,
    machineTypeId: r.machineTypeId == null ? '' : String(r.machineTypeId),
    smv: String(r.smv),
    requiredGrade: r.requiredGrade ?? '',
    workAid: r.workAid ?? '',
  }),
  afterSave: (isNew) => (isNew ? 'It is added at the end of the sequence: place it with Arrange sequence.' : undefined),
};
