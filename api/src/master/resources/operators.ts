import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { active, collect, keyCode, missingRef, refId, text } from '../fields.js';
import { machineColumnWhere, operationColumnWhere } from '../../skill-matrix/columns.js';
import type { ResourceDef } from '../resource.js';

export const GRADES = ['A+', 'A', 'B', 'C', 'D'] as const;
export const KINDS = ['ROSTER', 'FLOATER', 'TRAINEE'] as const;

const include = {
  line: { select: { code: true, name: true } },
  // Ability counts come from the skill matrix: how many machine / operation columns the operator is rated on.
  _count: { select: { machineSkills: { where: { machineType: machineColumnWhere } } } },
  operationSkills: {
    where: { skillOperation: operationColumnWhere },
    select: { skillOperation: { select: { grade: { select: { code: true } } } } },
  },
} satisfies Prisma.OperatorInclude;
type Row = Prisma.OperatorGetPayload<{ include: typeof include }>;

function countByGrade(codes: string[]) {
  const out: Record<string, number> = {};
  for (const c of codes) out[c] = (out[c] ?? 0) + 1;
  return out;
}

export const operators: ResourceDef<Row> = {
  path: 'operators',
  single: 'operator',
  delegate: prisma.operator,
  key: { field: 'epf' },
  include,
  searchFields: ['epf', 'name', 'callingName', 'grade', 'line.code', 'line.name'],
  sorts: {
    epf: (dir) => ({ epf: dir }),
    name: (dir) => ({ name: dir }),
    callingName: (dir) => ({ callingName: dir }),
    grade: (dir) => ({ grade: dir }),
    line: (dir) => ({ line: { code: dir } }),
  },
  defaultSort: 'epf',
  filters: { lineId: (id) => ({ lineId: id }) },
  schema: z.object({
    epf: keyCode(20),
    name: text(120),
    callingName: text(70),
    grade: z.enum(GRADES, { message: 'Pick a grade' }),
    kind: z.enum(KINDS, { message: 'Pick a type' }),
    lineId: refId('Pick a line'),
    isActive: active,
  }),
  lockedOnEdit: ['epf'],

  validate: (d) => collect({ lineId: missingRef(prisma.line, d.lineId, 'This line no longer exists') }),

  toDto: (r) => ({
    id: r.id,
    epf: r.epf,
    name: r.name,
    callingName: r.callingName,
    grade: r.grade,
    kind: r.kind,
    machineAbility: r._count.machineSkills,
    opAbility: countByGrade(r.operationSkills.map((s) => s.skillOperation.grade.code)),
    lineId: r.lineId,
    line: r.line,
    isActive: r.isActive,
    updatedAt: r.updatedAt,
  }),
  describe: (r) => `operator ${r.epf} · ${r.name}`,
  optionLabel: (r) => `${r.epf} · ${r.name}`,

  impact: async () => 'They are removed from the operator list and from line counts.',
};
