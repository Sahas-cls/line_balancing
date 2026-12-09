/** Zod building blocks shared by the master resources, with messages written for the form. */
import { z } from 'zod';
import type { Delegate } from './resource.js';

export const KEY_RE = /^[A-Za-z0-9._+-]+$/;

/** Business code: factory code, style number, EPF, op number, machine code. */
export const keyCode = (max = 20) =>
  z
    .string({ required_error: 'Required' })
    .trim()
    .min(1, 'Required')
    .max(max, `Up to ${max} characters`)
    .regex(KEY_RE, 'Letters, numbers and . _ + - only');

export const text = (max: number) =>
  z.string({ required_error: 'Required' }).trim().min(1, 'Required').max(max, `Up to ${max} characters`);

/** Optional text: empty string becomes null. */
export const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Up to ${max} characters`)
    .nullish()
    .transform((v) => (v ? v : null));

/** Required reference to another master, sent as a number or numeric string from a <select>. */
export const refId = (message: string) =>
  z.coerce.number({ invalid_type_error: message }).int(message).positive(message);

/** Optional reference: '' or null means none. */
export const optRefId = z
  .union([z.literal(''), z.null(), z.undefined(), z.coerce.number().int().positive('Pick a valid option')])
  .transform((v) => (v === '' || v == null ? null : v));

export const active = z.boolean().default(true);

/** Required whole number in [min, max], sent as a number or numeric string. */
export const intRange = (min: number, max: number) =>
  z.coerce
    .number({ required_error: 'Required', invalid_type_error: 'Enter a number' })
    .int('Whole numbers only')
    .min(min, `Must be at least ${min}`)
    .max(max, `Must be at most ${max}`);

/** Optional number in [min, max] with up to `dp` decimals: '' or null means none. */
export const optNumber = (min: number, max: number, dp = 0) =>
  z
    .union([
      z.literal(''),
      z.null(),
      z.undefined(),
      z.coerce
        .number({ invalid_type_error: 'Enter a number' })
        .min(min, `Must be at least ${min}`)
        .max(max, `Must be at most ${max}`)
        .refine((v) => Math.abs(v * 10 ** dp - Math.round(v * 10 ** dp)) < 1e-9, dp ? `Up to ${dp} decimals` : 'Whole numbers only'),
    ])
    .transform((v) => (v === '' || v == null ? null : v));

/** Message if `id` does not point to a live (not deleted) row, otherwise null. */
export async function missingRef(delegate: Delegate, id: unknown, message: string): Promise<string | null> {
  if (id == null || id === '') return null;
  const row = await delegate.findFirst({ where: { id: Number(id), deletedAt: null }, select: { id: true } });
  return row ? null : message;
}

/** Collects the non-null messages of async checks into a field-error map. */
export async function collect(checks: Record<string, Promise<string | null>>) {
  const entries = await Promise.all(Object.entries(checks).map(async ([k, p]) => [k, await p] as const));
  return Object.fromEntries(entries.filter(([, m]) => m)) as Record<string, string>;
}
