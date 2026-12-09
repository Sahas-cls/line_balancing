/**
 * Line balancing.
 *
 *   GET    /lines                          lines running a style, for the line picker
 *   GET    /context?lineId=                everything the balancing screens read (see context.ts) + optimiser health
 *   POST   /runs                           { lineId, targetDay, objective, basis, present[], rules } → CP-SAT → new DRAFT
 *   PUT    /plans/:id/stations             { stations } a DRAFT is changed in place; any other plan is copied to a new DRAFT
 *   POST   /plans/:id/transition           { to: SUBMITTED | APPROVED | DRAFT | ACTIVE, comment }
 *   DELETE /plans/:id                      drafts only
 *   GET    /plans/:id/export.xlsx          the IE workbook (OBD, Summary, Layout) for the plan
 *
 * Access (page "line-balancing"): view to read, add to run the optimiser, edit to change / submit / send back,
 * delete to remove drafts. Approving and activating are for administrators (IE manager) for now.
 */
import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../lib/errors.js';
import { can, requirePermission } from '../auth/permissions.js';
import { loadLine, planDto, planInclude, RULE_KEYS, type LineCtx, type Rules, type StationDto } from './context.js';
import { evaluate, availMinutes } from './evaluate.js';
import { buildProblem, callSolver, solverHealth, type SolveAnswer } from './solver.js';
import { buildWorkbook } from './export.js';

export const balancingRouter = Router();
const PAGE = 'line-balancing';

const OBJECTIVE_LABEL: Record<string, string> = {
  MAX_OUTPUT: 'Maximise output',
  MIN_MANPOWER: 'Fewest operators for target',
  MIN_MOVEMENTS: 'Fewest movements',
  BALANCE: 'Even workload',
};

const id = z.coerce.number().int().positive();

balancingRouter.get('/lines', requirePermission(PAGE, 'view'), async (_req, res) => {
  const lines = await prisma.line.findMany({
    where: { deletedAt: null, isActive: true },
    orderBy: { code: 'asc' },
    select: {
      id: true,
      code: true,
      name: true,
      factory: { select: { name: true } },
      currentStyle: { select: { id: true, code: true, product: true, deletedAt: true } },
      _count: { select: { operators: { where: { deletedAt: null, isActive: true } } } },
      balancingPlans: { where: { status: 'ACTIVE' }, select: { number: true, metrics: true } },
    },
  });
  res.json({
    data: lines.map((l) => ({
      id: l.id,
      code: l.code,
      name: l.name,
      factory: l.factory.name,
      style: l.currentStyle && !l.currentStyle.deletedAt ? { id: l.currentStyle.id, code: l.currentStyle.code, product: l.currentStyle.product } : null,
      operators: l._count.operators,
      active: l.balancingPlans[0] ?? null,
    })),
  });
});

balancingRouter.get('/context', requirePermission(PAGE, 'view'), async (req, res) => {
  const { lineId } = z.object({ lineId: id }).parse(req.query);
  const [ctx, solver] = await Promise.all([loadLine(lineId), solverHealth()]);
  res.json({ data: { ...contextDto(ctx), solver } });
});

export function contextDto(ctx: LineCtx) {
  const events = ctx.plans
    .flatMap((p) => p.events.map((e) => ({ e, p })))
    .sort((a, b) => b.e.at.getTime() - a.e.at.getTime())
    .slice(0, 30);
  return {
    line: {
      id: String(ctx.line.id),
      name: ctx.line.name,
      code: ctx.line.code,
      styleCode: ctx.style.code,
      item: ctx.style.product,
      buyer: ctx.style.buyer,
      factory: ctx.line.factory,
      factoryId: ctx.line.factoryId,
    },
    style: ctx.style,
    settingsVersion: ctx.settingsVersion,
    machines: ctx.machines,
    operations: ctx.operations.map(({ id: _id, ...o }) => o),
    offline: ctx.offline.map(({ id: _id, ...o }) => o),
    noMachine: ctx.noMachine,
    operators: ctx.operators.map(({ dbId: _dbId, ...o }) => o),
    invalid: {},
    machinesAvail: ctx.machinesAvail,
    settings: ctx.settings,
    obd: ctx.obd,
    plans: ctx.plans.map(planDto),
    activity: events.map(({ e, p }) => ({
      at: e.at.toISOString().slice(0, 16).replace('T', ' '),
      who: e.user?.username ?? '—',
      what: `${e.action.charAt(0) + e.action.slice(1).toLowerCase()}: Proposal ${p.number}${e.comment ? ` — ${e.comment}` : ''}`,
    })),
  };
}

/* ───────────── run the optimiser ───────────── */

const rulesSchema = z.object({
  minSkillLevel: z.coerce.number().int().min(1).max(4),
  maxOpsPerOperator: z.coerce.number().int().min(1).max(6),
  maxMachineTypesPerOperator: z.coerce.number().int().min(1).max(10),
  maxOperatorsPerOperation: z.coerce.number().int().min(1).max(10),
  minShareMinutes: z.coerce.number().int().min(0).max(60),
});

const runBody = z.object({
  lineId: id,
  targetDay: z.coerce.number().int().min(1, 'Enter a target').max(100_000),
  objective: z.enum(['MAX_OUTPUT', 'MIN_MANPOWER', 'MIN_MOVEMENTS', 'BALANCE']),
  basis: z.enum(['skill', 'standard']),
  search: z.enum(['quick', 'standard', 'thorough']).default('standard'),
  present: z.array(z.string().max(20)).max(500),
  rules: rulesSchema.partial().default({}),
});

balancingRouter.post('/runs', requirePermission(PAGE, 'add'), async (req, res) => {
  const body = runBody.parse(req.body);
  const ctx = await loadLine(body.lineId);
  if (!ctx.operations.length) throw new HttpError(409, `Style ${ctx.style.code} has no in-line operations. Import its OB GSD first.`, 'NOTHING_TO_BALANCE');
  if (ctx.noMachine.length)
    throw new HttpError(409, `Set a machine on op ${ctx.noMachine.join(', ')} (Operations page) before balancing.`, 'NO_MACHINE');
  const rules: Rules = { ...pickRules(ctx.settings), ...body.rules };
  const present = body.present.filter((e) => ctx.operatorIdByEpf.has(e));
  if (!present.length) throw new HttpError(400, 'Mark at least one operator present.', 'NO_OPERATORS');

  const answer = await callSolver(buildProblem(ctx, { ...body, present, rules }));
  if (answer.status === 'INFEASIBLE') {
    throw new HttpError(422, answer.note || 'No plan satisfies the rules.', 'INFEASIBLE', undefined, { ms: answer.ms });
  }
  const stations: StationDto[] = answer.stations.map((s) => ({ pos: s.pos, emp: s.operatorId, ops: s.tasks.map((t) => ({ no: t.opId, share: t.share })) }));
  const plan = await savePlan(ctx, {
    stations,
    source: 'OPTIMISER',
    objective: body.objective,
    basis: body.basis,
    targetDay: body.targetDay,
    present,
    rules,
    solve: solveInfo(answer),
    userId: req.user!.id,
    name: (n) => `Proposal ${n} · ${OBJECTIVE_LABEL[body.objective]}`,
  });
  res.status(201).json({ data: planDto(plan) });
});

const pickRules = (s: LineCtx['settings']) => Object.fromEntries(RULE_KEYS.map((k) => [k, s[k]])) as Rules;

function solveInfo(a: SolveAnswer) {
  return { status: a.status, note: a.note, ms: a.ms, binding: a.binding, atLimit: a.atLimit, output: a.P, engine: 'OR-Tools CP-SAT' };
}

interface SaveInput {
  stations: StationDto[];
  source: 'OPTIMISER' | 'MANUAL';
  objective: string | null;
  basis: string;
  targetDay: number;
  present: string[];
  rules: Rules;
  solve: Prisma.InputJsonValue | null;
  userId: number;
  parentPlanId?: number;
  name: (n: number) => string;
}

function toRows(ctx: LineCtx, stations: StationDto[]) {
  const fields: Record<string, string> = {};
  const rows = stations
    .filter((s) => s.emp || s.ops.length)
    .map((s) => {
      const operatorId = s.emp ? ctx.operatorIdByEpf.get(s.emp) : null;
      if (s.emp && operatorId == null) fields[`station${s.pos}`] = `Operator ${s.emp} is not on ${ctx.line.name}`;
      const tasks = s.ops
        .filter((o) => o.share > 0)
        .map((o) => {
          const operationId = ctx.opIdByNo.get(o.no);
          if (operationId == null) fields[`station${s.pos}`] = `Op ${o.no} is not an in-line operation of style ${ctx.style.code}`;
          return { operationId: operationId ?? 0, share: Math.min(1, Math.round(o.share * 10_000) / 10_000) };
        });
      return { pos: s.pos, operatorId: operatorId ?? null, tasks };
    });
  if (Object.keys(fields).length) throw new HttpError(400, 'The plan refers to records that are not on this line', 'VALIDATION', fields);
  return rows;
}

async function savePlan(ctx: LineCtx, input: SaveInput) {
  const rows = toRows(ctx, input.stations);
  const { metrics } = evaluate(ctx, input.stations, input.basis, input.targetDay, input.rules.minSkillLevel);
  return prisma.$transaction(async (tx) => {
    const last = await tx.balancingPlan.aggregate({ where: { lineId: ctx.line.id }, _max: { number: true } });
    const number = (last._max.number ?? 0) + 1;
    const plan = await tx.balancingPlan.create({
      data: {
        lineId: ctx.line.id,
        styleId: ctx.style.id,
        settingsId: ctx.settingsId,
        parentPlanId: input.parentPlanId ?? null,
        number,
        name: input.name(number).slice(0, 120),
        source: input.source,
        objective: input.objective,
        basis: input.basis,
        targetDay: input.targetDay,
        present: input.present,
        rules: input.rules as unknown as Prisma.InputJsonValue,
        solve: input.solve ?? undefined,
        metrics,
        createdById: input.userId,
        events: { create: { action: 'CREATED', userId: input.userId } },
      },
    });
    await writeStations(tx, plan.id, rows);
    return tx.balancingPlan.findUniqueOrThrow({ where: { id: plan.id }, include: planInclude });
  });
}

async function writeStations(tx: Prisma.TransactionClient, planId: number, rows: ReturnType<typeof toRows>) {
  await tx.balancingStation.deleteMany({ where: { planId } });
  for (const r of rows) {
    await tx.balancingStation.create({
      data: { planId, pos: r.pos, operatorId: r.operatorId, tasks: { create: r.tasks } },
    });
  }
}

/* ───────────── edit, approve, delete ───────────── */

async function planOr404(planId: number) {
  const p = await prisma.balancingPlan.findUnique({ where: { id: planId }, include: planInclude });
  if (!p) throw new HttpError(404, 'This plan no longer exists', 'NOT_FOUND');
  return p;
}

const stationsBody = z.object({
  stations: z
    .array(
      z.object({
        pos: z.number().int().min(1).max(500),
        emp: z.string().max(20).nullable(),
        ops: z.array(z.object({ no: z.string().max(20), share: z.number().min(0).max(1) })).max(20),
      }),
    )
    .max(500)
    .refine((s) => new Set(s.map((x) => x.pos)).size === s.length, 'Station numbers must be unique'),
});

balancingRouter.put('/plans/:id/stations', requirePermission(PAGE, 'edit'), async (req, res) => {
  const plan = await planOr404(id.parse(req.params.id));
  const { stations } = stationsBody.parse(req.body);
  const ctx = await loadLine(plan.lineId);
  if (plan.styleId !== ctx.style.id) throw new HttpError(409, `${ctx.line.name} now runs another style: this plan can no longer be edited.`, 'STYLE_CHANGED');
  const rules = plan.rules as unknown as Rules;

  if (plan.status === 'DRAFT') {
    const rows = toRows(ctx, stations);
    const { metrics } = evaluate(ctx, stations, plan.basis, plan.targetDay, rules.minSkillLevel);
    const saved = await prisma.$transaction(async (tx) => {
      await writeStations(tx, plan.id, rows);
      await tx.balancingPlan.update({ where: { id: plan.id }, data: { metrics, source: plan.source === 'OPTIMISER' ? 'OPTIMISER' : 'MANUAL' } });
      await tx.planEvent.create({ data: { planId: plan.id, action: 'EDITED', userId: req.user!.id } });
      return tx.balancingPlan.findUniqueOrThrow({ where: { id: plan.id }, include: planInclude });
    });
    return void res.json({ data: planDto(saved), forked: false });
  }
  // The floor and the approval trail stay as they were: the change goes to a new draft.
  const copy = await savePlan(ctx, {
    stations,
    source: 'MANUAL',
    objective: plan.objective,
    basis: plan.basis,
    targetDay: plan.targetDay,
    present: plan.present as string[],
    rules,
    solve: null,
    userId: req.user!.id,
    parentPlanId: plan.id,
    name: (n) => `Proposal ${n} · edited from Proposal ${plan.number}`,
  });
  res.status(201).json({ data: planDto(copy), forked: true });
});

const transitionBody = z.object({
  to: z.enum(['SUBMITTED', 'APPROVED', 'DRAFT', 'ACTIVE', 'ARCHIVED']),
  comment: z.string().trim().max(500).default(''),
});

const ALLOWED: Record<string, string[]> = {
  SUBMITTED: ['DRAFT'],
  DRAFT: ['SUBMITTED', 'APPROVED'],
  APPROVED: ['SUBMITTED'],
  ACTIVE: ['APPROVED'],
  // Discarding a proposal that was already submitted or approved keeps it for the record. Drafts are deleted instead.
  ARCHIVED: ['SUBMITTED', 'APPROVED'],
};

balancingRouter.post('/plans/:id/transition', async (req, res) => {
  const plan = await planOr404(id.parse(req.params.id));
  const { to, comment } = transitionBody.parse(req.body);
  const user = req.user!;
  if (to === 'APPROVED' || to === 'ACTIVE') {
    if (user.role !== 'ADMIN') throw new HttpError(403, 'Only an administrator (IE manager) can approve or activate a plan.', 'FORBIDDEN');
  } else if (!can(user, PAGE, 'edit')) throw new HttpError(403, 'You do not have access to change Line balancing. Ask an administrator.', 'FORBIDDEN');
  if (!ALLOWED[to]!.includes(plan.status)) throw new HttpError(409, `A ${plan.status.toLowerCase()} plan cannot be moved to ${to.toLowerCase()}.`, 'BAD_TRANSITION');

  if (to === 'APPROVED') {
    const m = plan.metrics as { errors?: number } | null;
    if (m?.errors) throw new HttpError(409, 'Fix the errors on this plan before approving it.', 'PLAN_HAS_ERRORS');
    if (plan.basis === 'skill' && !plan.settings.effConfirmedAt)
      throw new HttpError(409, 'This plan is an estimate: skill efficiencies were not confirmed when it was made. Confirm them in Factory settings and run again.', 'ESTIMATE');
  }
  if (to === 'ACTIVE') {
    const line = await prisma.line.findUnique({ where: { id: plan.lineId }, select: { currentStyleId: true } });
    if (line?.currentStyleId !== plan.styleId) throw new HttpError(409, 'The line now runs another style: this plan can no longer be activated.', 'STYLE_CHANGED');
  }

  const saved = await prisma.$transaction(async (tx) => {
    if (to === 'ACTIVE') {
      const running = await tx.balancingPlan.findMany({ where: { lineId: plan.lineId, status: 'ACTIVE' }, select: { id: true } });
      for (const r of running) {
        await tx.balancingPlan.update({ where: { id: r.id }, data: { status: 'ARCHIVED' } });
        await tx.planEvent.create({ data: { planId: r.id, action: 'ARCHIVED', userId: user.id, comment: `Replaced by Proposal ${plan.number}` } });
      }
    }
    await tx.balancingPlan.update({ where: { id: plan.id }, data: { status: to, comment } });
    await tx.planEvent.create({ data: { planId: plan.id, action: to, userId: user.id, comment } });
    return tx.balancingPlan.findUniqueOrThrow({ where: { id: plan.id }, include: planInclude });
  });
  res.json({ data: planDto(saved) });
});

balancingRouter.delete('/plans/:id', requirePermission(PAGE, 'delete'), async (req, res) => {
  const plan = await planOr404(id.parse(req.params.id));
  if (plan.status !== 'DRAFT') throw new HttpError(409, 'Only drafts can be deleted. Archived and active plans stay for the record.', 'NOT_DRAFT');
  await prisma.$transaction([
    prisma.balancingPlan.updateMany({ where: { parentPlanId: plan.id }, data: { parentPlanId: null } }),
    prisma.balancingPlan.delete({ where: { id: plan.id } }),
  ]);
  res.json({ data: { deleted: plan.id } });
});

/* ───────────── IE workbook ───────────── */

balancingRouter.get('/plans/:id/export.xlsx', requirePermission(PAGE, 'view'), async (req, res) => {
  const plan = await planOr404(id.parse(req.params.id));
  const ctx = await loadLine(plan.lineId);
  if (plan.styleId !== ctx.style.id) throw new HttpError(409, 'The line now runs another style: export this plan from its style.', 'STYLE_CHANGED');
  const dto = planDto(plan);
  const ev = evaluate(ctx, dto.stations, plan.basis, plan.targetDay, (plan.rules as unknown as Rules).minSkillLevel);
  const wb = await buildWorkbook(ctx, dto, ev, { availMinutes: availMinutes(ctx.settings), preparedBy: req.user!.username });
  const file = `${ctx.style.code}_${ctx.line.code}_Proposal${plan.number}.xlsx`.replace(/[^\w.-]+/g, '_');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${file}"`);
  await wb.xlsx.write(res);
  res.end();
});
