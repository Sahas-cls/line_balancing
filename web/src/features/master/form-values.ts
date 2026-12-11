import type { FieldDef, FieldErrors, FormValues } from './types';

/** Form strings -> request body. Keys that are not fields (e.g. a styleId from the filter) pass through. */
export function toPayload(fields: FieldDef[], values: FormValues): Record<string, unknown> {
  const out: Record<string, unknown> = { ...values };
  for (const f of fields) {
    const v = values[f.name];
    if (f.type === 'checkbox' || f.type === 'radio') out[f.name] = Boolean(v);
    else if (f.type === 'number') out[f.name] = v === '' || v == null ? null : Number(v);
    else if (typeof v === 'string') out[f.name] = v.trim();
  }
  return out;
}

/** Client-side checks mirroring the API's zod rules, so most mistakes are caught before a round trip. */
export function validateForm(fields: FieldDef[], values: FormValues, isNew: boolean): FieldErrors {
  const errors: FieldErrors = {};
  for (const f of fields) {
    if (f.type === 'checkbox' || f.type === 'radio' || (!isNew && f.lockOnEdit)) continue;
    const raw = values[f.name];
    const v = typeof raw === 'string' ? raw.trim() : '';

    if (!v) {
      if (f.required) errors[f.name] = 'Required';
      continue;
    }
    if (f.type === 'text') {
      if (f.maxLength && v.length > f.maxLength) errors[f.name] = `Up to ${f.maxLength} characters`;
      else if (f.pattern && !f.pattern.re.test(v)) errors[f.name] = f.pattern.message;
    }
    if (f.type === 'number') {
      const n = Number(v);
      if (!Number.isFinite(n)) errors[f.name] = 'Enter a number';
      else if (f.min != null && n < f.min) errors[f.name] = `Must be at least ${f.min}`;
      else if (f.max != null && n > f.max) errors[f.name] = `Must be at most ${f.max}`;
      else if (f.step === 1 && !Number.isInteger(n)) errors[f.name] = 'Whole numbers only';
    }
  }
  return errors;
}

/** Shared pattern for business codes; same rule as the API's keyCode(). */
export const CODE_PATTERN = { re: /^[A-Za-z0-9._+-]+$/, message: 'Letters, numbers and . _ + - only' };
