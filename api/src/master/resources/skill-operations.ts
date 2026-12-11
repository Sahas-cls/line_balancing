import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { plural } from '../../lib/text.js';
import { active, collect, intRange, missingRef, refId, text } from '../fields.js';
import type { ResourceDef } from '../resource.js';

const include = {
  grade: { select: { code: true, name: true, sortOrder: true } },
  _count: { select: { ratings: true } },
} satisfies Prisma.SkillOperationInclude;
type Row = Prisma.SkillOperationGetPayload<{ include: typeof include }>;

/** Operation families rated in the skill matrix, e.g. "Zipper att / Collar att close" (grade A). */
export const skillOperations: ResourceDef<Row> = {
  path: 'skill-operations',
  single: 'skill operation',
  delegate: prisma.skillOperation,
  key: { field: 'name', scope: ['gradeId'] },
  include,
  searchFields: ['name', 'grade.code', 'grade.name'],
  sorts: {
    order: (dir) => [{ grade: { sortOrder: dir } }, { sortOrder: dir }, { name: dir }],
    name: (dir) => ({ name: dir }),
    grade: (dir) => [{ grade: { sortOrder: dir } }, { sortOrder: dir }],
  },
  defaultSort: 'order',
  filters: { gradeId: (id) => ({ gradeId: id }) },
  inlineFields: ['showInSkillMatrix'],
  schema: z.object({
    gradeId: refId('Pick a grade'),
    name: text(160),
    sortOrder: intRange(0, 999),
    isActive: active,
    showInSkillMatrix: z.boolean().default(true),
  }),

  validate: (d) => collect({ gradeId: missingRef(prisma.operationGrade, d.gradeId, 'This grade no longer exists') }),

  toDto: (r) => ({
    id: r.id,
    gradeId: r.gradeId,
    grade: r.grade,
    name: r.name,
    sortOrder: r.sortOrder,
    isActive: r.isActive,
    showInSkillMatrix: r.showInSkillMatrix,
    ratedCount: r._count.ratings,
    updatedAt: r.updatedAt,
  }),
  describe: (r) => `skill operation ${r.grade.code} · ${r.name}`,
  optionLabel: (r) => `${r.grade.code} · ${r.name}`,

  impact: async (r) =>
    r._count.ratings
      ? `Its column leaves the skill matrix. The ratings of ${plural(r._count.ratings, 'operator')} are kept and come back if you undo.`
      : 'No operator is rated on it yet, so only its empty column leaves the skill matrix.',
};
