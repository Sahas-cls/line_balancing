import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { collect, keyCode, missingRef, optText, refId, text } from '../fields.js';
import type { ResourceDef } from '../resource.js';

export const OP_GRADES = ['A', 'B', 'C', 'D'] as const;

const include = {
  style: { select: { code: true, product: true } },
  machineType: { select: { code: true, name: true, isManual: true } },
} satisfies Prisma.OperationInclude;
type Row = Prisma.OperationGetPayload<{ include: typeof include }>;

const smv = z.coerce
  .number({ invalid_type_error: 'Enter a number' })
  .min(0.0001, 'Must be at least 0.0001')
  .max(60, 'Must be at most 60')
  .transform((v) => Math.round(v * 10_000) / 10_000);

export const operations: ResourceDef<Row> = {
  path: 'operations',
  single: 'operation',
  delegate: prisma.operation,
  key: { field: 'opNo', scope: ['styleId'] },
  include,
  searchFields: ['opNo', 'name', 'section', 'workAid', 'machineType.code'],
  sorts: {
    seq: (dir) => ({ seq: dir }),
    opNo: (dir) => ({ opNo: dir }),
    name: (dir) => ({ name: dir }),
    section: (dir) => ({ section: dir }),
    machine: (dir) => ({ machineType: { code: dir } }),
    smv: (dir) => ({ smv: dir }),
  },
  defaultSort: 'seq',
  filters: {
    styleId: (id) => ({ styleId: id }),
    machineTypeId: (id) => ({ machineTypeId: id }),
  },
  schema: z.object({
    styleId: refId('Pick a style'),
    opNo: keyCode(20),
    seq: z.coerce
      .number({ invalid_type_error: 'Enter a number' })
      .int('Whole numbers only')
      .min(1, 'Must be at least 1')
      .max(9999, 'Must be at most 9999'),
    name: text(160),
    section: optText(40),
    machineTypeId: refId('Pick a machine'),
    smv,
    requiredGrade: z
      .union([z.literal(''), z.enum(OP_GRADES, { message: 'Pick A, B, C or D' })])
      .nullish()
      .transform((v) => v || null),
    workAid: optText(120),
  }),
  lockedOnEdit: ['styleId', 'opNo'],

  validate: (d) =>
    collect({
      styleId: missingRef(prisma.style, d.styleId, 'This style no longer exists'),
      machineTypeId: missingRef(prisma.machineType, d.machineTypeId, 'This machine type no longer exists'),
    }),

  toDto: (r) => ({
    id: r.id,
    styleId: r.styleId,
    style: r.style,
    opNo: r.opNo,
    seq: r.seq,
    name: r.name,
    section: r.section,
    machineTypeId: r.machineTypeId,
    machineType: r.machineType,
    smv: Number(r.smv),
    requiredGrade: r.requiredGrade,
    workAid: r.workAid,
    updatedAt: r.updatedAt,
  }),
  describe: (r) => `op ${r.opNo} · ${r.name}`,
  optionLabel: (r) => `${r.opNo} · ${r.name}`,

  impact: async (r) => `The total SMV of style ${r.style.code} drops by ${Number(r.smv).toFixed(4)}.`,

  async summary(where) {
    const agg = await prisma.operation.aggregate({
      where: where as Prisma.OperationWhereInput,
      _sum: { smv: true },
      _count: { _all: true },
    });
    return { totalSmv: Number(agg._sum.smv ?? 0), count: agg._count._all };
  },
};
