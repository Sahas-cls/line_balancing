/**
 * Operator skill assessment: time studies recorded by IE officers (mobile app), approved from the mobile app or the web.
 *
 *   GET  /meta                         level cut-offs (factory settings L1–L4 efficiency) and assessment types
 *   GET  /summary                      dashboard counts and recent activity
 *   GET  /lines                        lines the user can pick operators from
 *   GET  /operators                    ?q= &lineId= &page= &pageSize=
 *   GET  /operators/:id                profile and approved levels per style operation
 *   GET  /operators/:id/operations     sewing operations of the line's current style (?styleId= to override)
 *   GET  /assessments                  ?status= &q= &operationId= &operatorId= &from= &to= &mine=1 &page= &pageSize=
 *   GET  /assessments/:id              full report: readings, comments, figures
 *   POST /assessments                  save a study as a draft, or submit it ({ submit: true }); same clientId = same study
 *   POST /assessments/:id/submit       draft → pending approval
 *   POST /assessments/:id/comments     { text }
 *   POST /assessments/:id/approve      pending → approved; writes the operator's level on the operation
 *   POST /assessments/:id/reject       { reason }  pending → rejected
 *   DELETE /assessments/:id            the officer's own draft
 *
 * Permission page `skill-assessment`: view = read, add = record and submit studies, edit = approve or reject.
 * Nobody reviews a study they recorded themselves, except ADMIN users.
 * Figures are always worked out here from the readings; numbers sent by the phone are never trusted.
 */
import { randomBytes } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../lib/errors.js';
import { can, requirePermission } from '../auth/permissions.js';
import { currentSettings } from '../settings/index.js';
import { cutoffsOf, studyFigures } from './calc.js';

export const skillAssessmentRouter = Router();

const PAGE = 'skill-assessment';

/** Officers may not review their own studies; admins may. */
const mayReviewOwn = (req: Request) => req.user?.role === 'ADMIN';
/** Fewest included cycles a study needs before it can be submitted. */
export const MIN_READINGS_TO_SUBMIT = 3;
const TYPES = ['INITIAL', 'REASSESSMENT', 'TRAINEE'] as const;
const STATUSES = ['DRAFT', 'PENDING', 'APPROVED', 'REJECTED'] as const;

const optId = z.preprocess((v) => (v === '' || v == null ? undefined : v), z.coerce.number().int().positive().optional());
const idParam = z.object({ id: z.coerce.number().int().positive() });
const num = (d: Prisma.Decimal | null | undefined) => (d == null ? null : Number(d));

/* ---------------- scope: a user tied to a factory only sees that factory ---------------- */

const factoryOf = (req: Request) => req.user!.factory?.id ?? null;

function operatorScope(req: Request): Prisma.OperatorWhereInput {
  const f = factoryOf(req);
  return f ? { deletedAt: null, line: { factoryId: f } } : { deletedAt: null };
}

async function findOperator(req: Request, id: number) {
  const op = await prisma.operator.findFirst({
    where: { id, ...operatorScope(req) },
    select: {
      id: true,
      epf: true,
      name: true,
      callingName: true,
      grade: true,
      kind: true,
      isActive: true,
      line: { select: { id: true, code: true, name: true, factoryId: true, currentStyle: { select: { id: true, code: true, product: true, buyer: true } } } },
    },
  });
  if (!op) throw new HttpError(404, 'Operator not found. They may have been deleted.', 'NOT_FOUND');
  return op;
}

/** Default factory for /meta: the user's own, else the first active one. */
async function defaultFactoryId(req: Request) {
  const own = factoryOf(req);
  if (own) return own;
  const first = await prisma.factory.findFirst({ where: { deletedAt: null, isActive: true }, orderBy: { code: 'asc' }, select: { id: true } });
  if (!first) throw new HttpError(409, 'No factory is set up yet', 'NO_FACTORY');
  return first.id;
}

/* ---------------- shapes ---------------- */

const listSelect = {
  id: true,
  code: true,
  status: true,
  type: true,
  smv: true,
  readingCount: true,
  avgSeconds: true,
  performance: true,
  previousLevel: true,
  proposedLevel: true,
  assessedAt: true,
  submittedAt: true,
  reviewedAt: true,
  operator: { select: { id: true, epf: true, name: true, callingName: true } },
  operation: { select: { id: true, opNo: true, name: true } },
  style: { select: { id: true, code: true } },
  line: { select: { id: true, code: true, name: true } },
  assessedBy: { select: { id: true, username: true } },
  reviewedBy: { select: { id: true, username: true } },
} satisfies Prisma.SkillAssessmentSelect;
type ListRow = Prisma.SkillAssessmentGetPayload<{ select: typeof listSelect }>;

const listDto = (r: ListRow) => ({
  ...r,
  smv: num(r.smv),
  avgSeconds: num(r.avgSeconds),
  performance: num(r.performance),
});

const detailSelect = {
  ...listSelect,
  clientId: true,
  remarks: true,
  rejectReason: true,
  minSeconds: true,
  maxSeconds: true,
  operation: { select: { id: true, opNo: true, name: true, section: true, machineType: { select: { code: true, name: true } } } },
  settings: { select: { id: true, version: true, effLevel1: true, effLevel2: true, effLevel3: true, effLevel4: true } },
  readings: { select: { seq: true, seconds: true, excluded: true }, orderBy: { seq: 'asc' } },
  comments: { select: { id: true, text: true, createdAt: true, user: { select: { id: true, username: true } } }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.SkillAssessmentSelect;
type DetailRow = Prisma.SkillAssessmentGetPayload<{ select: typeof detailSelect }>;

function detailDto(r: DetailRow, req: Request) {
  const { settings, ...rest } = r;
  const mine = r.assessedBy.id === req.user!.id;
  return {
    ...listDto(r as unknown as ListRow),
    clientId: r.clientId,
    remarks: r.remarks,
    rejectReason: r.rejectReason,
    operation: rest.operation,
    minSeconds: num(r.minSeconds),
    maxSeconds: num(r.maxSeconds),
    standardSeconds: Math.round(Number(r.smv) * 60 * 100) / 100,
    settings: { id: settings.id, version: settings.version, cutoffs: cutoffsOf(settings) },
    readings: r.readings.map((x) => ({ seq: x.seq, seconds: Number(x.seconds), excluded: x.excluded })),
    comments: r.comments,
    /** What the signed-in user may do with it now. */
    actions: {
      approve: r.status === 'PENDING' && (!mine || mayReviewOwn(req)) && can(req.user, PAGE, 'edit'),
      edit: r.status === 'DRAFT' && mine && can(req.user, PAGE, 'add'),
      comment: can(req.user, PAGE, 'add') || can(req.user, PAGE, 'edit'),
    },
  };
}

async function loadDetail(req: Request, id: number) {
  const f = factoryOf(req);
  const row = await prisma.skillAssessment.findFirst({
    where: { id, ...(f ? { operator: { line: { factoryId: f } } } : {}) },
    select: detailSelect,
  });
  if (!row) throw new HttpError(404, 'Assessment not found', 'NOT_FOUND');
  return row;
}

/* ---------------- meta, summary ---------------- */

skillAssessmentRouter.get('/meta', requirePermission(PAGE, 'view'), async (req, res) => {
  const { factoryId } = z.object({ factoryId: optId }).parse(req.query);
  const fid = factoryOf(req) ?? factoryId ?? (await defaultFactoryId(req));
  const s = await currentSettings(prisma, fid);
  const v = s.values as unknown as { effLevel1: number; effLevel2: number; effLevel3: number; effLevel4: number };
  res.json({
    data: {
      factoryId: fid,
      settings: { id: s.id, version: s.version },
      cutoffs: cutoffsOf(v),
      minReadingsToSubmit: MIN_READINGS_TO_SUBMIT,
      types: TYPES,
      permissions: { record: can(req.user, PAGE, 'add'), approve: can(req.user, PAGE, 'edit') },
    },
  });
});

skillAssessmentRouter.get('/summary', requirePermission(PAGE, 'view'), async (req, res) => {
  const f = factoryOf(req);
  const scope: Prisma.SkillAssessmentWhereInput = f ? { operator: { line: { factoryId: f } } } : {};
  const mine: Prisma.SkillAssessmentWhereInput = { ...scope, assessedById: req.user!.id };
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const [byStatus, myByStatus, today, recent, awaitingMe] = await Promise.all([
    prisma.skillAssessment.groupBy({ by: ['status'], where: scope, _count: true }),
    prisma.skillAssessment.groupBy({ by: ['status'], where: mine, _count: true }),
    prisma.skillAssessment.count({ where: { ...mine, assessedAt: { gte: startOfDay } } }),
    prisma.skillAssessment.findMany({ where: mine, select: listSelect, orderBy: { updatedAt: 'desc' }, take: 6 }),
    can(req.user, PAGE, 'edit')
      ? prisma.skillAssessment.count({ where: { ...scope, status: 'PENDING', ...(mayReviewOwn(req) ? {} : { assessedById: { not: req.user!.id } }) } })
      : Promise.resolve(0),
  ]);
  const counts = (rows: { status: string; _count: number }[]) =>
    Object.fromEntries(STATUSES.map((s) => [s.toLowerCase(), rows.find((r) => r.status === s)?._count ?? 0]));
  res.json({ data: { all: counts(byStatus), mine: counts(myByStatus), myToday: today, awaitingMyReview: awaitingMe, recent: recent.map(listDto) } });
});

/* ---------------- operators and operations ---------------- */

skillAssessmentRouter.get('/lines', requirePermission(PAGE, 'view'), async (req, res) => {
  const f = factoryOf(req);
  const lines = await prisma.line.findMany({
    where: { deletedAt: null, isActive: true, ...(f ? { factoryId: f } : {}) },
    select: { id: true, code: true, name: true, currentStyle: { select: { id: true, code: true, product: true } } },
    orderBy: { code: 'asc' },
  });
  res.json({ data: lines });
});

const operatorsQuery = z.object({
  q: z.string().trim().max(100).optional(),
  lineId: optId,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
});

skillAssessmentRouter.get('/operators', requirePermission(PAGE, 'view'), async (req, res) => {
  const p = operatorsQuery.parse(req.query);
  const and: Prisma.OperatorWhereInput[] = [operatorScope(req), { isActive: true }];
  if (p.lineId) and.push({ lineId: p.lineId });
  if (p.q) and.push({ OR: [{ epf: { contains: p.q } }, { name: { contains: p.q } }, { callingName: { contains: p.q } }] });
  const where = { AND: and };
  const [total, rows] = await Promise.all([
    prisma.operator.count({ where }),
    prisma.operator.findMany({
      where,
      orderBy: [{ line: { code: 'asc' } }, { name: 'asc' }],
      skip: (p.page - 1) * p.pageSize,
      take: p.pageSize,
      select: {
        id: true,
        epf: true,
        name: true,
        callingName: true,
        grade: true,
        kind: true,
        line: { select: { id: true, code: true, name: true } },
        _count: { select: { styleOperationSkills: true } },
      },
    }),
  ]);
  res.json({
    data: rows.map(({ _count, ...o }) => ({ ...o, ratedOperations: _count.styleOperationSkills })),
    meta: { page: p.page, pageSize: p.pageSize, total, pageCount: Math.max(1, Math.ceil(total / p.pageSize)) },
  });
});

skillAssessmentRouter.get('/operators/:id', requirePermission(PAGE, 'view'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const op = await findOperator(req, id);
  const [skills, pending] = await Promise.all([
    prisma.operatorStyleOperationSkill.findMany({
      where: { operatorId: id, operation: { deletedAt: null } },
      select: {
        level: true,
        performance: true,
        assessedAt: true,
        assessment: { select: { id: true, code: true } },
        operation: {
          select: { id: true, opNo: true, name: true, smv: true, style: { select: { id: true, code: true } }, machineType: { select: { code: true, name: true } } },
        },
      },
      orderBy: [{ operation: { style: { code: 'asc' } } }, { operation: { seq: 'asc' } }],
    }),
    prisma.skillAssessment.findMany({
      where: { operatorId: id, status: 'PENDING' },
      select: { id: true, code: true, proposedLevel: true, operation: { select: { id: true, opNo: true, name: true, style: { select: { code: true } } } } },
    }),
  ]);
  const pendingByOp = new Map(pending.map((p) => [p.operation.id, p]));
  res.json({
    data: {
      operator: { ...op, line: { id: op.line.id, code: op.line.code, name: op.line.name }, currentStyle: op.line.currentStyle },
      skills: skills.map((s) => ({
        operation: { ...s.operation, smv: Number(s.operation.smv) },
        level: s.level,
        performance: Number(s.performance),
        assessedAt: s.assessedAt,
        assessment: s.assessment,
        pending: pendingByOp.get(s.operation.id) ?? null,
      })),
      // Pending studies on operations the operator has no approved level for yet.
      pendingUnrated: pending.filter((p) => !skills.some((s) => s.operation.id === p.operation.id)),
    },
  });
});

skillAssessmentRouter.get('/operators/:id/operations', requirePermission(PAGE, 'view'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { styleId } = z.object({ styleId: optId }).parse(req.query);
  const op = await findOperator(req, id);
  const sid = styleId ?? op.line.currentStyle?.id ?? null;
  if (!sid) {
    res.json({ data: { line: { id: op.line.id, code: op.line.code, name: op.line.name }, style: null, operations: [] } });
    return;
  }
  const style = await prisma.style.findFirst({ where: { id: sid, deletedAt: null }, select: { id: true, code: true, product: true, buyer: true } });
  if (!style) throw new HttpError(404, 'Style not found', 'NOT_FOUND');

  const [operations, skills, pending, lastStudies] = await Promise.all([
    prisma.operation.findMany({
      where: { styleId: sid, deletedAt: null, category: 'SEWING' },
      select: { id: true, opNo: true, name: true, section: true, smv: true, requiredGrade: true, machineType: { select: { code: true, name: true } } },
      orderBy: { seq: 'asc' },
    }),
    prisma.operatorStyleOperationSkill.findMany({
      where: { operatorId: id, operation: { styleId: sid } },
      select: { operationId: true, level: true, performance: true, assessedAt: true },
    }),
    prisma.skillAssessment.findMany({ where: { operatorId: id, status: 'PENDING', operation: { styleId: sid } }, select: { id: true, code: true, operationId: true } }),
    prisma.skillAssessment.findMany({
      where: { operatorId: id, status: { in: ['APPROVED', 'REJECTED', 'PENDING'] }, operation: { styleId: sid } },
      select: { operationId: true, code: true, status: true, performance: true, avgSeconds: true, assessedAt: true },
      orderBy: { assessedAt: 'desc' },
    }),
  ]);
  const skillOf = new Map(skills.map((s) => [s.operationId, s]));
  const pendingOf = new Map(pending.map((p) => [p.operationId, p]));
  const lastOf = new Map<number, (typeof lastStudies)[number]>();
  for (const s of lastStudies) if (!lastOf.has(s.operationId)) lastOf.set(s.operationId, s);

  res.json({
    data: {
      line: { id: op.line.id, code: op.line.code, name: op.line.name },
      style,
      operations: operations.map((o) => {
        const s = skillOf.get(o.id);
        const last = lastOf.get(o.id);
        return {
          ...o,
          smv: Number(o.smv),
          currentLevel: s?.level ?? null,
          currentPerformance: num(s?.performance),
          lastAssessedAt: s?.assessedAt ?? null,
          lastStudy: last ? { code: last.code, status: last.status, performance: num(last.performance), avgSeconds: num(last.avgSeconds), at: last.assessedAt } : null,
          pending: pendingOf.get(o.id) ?? null,
        };
      }),
    },
  });
});

/* ---------------- assessments: read ---------------- */

const listQuery = z.object({
  status: z.enum(STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
  operatorId: optId,
  operationId: optId,
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  mine: z.enum(['0', '1']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
});

skillAssessmentRouter.get('/assessments', requirePermission(PAGE, 'view'), async (req, res) => {
  const p = listQuery.parse(req.query);
  const f = factoryOf(req);
  const and: Prisma.SkillAssessmentWhereInput[] = [];
  if (f) and.push({ operator: { line: { factoryId: f } } });
  if (p.operatorId) and.push({ operatorId: p.operatorId });
  if (p.operationId) and.push({ operationId: p.operationId });
  if (p.from) and.push({ assessedAt: { gte: p.from } });
  if (p.to) and.push({ assessedAt: { lte: p.to } });
  if (p.mine === '1') and.push({ assessedById: req.user!.id });
  // Drafts are private to the officer who made them.
  and.push({ OR: [{ status: { not: 'DRAFT' } }, { assessedById: req.user!.id }] });
  if (p.q) {
    and.push({
      OR: [
        { code: { contains: p.q } },
        { operator: { epf: { contains: p.q } } },
        { operator: { name: { contains: p.q } } },
        { operation: { name: { contains: p.q } } },
        { operation: { opNo: { contains: p.q } } },
      ],
    });
  }
  const where = { AND: p.status ? [...and, { status: p.status }] : and };
  const [total, rows, byStatus] = await Promise.all([
    prisma.skillAssessment.count({ where }),
    prisma.skillAssessment.findMany({
      where,
      select: listSelect,
      orderBy: [{ assessedAt: 'desc' }, { id: 'desc' }],
      skip: (p.page - 1) * p.pageSize,
      take: p.pageSize,
    }),
    // Counts per status for the filter chips, ignoring the status filter itself.
    prisma.skillAssessment.groupBy({ by: ['status'], where: { AND: and }, _count: true }),
  ]);
  res.json({
    data: rows.map(listDto),
    meta: {
      page: p.page,
      pageSize: p.pageSize,
      total,
      pageCount: Math.max(1, Math.ceil(total / p.pageSize)),
      counts: Object.fromEntries(STATUSES.map((s) => [s.toLowerCase(), byStatus.find((r) => r.status === s)?._count ?? 0])),
    },
  });
});

skillAssessmentRouter.get('/assessments/:id', requirePermission(PAGE, 'view'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const row = await loadDetail(req, id);
  if (row.status === 'DRAFT' && row.assessedBy.id !== req.user!.id) throw new HttpError(404, 'Assessment not found', 'NOT_FOUND');
  res.json({ data: detailDto(row, req) });
});

/* ---------------- assessments: record ---------------- */

const saveBody = z.object({
  clientId: z.string().trim().min(8).max(40),
  operatorId: z.number().int().positive(),
  operationId: z.number().int().positive(),
  type: z.enum(TYPES).default('REASSESSMENT'),
  readings: z
    .array(z.object({ seconds: z.number().positive('A cycle must be longer than 0 s').max(3600, 'A cycle cannot be longer than an hour'), excluded: z.boolean().default(false) }))
    .min(1, 'Record at least one cycle')
    .max(200, 'At most 200 cycles'),
  remarks: z.string().trim().max(500).optional().nullable(),
  submit: z.boolean().default(false),
});

function assertEnoughReadings(readingCount: number) {
  if (readingCount < MIN_READINGS_TO_SUBMIT) {
    throw new HttpError(400, `Record at least ${MIN_READINGS_TO_SUBMIT} cycles that are not excluded before submitting`, 'TOO_FEW_READINGS');
  }
}

async function assertNoOtherPending(tx: Prisma.TransactionClient, operatorId: number, operationId: number, exceptId?: number) {
  const other = await tx.skillAssessment.findFirst({
    where: { operatorId, operationId, status: 'PENDING', ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { code: true },
  });
  if (other) throw new HttpError(409, `${other.code} for this operator and operation is already waiting for approval`, 'PENDING_EXISTS');
}

const monthCode = (d: Date) => `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}`;

skillAssessmentRouter.post('/assessments', requirePermission(PAGE, 'add'), async (req, res) => {
  const b = saveBody.parse(req.body);
  const operator = await findOperator(req, b.operatorId);
  const operation = await prisma.operation.findFirst({
    where: { id: b.operationId, deletedAt: null },
    select: { id: true, styleId: true, smv: true, category: true },
  });
  if (!operation) throw new HttpError(404, 'Operation not found. It may have been removed from the bulletin.', 'NOT_FOUND');
  if (Number(operation.smv) <= 0) throw new HttpError(400, 'This operation has no SMV, so it cannot be assessed', 'NO_SMV');

  const existing = await prisma.skillAssessment.findUnique({ where: { clientId: b.clientId }, select: { id: true, status: true, assessedById: true } });
  if (existing) {
    if (existing.assessedById !== req.user!.id) throw new HttpError(409, 'This study belongs to another officer', 'CONFLICT');
    // Sent again after it was submitted (retry after a lost response): return it unchanged.
    if (existing.status !== 'DRAFT') {
      res.json({ data: detailDto(await loadDetail(req, existing.id), req) });
      return;
    }
  }

  const id = await prisma.$transaction(async (tx) => {
    const settings = await currentSettings(tx, operator.line.factoryId);
    const cutoffs = cutoffsOf(settings.values as unknown as { effLevel1: number; effLevel2: number; effLevel3: number; effLevel4: number });
    const fig = studyFigures(b.readings, Number(operation.smv), cutoffs);
    if (b.submit) {
      assertEnoughReadings(fig.readingCount);
      await assertNoOtherPending(tx, b.operatorId, b.operationId, existing?.id);
    }
    const previous = await tx.operatorStyleOperationSkill.findUnique({
      where: { operatorId_operationId: { operatorId: b.operatorId, operationId: b.operationId } },
      select: { level: true },
    });
    const now = new Date();
    const data = {
      operatorId: b.operatorId,
      operationId: b.operationId,
      styleId: operation.styleId,
      lineId: operator.line.id,
      type: b.type,
      status: b.submit ? ('PENDING' as const) : ('DRAFT' as const),
      smv: operation.smv,
      readingCount: fig.readingCount,
      avgSeconds: fig.avgSeconds,
      minSeconds: fig.minSeconds,
      maxSeconds: fig.maxSeconds,
      performance: fig.performance,
      proposedLevel: fig.level,
      previousLevel: previous?.level ?? null,
      settingsId: settings.id,
      remarks: b.remarks || null,
      submittedAt: b.submit ? now : null,
    };
    const readings = b.readings.map((r, i) => ({ seq: i + 1, seconds: r.seconds, excluded: r.excluded }));

    if (existing) {
      await tx.skillAssessmentReading.deleteMany({ where: { assessmentId: existing.id } });
      await tx.skillAssessment.update({ where: { id: existing.id }, data: { ...data, assessedAt: now, readings: { create: readings } } });
      return existing.id;
    }
    const created = await tx.skillAssessment.create({
      data: { ...data, code: `TMP-${randomBytes(6).toString('hex')}`, clientId: b.clientId, assessedById: req.user!.id, assessedAt: now, readings: { create: readings } },
      select: { id: true },
    });
    await tx.skillAssessment.update({ where: { id: created.id }, data: { code: `ASM-${monthCode(now)}-${String(created.id).padStart(4, '0')}` } });
    return created.id;
  });

  res.status(existing ? 200 : 201).json({ data: detailDto(await loadDetail(req, id), req) });
});

skillAssessmentRouter.post('/assessments/:id/submit', requirePermission(PAGE, 'add'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const row = await loadDetail(req, id);
  if (row.assessedBy.id !== req.user!.id) throw new HttpError(403, 'Only the officer who recorded this study can submit it', 'FORBIDDEN');
  if (row.status !== 'DRAFT') throw new HttpError(409, 'Only a draft can be submitted', 'WRONG_STATUS');
  assertEnoughReadings(row.readingCount);
  await prisma.$transaction(async (tx) => {
    await assertNoOtherPending(tx, row.operator.id, row.operation.id, id);
    await tx.skillAssessment.update({ where: { id }, data: { status: 'PENDING', submittedAt: new Date() } });
  });
  res.json({ data: detailDto(await loadDetail(req, id), req) });
});

skillAssessmentRouter.delete('/assessments/:id', requirePermission(PAGE, 'add'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const row = await loadDetail(req, id);
  if (row.assessedBy.id !== req.user!.id || row.status !== 'DRAFT') throw new HttpError(409, 'Only your own draft can be deleted', 'WRONG_STATUS');
  await prisma.skillAssessment.delete({ where: { id } });
  res.status(204).end();
});

skillAssessmentRouter.post('/assessments/:id/comments', requirePermission(PAGE, 'view'), async (req, res) => {
  if (!can(req.user, PAGE, 'add') && !can(req.user, PAGE, 'edit')) throw new HttpError(403, 'You do not have access to comment on assessments', 'FORBIDDEN');
  const { id } = idParam.parse(req.params);
  const { text } = z.object({ text: z.string().trim().min(1, 'Write a comment').max(1000) }).parse(req.body);
  const row = await loadDetail(req, id);
  if (row.status === 'DRAFT' && row.assessedBy.id !== req.user!.id) throw new HttpError(404, 'Assessment not found', 'NOT_FOUND');
  await prisma.skillAssessmentComment.create({ data: { assessmentId: id, userId: req.user!.id, text } });
  res.status(201).json({ data: detailDto(await loadDetail(req, id), req) });
});

/* ---------------- assessments: review ---------------- */

async function loadForReview(req: Request, id: number) {
  const row = await loadDetail(req, id);
  if (row.status !== 'PENDING') throw new HttpError(409, `${row.code} is not waiting for approval`, 'WRONG_STATUS');
  if (row.assessedBy.id === req.user!.id && !mayReviewOwn(req)) throw new HttpError(403, 'You cannot review a study you recorded yourself', 'OWN_ASSESSMENT');
  return row;
}

skillAssessmentRouter.post('/assessments/:id/approve', requirePermission(PAGE, 'edit'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { comment } = z.object({ comment: z.string().trim().max(1000).optional() }).parse(req.body ?? {});
  const row = await loadForReview(req, id);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    // Status check inside the transaction too: two reviewers approving at once must not both apply it.
    const claimed = await tx.skillAssessment.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'APPROVED', reviewedById: req.user!.id, reviewedAt: now } });
    if (!claimed.count) throw new HttpError(409, `${row.code} was reviewed by someone else just now`, 'WRONG_STATUS');
    const key = { operatorId: row.operator.id, operationId: row.operation.id };
    if (row.proposedLevel > 0) {
      const values = { level: row.proposedLevel, performance: row.performance ?? 0, assessedAt: row.assessedAt, assessmentId: id };
      await tx.operatorStyleOperationSkill.upsert({ where: { operatorId_operationId: key }, create: { ...key, ...values }, update: values });
    } else {
      // Below the L1 cut-off: the operator has no approved level on this operation.
      await tx.operatorStyleOperationSkill.deleteMany({ where: key });
    }
    if (comment) await tx.skillAssessmentComment.create({ data: { assessmentId: id, userId: req.user!.id, text: comment } });
  });
  res.json({ data: detailDto(await loadDetail(req, id), req) });
});

skillAssessmentRouter.post('/assessments/:id/reject', requirePermission(PAGE, 'edit'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { reason } = z.object({ reason: z.string({ required_error: 'Give a reason' }).trim().min(3, 'Give a reason').max(500) }).parse(req.body ?? {});
  const row = await loadForReview(req, id);
  await prisma.$transaction(async (tx) => {
    const claimed = await tx.skillAssessment.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: 'REJECTED', reviewedById: req.user!.id, reviewedAt: new Date(), rejectReason: reason },
    });
    if (!claimed.count) throw new HttpError(409, `${row.code} was reviewed by someone else just now`, 'WRONG_STATUS');
    await tx.skillAssessmentComment.create({ data: { assessmentId: id, userId: req.user!.id, text: reason } });
  });
  res.json({ data: detailDto(await loadDetail(req, id), req) });
});
