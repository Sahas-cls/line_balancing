import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { listNames, plural } from '../../lib/text.js';
import { active, keyCode, optText, text } from '../fields.js';
import type { ResourceDef } from '../resource.js';

const include = {
  _count: { select: { lines: { where: { deletedAt: null } } } },
} satisfies Prisma.FactoryInclude;
type Row = Prisma.FactoryGetPayload<{ include: typeof include }>;

export const factories: ResourceDef<Row> = {
  path: 'factories',
  single: 'factory',
  delegate: prisma.factory,
  key: { field: 'code' },
  include,
  searchFields: ['code', 'name', 'location'],
  sorts: {
    code: (dir) => ({ code: dir }),
    name: (dir) => ({ name: dir }),
    location: (dir) => ({ location: dir }),
  },
  defaultSort: 'code',
  schema: z.object({
    code: keyCode(20),
    name: text(120),
    location: optText(120),
    isActive: active,
  }),
  lockedOnEdit: ['code'],

  toDto: (r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    location: r.location,
    isActive: r.isActive,
    lineCount: r._count.lines,
    updatedAt: r.updatedAt,
  }),
  describe: (r) => `factory ${r.code} · ${r.name}`,
  optionLabel: (r) => `${r.code} · ${r.name}`,

  async blockers(r) {
    const n = r._count.lines;
    if (!n) return [];
    const lines = await prisma.line.findMany({
      where: { factoryId: r.id, deletedAt: null },
      select: { name: true },
      orderBy: { code: 'asc' },
      take: 8,
    });
    return [`${plural(n, 'line')} ${n === 1 ? 'belongs' : 'belong'} to it: ${listNames(lines.map((l) => l.name), n)}`];
  },
  impact: async () => 'The factory has no lines, so nothing else changes.',
};
