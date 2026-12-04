/**
 * Factory settings: the business rules every line of a factory uses.
 *
 *   GET  /?factoryId=                  current settings (defaults until first saved), confirmation, versions
 *   GET  /versions/:id                 one past version with all its values (what a plan made with it used)
 *   PUT  /:factoryId                   needs settings edit: change values; every changed field is logged.
 *                                      Changing a skill-level efficiency clears the IE confirmation.
 *   POST /:factoryId/confirm           needs settings edit: { confirm: boolean }  confirm or revoke the skill-level efficiencies
 *
 * Settings are versioned. Saving or confirming adds the next version; no version is ever changed or deleted.
 * Whatever is calculated from settings stores the version id (see currentSettings), so a later change never
 * alters past results. While efficiencies are not confirmed, balancing results are estimates.
 */
import { Router } from 'express';
import { z } from 'zod';
import type { FactorySettings, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { HttpError, validationError } from '../lib/errors.js';
import { can, requirePageAccess, requirePermission } from '../auth/permissions.js';

export const settingsRouter = Router();
settingsRouter.use(requirePageAccess('settings'));

export const DEFAULT_RAMP_UP = [15, 25, 35, 45, 55, 65];

/** The editable values, with the label each change is logged under. */
const FIELDS = {
  hoursPerDay: 'Working hours per day',
  breakMinutes: 'Breaks & planned downtime (min)',
  planEfficiency: 'Plan efficiency (%)',
  rampUp: 'Ramp-up ladder (%)',
  effLevel1: 'Skill level 1 efficiency (%)',
  effLevel2: 'Skill level 2 efficiency (%)',
  effLevel3: 'Skill level 3 efficiency (%)',
  effLevel4: 'Skill level 4 efficiency (%)',
  minSkillLevel: 'Lowest skill level allowed',
  maxOpsPerOperator: 'Max operations per operator',
  maxMachineTypesPerOperator: 'Max machine types per operator',
  maxOperatorsPerOperation: 'Max operators sharing one operation',
  minShareMinutes: 'Smallest useful share (min/h)',
} as const;
type Field = keyof typeof FIELDS;
const EFF_FIELDS: Field[] = ['effLevel1', 'effLevel2', 'effLevel3', 'effLevel4'];

const int = (min: number, max: number) =>
  z.coerce
    .number({ invalid_type_error: 'Enter a number' })
    .int('Whole numbers only')
    .min(min, `At least ${min}`)
    .max(max, `At most ${max}`);

const body = z
  .object({
    hoursPerDay: z.coerce
      .number({ invalid_type_error: 'Enter a number' })
      .min(1, 'At least 1')
      .max(24, 'At most 24')
      .refine((v) => Number.isInteger(v * 4), 'Use quarter hours (e.g. 8.5 or 9.25)'),
    breakMinutes: int(0, 600),
    planEfficiency: int(10, 100),
    rampUp: z
      .array(int(1, 100), { invalid_type_error: 'Enter percentages separated by commas' })
      .min(1, 'Enter at least one day')
      .max(30, 'At most 30 days'),
    effLevel1: int(5, 120),
    effLevel2: int(5, 120),
    effLevel3: int(5, 120),
    effLevel4: int(5, 120),
    minSkillLevel: int(1, 4),
    maxOpsPerOperator: int(1, 20),
    maxMachineTypesPerOperator: int(1, 10),
    maxOperatorsPerOperation: int(1, 10),
    minShareMinutes: int(0, 60),
  })
  .partial();

type Values = Record<Field, number | number[]>;

function defaults(): Values {
  return {
    hoursPerDay: 9,
    breakMinutes: 0,
    planEfficiency: 80,
    rampUp: DEFAULT_RAMP_UP,
    effLevel1: 30,
    effLevel2: 50,
    effLevel3: 70,
    effLevel4: 85,
    minSkillLevel: 2,
    maxOpsPerOperator: 4,
    maxMachineTypesPerOperator: 2,
    maxOperatorsPerOperation: 3,
    minShareMinutes: 6,
  };
}

function valuesOf(s: FactorySettings | null): Values {
  if (!s) return defaults();
  const v = Object.fromEntries((Object.keys(FIELDS) as Field[]).map((f) => [f, (s as unknown as Record<string, unknown>)[f]])) as Record<Field, unknown>;
  return {
    ...(v as Values),
    hoursPerDay: Number(v.hoursPerDay),
    rampUp: Array.isArray(v.rampUp) ? (v.rampUp as number[]) : DEFAULT_RAMP_UP,
  };
}

/** Checks between fields; returns field errors. */
function crossCheck(v: Values) {
  const errors: Record<string, string> = {};
  const minutes = (v.hoursPerDay as number) * 60;
  if ((v.breakMinutes as number) >= minutes) errors.breakMinutes = `Must be less than the ${minutes} working minutes`;
  for (let l = 2; l <= 4; l++) {
    const lower = v[`effLevel${l - 1}` as Field] as number;
    const here = v[`effLevel${l}` as Field] as number;
    if (here < lower) errors[`effLevel${l}`] = `Level ${l} should not be slower than level ${l - 1} (${lower} %)`;
  }
  const ramp = v.rampUp as number[];
  const drop = ramp.findIndex((x, i) => i > 0 && x < ramp[i - 1]!);
  if (drop > 0) errors.rampUp = `Day ${drop + 1} (${ramp[drop]} %) is lower than day ${drop} (${ramp[drop - 1]} %)`;
  return errors;
}

const show = (v: number | number[] | undefined) => (v == null ? null : Array.isArray(v) ? v.join(', ') : String(v));

async function factoryOr404(id: number) {
  const f = await prisma.factory.findFirst({ where: { id, deletedAt: null }, select: { id: true, code: true, name: true } });
  if (!f) throw new HttpError(404, 'This factory no longer exists', 'NOT_FOUND');
  return f;
}

const versionInclude = {
  effConfirmedBy: { select: { username: true } },
  createdBy: { select: { username: true } },
  changes: { orderBy: { id: 'asc' }, select: { id: true, field: true, oldValue: true, newValue: true } },
} satisfies Prisma.FactorySettingsInclude;
type Version = Prisma.FactorySettingsGetPayload<{ include: typeof versionInclude }>;

const labelOf = (field: string) => (field === 'efficiencyConfirmation' ? 'Efficiency confirmation' : (FIELDS[field as Field] ?? field));

function versionDto(v: Version) {
  const values = valuesOf(v);
  return {
    id: v.id,
    version: v.version,
    at: v.createdAt,
    by: v.createdBy?.username ?? null,
    values,
    availableMinutes: (values.hoursPerDay as number) * 60 - (values.breakMinutes as number),
    efficiencyConfirmed: v.effConfirmedAt ? { at: v.effConfirmedAt, by: v.effConfirmedBy?.username ?? null } : null,
    changes: v.changes.map((c) => ({ id: c.id, field: c.field, label: labelOf(c.field), from: c.oldValue, to: c.newValue })),
  };
}

/** The newest version of a factory's settings (null until first saved). */
function latest(db: Prisma.TransactionClient, factoryId: number) {
  return db.factorySettings.findFirst({ where: { factoryId }, orderBy: { version: 'desc' }, include: versionInclude });
}

/**
 * For anything calculated from settings (a balancing plan): the current version, created from the defaults if the
 * factory has never saved any. Store the returned id with the result so it always shows the settings it used.
 */
export async function currentSettings(db: Prisma.TransactionClient, factoryId: number) {
  const v = (await latest(db, factoryId)) ?? (await addVersion(db, factoryId, null, defaults(), { effConfirmedAt: null, effConfirmedById: null }, [], null));
  return versionDto(v);
}

/** Adds the next version with these values and its change log rows; never changes an existing version. */
async function addVersion(
  db: Prisma.TransactionClient,
  factoryId: number,
  prev: Version | null,
  values: Values,
  confirmation: { effConfirmedAt: Date | null; effConfirmedById: number | null },
  changes: { field: string; oldValue: string | null; newValue: string | null }[],
  userId: number | null,
) {
  const created = await db.factorySettings.create({
    data: {
      factoryId,
      version: (prev?.version ?? 0) + 1,
      ...(values as Record<string, unknown>),
      rampUp: values.rampUp as number[],
      ...confirmation,
      createdById: userId,
    } as Prisma.FactorySettingsUncheckedCreateInput,
  });
  if (changes.length && userId) {
    await db.settingChange.createMany({ data: changes.map((c) => ({ ...c, factoryId, settingsId: created.id, changedById: userId })) });
  }
  return db.factorySettings.findUniqueOrThrow({ where: { id: created.id }, include: versionInclude });
}

/** Two admins saving at once both read version n: the unique (factory, version) key makes the second one fail. */
async function withNextVersion<T>(fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002') {
      throw new HttpError(409, 'Someone else changed these settings at the same time. Reload and try again.', 'STALE');
    }
    throw e;
  }
}

async function dto(factoryId: number, canEdit: boolean) {
  const [factory, versions] = await Promise.all([
    factoryOr404(factoryId),
    prisma.factorySettings.findMany({ where: { factoryId }, orderBy: { version: 'desc' }, take: 100, include: versionInclude }),
  ]);
  const cur = versions[0] ? versionDto(versions[0]) : null;
  const values = cur?.values ?? defaults();
  return {
    factory,
    values,
    saved: Boolean(cur),
    version: cur ? { id: cur.id, version: cur.version } : null,
    availableMinutes: (values.hoursPerDay as number) * 60 - (values.breakMinutes as number),
    efficiencyConfirmed: cur?.efficiencyConfirmed ?? null,
    updated: cur ? { at: cur.at, by: cur.by } : null,
    canEdit,
    versions: versions.map(versionDto),
  };
}

settingsRouter.get('/', async (req, res) => {
  const { factoryId } = z.object({ factoryId: z.coerce.number().int().positive() }).parse(req.query);
  res.json({ data: await dto(factoryId, can(req.user, 'settings', 'edit')) });
});

settingsRouter.get('/versions/:id', async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const v = await prisma.factorySettings.findUnique({ where: { id }, include: versionInclude });
  if (!v) throw new HttpError(404, 'This settings version does not exist', 'NOT_FOUND');
  res.json({ data: versionDto(v) });
});

settingsRouter.put('/:factoryId', requirePermission('settings', 'edit'), async (req, res) => {
  const factoryId = z.coerce.number().int().positive().parse(req.params.factoryId);
  await factoryOr404(factoryId);
  const patch = body.parse(req.body);

  const current = await latest(prisma, factoryId);
  const before = valuesOf(current);
  const after = { ...before, ...patch } as Values;
  const errors = crossCheck(after);
  if (Object.keys(errors).length) throw validationError(errors);

  const changed = (Object.keys(FIELDS) as Field[]).filter((f) => show(before[f]) !== show(after[f]));
  if (changed.length) {
    const effChanged = changed.some((f) => EFF_FIELDS.includes(f));
    const keepConfirmation = !effChanged && current?.effConfirmedAt;
    const changes: { field: string; oldValue: string | null; newValue: string | null }[] = changed.map((f) => ({ field: f, oldValue: show(before[f]), newValue: show(after[f]) }));
    if (effChanged && current?.effConfirmedAt) changes.push({ field: 'efficiencyConfirmation', oldValue: 'Confirmed', newValue: 'Cleared (an efficiency changed)' });
    await withNextVersion(() =>
      prisma.$transaction((tx) =>
        addVersion(
          tx,
          factoryId,
          current,
          after,
          keepConfirmation ? { effConfirmedAt: current.effConfirmedAt, effConfirmedById: current.effConfirmedById } : { effConfirmedAt: null, effConfirmedById: null },
          changes,
          req.user!.id,
        ),
      ),
    );
  }
  res.json({ data: { ...(await dto(factoryId, true)), changed: changed.length } });
});

settingsRouter.post('/:factoryId/confirm', requirePermission('settings', 'edit'), async (req, res) => {
  const factoryId = z.coerce.number().int().positive().parse(req.params.factoryId);
  await factoryOr404(factoryId);
  const { confirm } = z.object({ confirm: z.boolean() }).parse(req.body);
  const current = await latest(prisma, factoryId);
  const was = Boolean(current?.effConfirmedAt);
  if (was !== confirm) {
    const values = valuesOf(current);
    const stamp = confirm ? { effConfirmedAt: new Date(), effConfirmedById: req.user!.id } : { effConfirmedAt: null, effConfirmedById: null };
    const change = {
      field: 'efficiencyConfirmation',
      oldValue: was ? 'Confirmed' : 'Not confirmed',
      newValue: confirm ? `Confirmed (${EFF_FIELDS.map((f) => values[f]).join(' / ')} %)` : 'Revoked',
    };
    await withNextVersion(() => prisma.$transaction((tx) => addVersion(tx, factoryId, current, values, stamp, [change], req.user!.id)));
  }
  res.json({ data: await dto(factoryId, true) });
});
