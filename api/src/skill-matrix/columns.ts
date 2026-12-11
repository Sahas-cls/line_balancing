/**
 * Which records are skill-matrix columns. Shared by the matrix and by the operator ability counts,
 * so a count is always "number of columns rated" for the same set of columns.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';

/** Machine skill columns: live, active, non-manual machine types shown in the matrix (helper/press/check tables are left out). */
export const machineColumnWhere = { deletedAt: null, isActive: true, isManual: false, showInSkillMatrix: true } satisfies Prisma.MachineTypeWhereInput;

/** Operation skill columns: live, active skill operations shown in the matrix, of a live, active grade. */
export const operationColumnWhere = {
  deletedAt: null,
  isActive: true,
  showInSkillMatrix: true,
  grade: { deletedAt: null, isActive: true },
} satisfies Prisma.SkillOperationWhereInput;

export const SKILL_LEVELS = [1, 2, 3, 4] as const;

export interface MatrixColumns {
  machines: { id: number; code: string; name: string }[];
  grades: { id: number; code: string; name: string; operations: { id: number; name: string }[] }[];
}

export async function loadColumns(): Promise<MatrixColumns> {
  const [machines, grades] = await Promise.all([
    prisma.machineType.findMany({
      where: machineColumnWhere,
      select: { id: true, code: true, name: true },
      orderBy: [{ code: 'asc' }],
    }),
    prisma.operationGrade.findMany({
      where: { deletedAt: null, isActive: true },
      select: {
        id: true,
        code: true,
        name: true,
        operations: {
          where: { deletedAt: null, isActive: true, showInSkillMatrix: true },
          select: { id: true, name: true },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        },
      },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    }),
  ]);
  return { machines, grades };
}
