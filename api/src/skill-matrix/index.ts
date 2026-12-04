/**
 * Skill matrix API.
 *
 *   GET  /            matrix page   ?factoryId= &lineId= &q= &page= &pageSize=
 *   PUT  /rating      set or clear one cell, writes history
 *   GET  /history     ?operatorId=  rating changes, newest first
 *   POST /import      ?lineId= &dryRun=1 &columnMap=<json>   body: raw .xlsx
 *
 * Columns are not fixed: every active non-manual machine type and every active skill operation is a column.
 */
import express, { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../lib/errors.js';
import { requirePermission } from '../auth/permissions.js';
import { loadColumns, machineColumnWhere, operationColumnWhere } from './columns.js';
import { applyImport, planImport } from './import.js';
import { recordSkillImport } from '../imports/index.js';

export const skillMatrixRouter = Router();

const optId = z.preprocess((v) => (v === '' || v == null ? undefined : v), z.coerce.number().int().positive().optional());

const matrixQuery = z.object({
  factoryId: optId,
  lineId: optId,
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

function operatorWhere(p: z.infer<typeof matrixQuery>): Prisma.OperatorWhereInput {
  const and: Prisma.OperatorWhereInput[] = [{ deletedAt: null }];
  if (p.lineId) and.push({ lineId: p.lineId });
  else if (p.factoryId) and.push({ line: { factoryId: p.factoryId } });
  if (p.q) and.push({ OR: [{ epf: { contains: p.q } }, { name: { contains: p.q } }, { callingName: { contains: p.q } }] });
  return { AND: and };
}

/* ---------- matrix ---------- */
skillMatrixRouter.get('/', requirePermission('skill-matrix', 'view'), async (req, res) => {
  const p = matrixQuery.parse(req.query);
  const where = operatorWhere(p);

  const [columns, total, operators, machineTotals, operationTotals, gradeMix, trainees] = await Promise.all([
    loadColumns(),
    prisma.operator.count({ where }),
    prisma.operator.findMany({
      where,
      orderBy: [{ line: { code: 'asc' } }, { grade: 'asc' }, { epf: 'asc' }],
      skip: (p.page - 1) * p.pageSize,
      take: p.pageSize,
      select: {
        id: true,
        epf: true,
        name: true,
        callingName: true,
        grade: true,
        kind: true,
        isActive: true,
        line: { select: { id: true, code: true, name: true } },
        machineSkills: { where: { machineType: machineColumnWhere }, select: { machineTypeId: true, level: true } },
        operationSkills: {
          where: { skillOperation: operationColumnWhere },
          select: { skillOperationId: true, level: true, skillOperation: { select: { grade: { select: { code: true } } } } },
        },
      },
    }),
    prisma.operatorMachineSkill.groupBy({
      by: ['machineTypeId'],
      where: { operator: where, machineType: machineColumnWhere },
      _count: { _all: true },
    }),
    prisma.operatorOperationSkill.groupBy({
      by: ['skillOperationId'],
      where: { operator: where, skillOperation: operationColumnWhere },
      _count: { _all: true },
    }),
    prisma.operator.groupBy({ by: ['grade'], where, _count: { _all: true } }),
    prisma.operator.count({ where: { AND: [where, { kind: 'TRAINEE' }] } }),
  ]);

  const rows = operators.map((o) => {
    const byGrade: Record<string, number> = {};
    for (const s of o.operationSkills) {
      const g = s.skillOperation.grade.code;
      byGrade[g] = (byGrade[g] ?? 0) + 1;
    }
    return {
      id: o.id,
      epf: o.epf,
      name: o.name,
      callingName: o.callingName,
      grade: o.grade,
      kind: o.kind,
      isActive: o.isActive,
      line: o.line,
      machines: Object.fromEntries(o.machineSkills.map((s) => [s.machineTypeId, s.level])),
      operations: Object.fromEntries(o.operationSkills.map((s) => [s.skillOperationId, s.level])),
      counts: { machines: o.machineSkills.length, byGrade },
    };
  });

  res.json({
    columns,
    data: rows,
    totals: {
      machines: Object.fromEntries(machineTotals.map((t) => [t.machineTypeId, t._count._all])),
      operations: Object.fromEntries(operationTotals.map((t) => [t.skillOperationId, t._count._all])),
      gradeMix: gradeMix.map((g) => ({ grade: g.grade, count: g._count._all })).sort((a, b) => a.grade.localeCompare(b.grade)),
      trainees,
      operators: total,
    },
    meta: { page: p.page, pageSize: p.pageSize, total, pageCount: Math.max(1, Math.ceil(total / p.pageSize)) },
  });
});

/* ---------- one cell ---------- */
const ratingBody = z
  .object({
    operatorId: z.coerce.number().int().positive(),
    machineTypeId: z.coerce.number().int().positive().optional(),
    skillOperationId: z.coerce.number().int().positive().optional(),
    level: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.null()]),
  })
  .refine((b) => Boolean(b.machineTypeId) !== Boolean(b.skillOperationId), {
    message: 'Give either machineTypeId or skillOperationId',
  });

skillMatrixRouter.put('/rating', requirePermission('skill-matrix', 'edit'), async (req, res) => {
  const b = ratingBody.parse(req.body);
  const operator = await prisma.operator.findFirst({ where: { id: b.operatorId, deletedAt: null }, select: { id: true } });
  if (!operator) throw new HttpError(404, 'Operator not found. They may have been deleted.', 'NOT_FOUND');

  let previous: number | null;
  if (b.machineTypeId) {
    const column = await prisma.machineType.findFirst({ where: { id: b.machineTypeId, ...machineColumnWhere }, select: { id: true } });
    if (!column) throw new HttpError(404, 'This machine is no longer a skill-matrix column', 'NOT_FOUND');
    const key = { operatorId: b.operatorId, machineTypeId: b.machineTypeId };
    previous = (await prisma.operatorMachineSkill.findUnique({ where: { operatorId_machineTypeId: key } }))?.level ?? null;
    if (previous !== b.level) {
      await prisma.$transaction([
        b.level == null
          ? prisma.operatorMachineSkill.delete({ where: { operatorId_machineTypeId: key } })
          : prisma.operatorMachineSkill.upsert({
              where: { operatorId_machineTypeId: key },
              create: { ...key, level: b.level },
              update: { level: b.level },
            }),
        prisma.skillRatingHistory.create({ data: { ...key, oldLevel: previous, newLevel: b.level, source: 'GRID' } }),
      ]);
    }
  } else {
    const column = await prisma.skillOperation.findFirst({ where: { id: b.skillOperationId, ...operationColumnWhere }, select: { id: true } });
    if (!column) throw new HttpError(404, 'This operation is no longer a skill-matrix column', 'NOT_FOUND');
    const key = { operatorId: b.operatorId, skillOperationId: b.skillOperationId! };
    previous = (await prisma.operatorOperationSkill.findUnique({ where: { operatorId_skillOperationId: key } }))?.level ?? null;
    if (previous !== b.level) {
      await prisma.$transaction([
        b.level == null
          ? prisma.operatorOperationSkill.delete({ where: { operatorId_skillOperationId: key } })
          : prisma.operatorOperationSkill.upsert({
              where: { operatorId_skillOperationId: key },
              create: { ...key, level: b.level },
              update: { level: b.level },
            }),
        prisma.skillRatingHistory.create({ data: { ...key, oldLevel: previous, newLevel: b.level, source: 'GRID' } }),
      ]);
    }
  }
  res.json({ data: { level: b.level, previous } });
});

/* ---------- history ---------- */
skillMatrixRouter.get('/history', requirePermission('skill-matrix', 'view'), async (req, res) => {
  const { operatorId } = z.object({ operatorId: z.coerce.number().int().positive() }).parse(req.query);
  const rows = await prisma.skillRatingHistory.findMany({
    where: { operatorId },
    orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
    take: 300,
    select: {
      id: true,
      oldLevel: true,
      newLevel: true,
      source: true,
      changedAt: true,
      machineType: { select: { code: true, name: true } },
      skillOperation: { select: { name: true, grade: { select: { code: true } } } },
    },
  });
  res.json({
    data: rows.map((r) => ({
      id: r.id,
      skill: r.machineType
        ? `Machine · ${r.machineType.code}`
        : r.skillOperation
          ? `${r.skillOperation.grade.code} grade · ${r.skillOperation.name}`
          : '—',
      oldLevel: r.oldLevel,
      newLevel: r.newLevel,
      source: r.source,
      changedAt: r.changedAt,
    })),
  });
});

/* ---------- Excel import ---------- */
const importQuery = z.object({
  lineId: z.coerce.number({ invalid_type_error: 'Pick a line' }).int().positive('Pick a line'),
  dryRun: z.enum(['0', '1']).default('1'),
  fileName: z.string().trim().min(1).max(255).default('skill-matrix.xlsx'),
  columnMap: z
    .string()
    .optional()
    .transform((s, ctx) => {
      if (!s) return {};
      try {
        return z.record(z.union([z.number().int().positive(), z.literal('create'), z.literal('ignore')])).parse(JSON.parse(s));
      } catch {
        ctx.addIssue({ code: 'custom', message: 'columnMap is not valid' });
        return z.NEVER;
      }
    }),
});

skillMatrixRouter.post('/import', requirePermission('skill-matrix', 'add'), express.raw({ type: () => true, limit: '5mb' }), async (req, res) => {
  const q = importQuery.parse(req.query);
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new HttpError(400, 'Choose an .xlsx file to import', 'VALIDATION');
  const line = await prisma.line.findFirst({ where: { id: q.lineId, deletedAt: null }, select: { id: true, code: true } });
  if (!line) throw new HttpError(404, 'This line no longer exists', 'NOT_FOUND');

  const plan = await planImport(req.body, line, q.columnMap);
  if (q.dryRun === '1') return void res.json({ data: plan.preview });
  const result = await applyImport(plan, line);
  await recordSkillImport(req, req.body, q.fileName, line, q.columnMap, plan.preview.operatorCount, result);
  res.json({ data: result });
});
