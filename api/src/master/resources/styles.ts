import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { listNames, plural } from '../../lib/text.js';
import { active, keyCode, optNumber, optText } from '../fields.js';
import type { ResourceDef } from '../resource.js';

const include = {
  _count: {
    select: {
      operations: { where: { deletedAt: null } },
      lines: { where: { deletedAt: null } },
    },
  },
} satisfies Prisma.StyleInclude;
type Row = Prisma.StyleGetPayload<{ include: typeof include }>;

export const styles: ResourceDef<Row> = {
  path: 'styles',
  single: 'style',
  delegate: prisma.style,
  key: { field: 'code' },
  include,
  searchFields: ['code', 'product', 'buyer', 'description'],
  sorts: {
    code: (dir) => ({ code: dir }),
    product: (dir) => ({ product: dir }),
    buyer: (dir) => ({ buyer: dir }),
  },
  defaultSort: 'code',
  schema: z.object({
    code: keyCode(30),
    product: optText(120),
    buyer: optText(80),
    description: optText(255),
    isActive: active,
    // Planned headcount for the OBD (MO's and HEL's): MAN LVL = SMV ÷ (line SMV ÷ headcount).
    plannedOperators: optNumber(0, 999),
    plannedHelpers: optNumber(0, 999),
  }),
  lockedOnEdit: ['code'],

  toDto: (r) => ({
    id: r.id,
    code: r.code,
    product: r.product,
    buyer: r.buyer,
    description: r.description,
    isActive: r.isActive,
    plannedOperators: r.plannedOperators,
    plannedHelpers: r.plannedHelpers,
    operationCount: r._count.operations,
    lineCount: r._count.lines,
    updatedAt: r.updatedAt,
  }),
  describe: (r) => `style ${r.code}${r.product ? ` · ${r.product}` : ''}`,
  optionLabel: (r) => `${r.code}${r.product ? ` · ${r.product}` : ''}`,

  async blockers(r) {
    const n = r._count.lines;
    if (!n) return [];
    const lines = await prisma.line.findMany({
      where: { currentStyleId: r.id, deletedAt: null },
      select: { name: true },
      orderBy: { code: 'asc' },
      take: 8,
    });
    return [`${listNames(lines.map((l) => l.name), n)} ${n === 1 ? 'runs' : 'run'} it as the current style`];
  },
  async impact(r) {
    const n = r._count.operations;
    return n
      ? `Its ${plural(n, 'operation')} ${n === 1 ? 'is' : 'are'} deleted with it.`
      : 'The style has no operations, so nothing else changes.';
  },

  // A style owns its bulletin: delete and restore its operations together, matched by the same timestamp.
  async softDelete(r, at) {
    await prisma.$transaction([
      prisma.operation.updateMany({ where: { styleId: r.id, deletedAt: null }, data: { deletedAt: at } }),
      prisma.style.update({ where: { id: r.id }, data: { deletedAt: at } }),
    ]);
  },
  async restore(r) {
    await prisma.$transaction([
      prisma.operation.updateMany({ where: { styleId: r.id, deletedAt: r.deletedAt }, data: { deletedAt: null } }),
      prisma.style.update({ where: { id: r.id }, data: { deletedAt: null } }),
    ]);
  },
};
