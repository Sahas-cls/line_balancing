import { Shirt } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ActiveBadge } from '@/components/ui';
import { plural } from '@/lib/format';
import { CODE_PATTERN } from '../form-values';
import type { MasterConfig } from '../types';

export interface StyleRow {
  id: number;
  code: string;
  product: string | null;
  buyer: string | null;
  description: string | null;
  isActive: boolean;
  plannedOperators: number | null;
  plannedHelpers: number | null;
  operationCount: number;
  lineCount: number;
}

export const stylesConfig: MasterConfig<StyleRow> = {
  resource: 'styles',
  title: 'Styles',
  single: 'style',
  addLabel: 'Add style',
  icon: Shirt,
  description: 'Garment styles. Each style has its own operation bulletin, edited under Operations.',
  keyField: 'code',
  label: (r) => `style ${r.code}${r.product ? ` · ${r.product}` : ''}`,
  searchPlaceholder: 'Search style, product, buyer',

  columns: [
    { header: 'Style', sortKey: 'code', cell: (r) => <span className="font-mono font-semibold">{r.code}</span> },
    { header: 'Product', sortKey: 'product', cell: (r) => <span className="font-medium text-slate-800">{r.product || '—'}</span> },
    { header: 'Buyer', sortKey: 'buyer', cell: (r) => r.buyer || '—' },
    {
      header: 'Operations',
      cell: (r) => (
        <Link className="text-brand-700 hover:underline" to={`/master/operations?styleId=${r.id}`}>
          {r.operationCount ? plural(r.operationCount, 'operation') : 'Add operations'}
        </Link>
      ),
    },
    {
      header: 'Planned MO + HEL',
      className: 'text-right tabular-nums',
      cell: (r) =>
        r.plannedOperators == null && r.plannedHelpers == null ? (
          <span className="text-slate-400">—</span>
        ) : (
          `${r.plannedOperators ?? 0} + ${r.plannedHelpers ?? 0}`
        ),
    },
    { header: 'Lines running it', className: 'text-right tabular-nums', cell: (r) => r.lineCount },
    { header: 'Status', cell: (r) => <ActiveBadge active={r.isActive} /> },
  ],

  fields: [
    { name: 'code', label: 'Style number', type: 'text', required: true, lockOnEdit: true, mono: true, maxLength: 30, pattern: CODE_PATTERN, placeholder: '10356563' },
    { name: 'product', label: 'Product', type: 'text', maxLength: 120, placeholder: "Ladies' T-shirt" },
    { name: 'buyer', label: 'Buyer', type: 'text', maxLength: 80, placeholder: 'VS' },
    { name: 'description', label: 'Description', type: 'text', maxLength: 255, wide: true },
    { name: 'plannedOperators', label: "Planned machine operators (MO's)", type: 'number', min: 0, max: 999, step: 1, placeholder: '15', hint: 'Sets MAN LVL on the Operations page' },
    { name: 'plannedHelpers', label: "Planned helpers (HEL's)", type: 'number', min: 0, max: 999, step: 1, placeholder: '1', hint: 'Read from the OB GSD "MO + HLP" at import' },
    { name: 'isActive', label: 'Active: can be put on a line', type: 'checkbox', wide: true },
  ],
  blank: () => ({ code: '', product: '', buyer: '', description: '', plannedOperators: '', plannedHelpers: '', isActive: true }),
  toForm: (r) => ({
    code: r.code,
    product: r.product ?? '',
    buyer: r.buyer ?? '',
    description: r.description ?? '',
    plannedOperators: r.plannedOperators == null ? '' : String(r.plannedOperators),
    plannedHelpers: r.plannedHelpers == null ? '' : String(r.plannedHelpers),
    isActive: r.isActive,
  }),
  afterSave: (isNew) => (isNew ? 'Add its operations under Operations.' : undefined),

  blockHint: (
    <>
      Give those lines another current style first (Master setup → Lines → Edit). To stop using a style but keep its
      bulletin, edit it and untick <b>Active</b>.
    </>
  ),
};
