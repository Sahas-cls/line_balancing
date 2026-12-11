import type { ComponentType, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

/** Every master row has a numeric id; most have an Active flag. */
export interface MasterRow {
  id: number;
  isActive?: boolean;
}

/** Form state: text, number and select inputs hold strings; checkboxes hold booleans. */
export type FormValues = Record<string, string | boolean>;
export type FieldErrors = Record<string, string>;

export interface Option {
  value: number | string;
  label: string;
  inactive?: boolean;
}

interface FieldBase {
  name: string;
  label: string;
  required?: boolean;
  /** Business codes: editable only while creating. */
  lockOnEdit?: boolean;
  hint?: ReactNode;
  placeholder?: string;
  /** Spans both columns of the form grid. */
  wide?: boolean;
}

export type FieldDef =
  | (FieldBase & { type: 'text'; maxLength?: number; pattern?: { re: RegExp; message: string }; suggestions?: string[]; mono?: boolean })
  | (FieldBase & { type: 'number'; min?: number; max?: number; step?: number })
  | (FieldBase & { type: 'select'; options?: Option[]; optionsFrom?: string; emptyLabel?: string })
  | (FieldBase & { type: 'checkbox' })
  /** Yes/No choice stored as a boolean. */
  | (FieldBase & { type: 'radio'; trueLabel?: string; falseLabel?: string });

export interface ColumnDef<T> {
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
  /** Server-side ?sort= key. Omit for columns that cannot be sorted. */
  sortKey?: string;
  /** Editable in the list by users with edit access (the API resource must list the field in inlineFields). */
  inline?: InlineEdit<T>;
}

/** One field edited in place: click the cell, change it, Enter or click away saves, Escape cancels. */
export type InlineEdit<T> = {
  field: string;
  /** Name in messages: "REQ EMP of op 9 changed to 2.5". */
  label: string;
  /** Current value as the input shows it ('' for none). */
  value: (row: T) => string;
} & (
  | { type: 'select'; options: { value: string; label: string }[]; emptyLabel?: string }
  | { type: 'number'; min?: number; max?: number; step?: number; decimals?: number }
  /** A checkbox that saves as soon as it is clicked. value() gives 'true' or 'false'. */
  | { type: 'checkbox' }
);

/** A list filter backed by another master's options, kept in the URL as ?<param>=<id>. */
export interface FilterDef {
  param: string;
  label: string;
  optionsFrom: string;
  allLabel?: string;
  /** The list only makes sense for one value (operations of one style): the first option is picked automatically. */
  required?: boolean;
  /** Shown when a required filter has no options at all. */
  emptyHint?: ReactNode;
}

export interface ListMeta {
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
}

export interface ListResponse<T> {
  data: T[];
  meta: ListMeta;
  summary?: Record<string, number>;
}

export interface DeleteCheck {
  label: string;
  blockers: string[];
  impact: string | null;
}

export interface BannerProps {
  summary?: Record<string, number>;
  filters: Record<string, string>;
}

/**
 * Everything page-factory needs to build a master page: list, search, filters, paging,
 * add/edit form, delete with in-use checks, and undo.
 */
export interface MasterConfig<T extends MasterRow> {
  /** API path under /api/master and URL segment under /master. */
  resource: string;
  title: string;
  /** Singular noun for messages: 'machine type'. */
  single: string;
  addLabel: string;
  icon: LucideIcon;
  description: ReactNode;
  /** Business key shown in messages: 'code', 'epf', 'opNo'. */
  keyField: keyof T & string;
  /** Long label for dialogs: 'factory AVS · Avissawella plant'. */
  label: (row: T) => string;
  columns: ColumnDef<T>[];
  fields: FieldDef[];
  filters?: FilterDef[];
  searchPlaceholder?: string;
  /** Initial form values for Add. Receives the current filter values. */
  blank: (filters: Record<string, string>) => FormValues;
  toForm: (row: T) => FormValues;
  Banner?: ComponentType<BannerProps>;
  /** Extra buttons next to Add, e.g. a link to a tool for the current filter. */
  headerActions?: (filters: Record<string, string>) => ReactNode;
  /** Extra sentence for the toast after a save. */
  afterSave?: (isNew: boolean) => string | undefined;
  /** What to do instead, shown when a delete is blocked. */
  blockHint?: ReactNode;
}
