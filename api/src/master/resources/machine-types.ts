import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { listNames, plural } from '../../lib/text.js';
import { active, keyCode, optText, text } from '../fields.js';
import type { ResourceDef } from '../resource.js';

const include = {
  _count: { select: { operations: { where: { deletedAt: null } }, operatorSkills: true } },
} satisfies Prisma.MachineTypeInclude;
type Row = Prisma.MachineTypeGetPayload<{ include: typeof include }>;

export const machineTypes: ResourceDef<Row> = {
  path: 'machine-types',
  single: 'machine type',
  delegate: prisma.machineType,
  key: { field: 'code' },
  include,
  searchFields: ['code', 'name', 'stitchClass'],
  sorts: {
    code: (dir) => ({ code: dir }),
    name: (dir) => ({ name: dir }),
    stitchClass: (dir) => ({ stitchClass: dir }),
  },
  defaultSort: 'code',
  schema: z.object({
    code: keyCode(20),
    name: text(120),
    stitchClass: optText(10),
    isManual: z.boolean().default(false),
    isActive: active,
    showInSkillMatrix: z.boolean().default(true),
  }),
  inlineFields: ['showInSkillMatrix'],
  lockedOnEdit: ['code'],

  toDto: (r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    stitchClass: r.stitchClass,
    isManual: r.isManual,
    isActive: r.isActive,
    showInSkillMatrix: r.showInSkillMatrix,
    operationCount: r._count.operations,
    updatedAt: r.updatedAt,
  }),
  describe: (r) => `machine type ${r.code} · ${r.name}`,
  optionLabel: (r) => `${r.code} · ${r.name}`,

  async blockers(r) {
    const n = r._count.operations;
    if (!n) return [];
    const ops = await prisma.operation.findMany({
      where: { machineTypeId: r.id, deletedAt: null },
      select: { opNo: true, style: { select: { code: true } } },
      orderBy: [{ styleId: 'asc' }, { seq: 'asc' }],
      take: 8,
    });
    return [`Used by ${plural(n, 'operation')}: ${listNames(ops.map((o) => `op ${o.opNo} (style ${o.style.code})`), n)}`];
  },
  impact: async (r) =>
    r._count.operatorSkills
      ? `No operation uses it. Its skill-matrix column goes away; the ratings of ${plural(r._count.operatorSkills, 'operator')} are kept and come back if you undo.`
      : 'No operation uses it, so nothing else changes.',
};
