/**
 * Machine capacity page.
 *
 *   GET /?lineId=        machine types with the line's count and what the line's current style needs
 *   PUT /:lineId         { counts: { [machineTypeId]: number } }  0 removes the row
 *   GET /spellings       machine spellings found in bulletin imports and the type each one matches
 *
 * Until balancing plans exist, "needs" is the current style's sewing / finishing operations per machine type.
 */
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../lib/errors.js';
import { codeKey } from '../imports/bulletin.js';

export const machineCapacityRouter = Router();

type Status = 'MANUAL' | 'SHORT' | 'IN_USE' | 'SPARE' | 'NONE';

machineCapacityRouter.get('/', async (req, res) => {
  const { lineId } = z.object({ lineId: z.coerce.number().int().positive() }).parse(req.query);
  const line = await prisma.line.findFirst({
    where: { id: lineId, deletedAt: null },
    select: {
      id: true,
      code: true,
      name: true,
      factory: { select: { code: true, name: true } },
      currentStyle: { select: { id: true, code: true, product: true, deletedAt: true } },
    },
  });
  if (!line) throw new HttpError(404, 'This line no longer exists', 'NOT_FOUND');
  const style = line.currentStyle && !line.currentStyle.deletedAt ? line.currentStyle : null;

  const [types, counts, usage, noMachine] = await Promise.all([
    prisma.machineType.findMany({
      where: { deletedAt: null, isActive: true },
      orderBy: [{ isManual: 'asc' }, { code: 'asc' }],
      select: { id: true, code: true, name: true, stitchClass: true, isManual: true },
    }),
    prisma.lineMachine.findMany({ where: { lineId }, select: { machineTypeId: true, count: true } }),
    style
      ? prisma.operation.groupBy({
          by: ['machineTypeId'],
          where: { styleId: style.id, deletedAt: null, category: { in: ['SEWING', 'FINISHING'] }, machineTypeId: { not: null } },
          _count: { _all: true },
          _sum: { smv: true },
        })
      : [],
    style ? prisma.operation.count({ where: { styleId: style.id, deletedAt: null, category: { in: ['SEWING', 'FINISHING'] }, machineTypeId: null } }) : 0,
  ]);
  const countOf = new Map(counts.map((c) => [c.machineTypeId, c.count]));
  const useOf = new Map(usage.map((u) => [u.machineTypeId!, { ops: u._count._all, smv: Number(u._sum.smv ?? 0) }]));

  const machines = types.map((t) => {
    const available = t.isManual ? null : (countOf.get(t.id) ?? 0);
    const use = useOf.get(t.id) ?? { ops: 0, smv: 0 };
    const status: Status = t.isManual ? 'MANUAL' : use.ops && !available ? 'SHORT' : use.ops ? 'IN_USE' : available ? 'SPARE' : 'NONE';
    return { ...t, available, styleOps: use.ops, styleSmv: Math.round(use.smv * 10_000) / 10_000, status };
  });

  res.json({
    data: {
      line: { id: line.id, code: line.code, name: line.name, factory: line.factory },
      style: style ? { id: style.id, code: style.code, product: style.product } : null,
      machines,
      styleOpsWithoutMachine: noMachine,
      totalMachines: machines.reduce((t, m) => t + (m.available ?? 0), 0),
    },
  });
});

const countsBody = z.object({
  counts: z.record(z.coerce.number({ invalid_type_error: 'Enter a number' }).int('Whole numbers only').min(0, 'Cannot be negative').max(999, 'At most 999')),
});

machineCapacityRouter.put('/:lineId', async (req, res) => {
  const lineId = z.coerce.number().int().positive().parse(req.params.lineId);
  const { counts } = countsBody.parse(req.body);
  if (!(await prisma.line.findFirst({ where: { id: lineId, deletedAt: null }, select: { id: true } }))) {
    throw new HttpError(404, 'This line no longer exists', 'NOT_FOUND');
  }
  const ids = Object.keys(counts).map(Number);
  const types = await prisma.machineType.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, code: true, isManual: true } });
  const known = new Map(types.map((t) => [t.id, t]));
  const fields: Record<string, string> = {};
  for (const id of ids) {
    const t = known.get(id);
    if (!t) fields[id] = 'This machine type no longer exists';
    else if (t.isManual && counts[id]) fields[id] = `${t.code} is a manual workplace: it has no count`;
  }
  if (Object.keys(fields).length) throw new HttpError(400, 'Please fix the highlighted counts', 'VALIDATION', fields);

  await prisma.$transaction(
    ids.map((machineTypeId) =>
      counts[machineTypeId]
        ? prisma.lineMachine.upsert({
            where: { lineId_machineTypeId: { lineId, machineTypeId } },
            create: { lineId, machineTypeId, count: counts[machineTypeId]! },
            update: { count: counts[machineTypeId]! },
          })
        : prisma.lineMachine.deleteMany({ where: { lineId, machineTypeId } }),
    ),
  );
  res.json({ data: { saved: ids.length } });
});

/* ---------- workbook spellings ---------- */

interface PreviewRow {
  machineText?: string;
  machineCode?: string | null;
  category?: string;
}

/** Unmatched machine spellings first, then matched, then helper / QC table spellings. */
const rank = (s: { machine: unknown; onlyTables: boolean }) => (s.machine ? 1 : s.onlyTables ? 2 : 0);

machineCapacityRouter.get('/spellings', async (_req, res) => {
  const [batches, types] = await Promise.all([
    prisma.importBatch.findMany({
      where: { kind: 'OPERATION_BULLETIN', status: { not: 'DISCARDED' } },
      orderBy: { id: 'desc' },
      take: 200,
      select: { fileName: true, createdAt: true, summary: true },
    }),
    prisma.machineType.findMany({ where: { deletedAt: null }, select: { id: true, code: true, name: true, isActive: true } }),
  ]);
  const byKey = new Map(types.map((t) => [codeKey(t.code), t]));

  const seen = new Map<string, { spelling: string; code: string | null; rows: number; lastSeen: Date; fileName: string; onlyTables: boolean }>();
  for (const b of batches) {
    const preview = ((b.summary as { preview?: PreviewRow[] } | null)?.preview ?? []) as PreviewRow[];
    for (const r of preview) {
      const spelling = r.machineText?.trim();
      if (!spelling) continue;
      // Helper and QC work needs no machine: a spelling only they use is not a problem when it matches nothing.
      const table = r.category === 'HELPER' || r.category === 'QC';
      const s = seen.get(spelling);
      if (s) {
        s.rows++;
        s.onlyTables &&= table;
      } else seen.set(spelling, { spelling, code: r.machineCode ?? null, rows: 1, lastSeen: b.createdAt, fileName: b.fileName, onlyTables: table });
    }
  }

  const data = [...seen.values()]
    .map((s) => {
      const t = s.code ? byKey.get(s.code) : undefined;
      return { ...s, machine: t ? { id: t.id, code: t.code, name: t.name, isActive: t.isActive } : null };
    })
    .sort((a, b) => rank(a) - rank(b) || a.spelling.localeCompare(b.spelling));
  res.json({ data });
});
