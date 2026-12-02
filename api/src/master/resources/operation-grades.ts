import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { listNames, plural } from '../../lib/text.js';
import { active, intRange, keyCode, text } from '../fields.js';
import type { ResourceDef } from '../resource.js';

const include = {
  _count: { select: { operations: { where: { deletedAt: null } } } },
} satisfies Prisma.OperationGradeInclude;
type Row = Prisma.OperationGradeGetPayload<{ include: typeof include }>;

/** Skill-matrix grades (A, B, C…). Each grade is a column group of the skill matrix. */
export const operationGrades: ResourceDef<Row> = {
  path: 'operation-grades',
  single: 'operation grade',
  delegate: prisma.operationGrade,
  key: { field: 'code' },
  include,
  searchFields: ['code', 'name'],
  sorts: {
    sortOrder: (dir) => [{ sortOrder: dir }, { code: dir }],
    code: (dir) => ({ code: dir }),
    name: (dir) => ({ name: dir }),
  },
  defaultSort: 'sortOrder',
  schema: z.object({
    code: keyCode(5),
    name: text(60),
    sortOrder: intRange(0, 999),
    isActive: active,
  }),
  lockedOnEdit: ['code'],

  toDto: (r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    sortOrder: r.sortOrder,
    isActive: r.isActive,
    operationCount: r._count.operations,
    updatedAt: r.updatedAt,
  }),
  describe: (r) => `grade ${r.code} · ${r.name}`,
  optionLabel: (r) => `${r.code} · ${r.name}`,

  async blockers(r) {
    const n = r._count.operations;
    if (!n) return [];
    const ops = await prisma.skillOperation.findMany({
      where: { gradeId: r.id, deletedAt: null },
      select: { name: true },
      orderBy: { sortOrder: 'asc' },
      take: 8,
    });
    return [`Has ${plural(n, 'skill operation')}: ${listNames(ops.map((o) => o.name), n)}`];
  },
  impact: async () => 'It has no skill operations, so the skill matrix does not change.',
};
