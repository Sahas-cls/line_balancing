import { useState, type FormEvent } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import clsx from 'clsx';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/ui';
import { ApiError, errorMessage } from '@/lib/api';
import { useMasterActions, useOptions } from './master-api';
import { toPayload, validateForm } from './form-values';
import type { FieldDef, FieldErrors, FormValues, MasterConfig, MasterRow } from './types';

interface Props<T extends MasterRow> {
  cfg: MasterConfig<T>;
  /** null = Add */
  row: T | null;
  filters: Record<string, string>;
  onClose: () => void;
}

export function MasterFormModal<T extends MasterRow>({ cfg, row, filters, onClose }: Props<T>) {
  const isNew = row === null;
  const [values, setValues] = useState<FormValues>(() => (row ? cfg.toForm(row) : cfg.blank(filters)));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const { create, update } = useMasterActions(cfg);
  const saving = create.isPending || update.isPending;

  const set = (name: string, value: string | boolean) => {
    setValues((v) => ({ ...v, [name]: value }));
    setErrors(({ [name]: _cleared, ...rest }) => rest);
  };

  const focusField = (name: string) => setTimeout(() => document.getElementById(`mf-${name}`)?.focus(), 0);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (saving) return;
    setFormError(null);
    const found = validateForm(cfg.fields, values, isNew);
    if (Object.keys(found).length) {
      setErrors(found);
      focusField(Object.keys(found)[0]!);
      return;
    }
    const body = toPayload(cfg.fields, values);
    try {
      if (row) await update.mutateAsync({ row, body });
      else await create.mutateAsync(body);
      onClose();
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) {
        // Field errors on inputs this form shows go under the input; anything else goes in the banner.
        const shown = new Set(cfg.fields.map((f) => f.name));
        const mine = Object.fromEntries(Object.entries(err.fields).filter(([k]) => shown.has(k)));
        const other = Object.entries(err.fields).filter(([k]) => !shown.has(k)).map(([, m]) => m);
        setErrors(mine);
        if (other.length) setFormError(other.join('. '));
        const first = Object.keys(mine)[0];
        if (first) focusField(first);
      } else {
        setFormError(errorMessage(err));
      }
    }
  }

  return (
    <Modal
      wide
      title={isNew ? cfg.addLabel : `Edit ${cfg.single} ${String(row[cfg.keyField])}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button className="btn-primary" onClick={() => submit()} disabled={saving}>
            {saving ? <Spinner className="border-white/40 border-t-white" /> : <Check className="h-4 w-4" />}
            {isNew ? `Add ${cfg.single}` : 'Save changes'}
          </button>
        </>
      }
    >
      {formError && (
        <div className="mb-4 flex gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-700" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {formError}
        </div>
      )}
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit} noValidate>
        {cfg.fields.map((f) => (
          <Field key={f.name} field={f} value={values[f.name]} error={errors[f.name]} locked={!isNew && Boolean(f.lockOnEdit)} onChange={(v) => set(f.name, v)} />
        ))}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

interface FieldProps {
  field: FieldDef;
  value: string | boolean | undefined;
  error?: string;
  locked: boolean;
  onChange: (value: string | boolean) => void;
}

function Field({ field: f, value, error, locked, onChange }: FieldProps) {
  const id = `mf-${f.name}`;
  const wide = f.wide ? 'sm:col-span-2' : '';

  if (f.type === 'checkbox') {
    return (
      <label className={clsx('flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-3 text-sm text-slate-700', wide)}>
        <input id={id} type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
        <span>{f.label}</span>
      </label>
    );
  }

  if (f.type === 'radio') {
    const choices = [
      { v: true, label: f.trueLabel ?? 'Yes' },
      { v: false, label: f.falseLabel ?? 'No' },
    ];
    return (
      <fieldset className={clsx('rounded-lg border border-slate-200 p-3 text-sm text-slate-700', wide)}>
        <legend className="px-1 text-sm font-medium text-slate-700">{f.label}</legend>
        <div className="flex gap-6">
          {choices.map((c) => (
            <label key={String(c.v)} className="flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name={id}
                className="h-4 w-4 border-slate-300 text-brand-600"
                checked={Boolean(value) === c.v}
                disabled={locked}
                onChange={() => onChange(c.v)}
              />
              <span>{c.label}</span>
            </label>
          ))}
        </div>
        {f.hint && <p className="mt-1 text-xs text-slate-500">{f.hint}</p>}
      </fieldset>
    );
  }

  const str = typeof value === 'string' ? value : '';
  const describedBy = error ? `${id}-err` : undefined;
  const common = {
    id,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
    className: clsx('input', error && 'input-error', f.type === 'text' && f.mono && 'font-mono'),
  } as const;

  let input;
  if (f.type === 'select') {
    input = <SelectInput field={f} value={str} locked={locked} onChange={onChange} common={common} />;
  } else {
    const listId = f.type === 'text' && f.suggestions ? `${id}-list` : undefined;
    input = (
      <>
        <input
          {...common}
          type={f.type === 'number' ? 'number' : 'text'}
          inputMode={f.type === 'number' ? 'decimal' : undefined}
          value={str}
          disabled={locked}
          placeholder={f.placeholder}
          step={f.type === 'number' ? f.step : undefined}
          min={f.type === 'number' ? f.min : undefined}
          max={f.type === 'number' ? f.max : undefined}
          maxLength={f.type === 'text' ? f.maxLength : undefined}
          list={listId}
          autoComplete="off"
          onChange={(e) => onChange(e.target.value)}
        />
        {listId && f.type === 'text' && (
          <datalist id={listId}>
            {f.suggestions!.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        )}
      </>
    );
  }

  return (
    <div className={wide}>
      <label className="label" htmlFor={id}>
        {f.label}
        {f.required && !locked && <span className="text-rose-500"> *</span>}
      </label>
      {input}
      {error ? (
        <p id={describedBy} className="mt-1 text-xs text-rose-600">{error}</p>
      ) : locked ? (
        <p className="mt-1 text-xs text-slate-400">Fixed once created</p>
      ) : f.hint ? (
        <p className="mt-1 text-xs text-slate-500">{f.hint}</p>
      ) : null}
    </div>
  );
}

function SelectInput({
  field: f,
  value,
  locked,
  onChange,
  common,
}: {
  field: Extract<FieldDef, { type: 'select' }>;
  value: string;
  locked: boolean;
  onChange: (v: string) => void;
  common: Record<string, unknown>;
}) {
  const remote = useOptions(f.optionsFrom);
  const options = f.options ?? remote.data ?? [];
  const loading = Boolean(f.optionsFrom) && remote.isLoading;

  return (
    <select {...common} value={value} disabled={locked || loading} onChange={(e) => onChange(e.target.value)}>
      {f.required ? (
        <option value="" disabled>
          {loading ? 'Loading…' : options.length ? 'Select…' : '— none available —'}
        </option>
      ) : (
        <option value="">{f.emptyLabel ?? '— None —'}</option>
      )}
      {options.map((o) => (
        <option key={o.value} value={String(o.value)}>
          {o.label}
          {o.inactive ? ' (inactive)' : ''}
        </option>
      ))}
    </select>
  );
}
