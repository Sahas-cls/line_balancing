import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { plural } from '../../lib/text.js';
import { active, collect, keyCode, missingRef, optRefId, optText, refId, text } from '../fields.js';
import type { ResourceDef } from '../resource.js';

const include = {
  factory: { select: { code: true, name: true, isActive: true } },
  currentStyle: { select: { code: true, product: true, buyer: true } },
  _count: { select: { operators: { where: { deletedAt: null } } } },
} satisfies Prisma.LineInclude;
type Row = Prisma.LineGetPayload<{ include: typeof include }>;

export const lines: ResourceDef<Row> = {
  path: 'lines',
  single: 'line',
  delegate: prisma.line,
  key: { field: 'code' },
  include,
  searchFields: ['code', 'name', 'supervisor', 'factory.name', 'currentStyle.code', 'currentStyle.product', 'currentStyle.buyer'],
  sorts: {
    code: (dir) => ({ code: dir }),
    name: (dir) => ({ name: dir }),
    factory: (dir) => ({ factory: { code: dir } }),
    style: (dir) => ({ currentStyle: { code: dir } }),
  },
  defaultSort: 'code',
  filters: { factoryId: (id) => ({ factoryId: id }) },
  schema: z.object({
    code: keyCode(20),
    name: text(60),
    factoryId: refId('Pick a factory'),
    supervisor: optText(120),
    currentStyleId: optRefId,
    isActive: active,
  }),
  lockedOnEdit: ['code'],

  validate: (d) =>
    collect({
      factoryId: missingRef(prisma.factory, d.factoryId, 'This factory no longer exists'),
      currentStyleId: missingRef(prisma.style, d.currentStyleId, 'This style no longer exists'),
    }),

  toDto: (r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    factoryId: r.factoryId,
    factory: r.factory,
    supervisor: r.supervisor,
    currentStyleId: r.currentStyleId,
    currentStyle: r.currentStyle,
    isActive: r.isActive,
    operatorCount: r._count.operators,
    updatedAt: r.updatedAt,
  }),
  describe: (r) => `line ${r.code} · ${r.name}`,
  optionLabel: (r) => `${r.code} · ${r.name}`,

  async blockers(r) {
    const n = r._count.operators;
    return n ? [`${plural(n, 'operator')} ${n === 1 ? 'is' : 'are'} assigned to it`] : [];
  },
  impact: async () => 'The line has no operators, so nothing else changes.',
};
