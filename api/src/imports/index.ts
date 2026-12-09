/**
 * Excel imports page.
 *
 *   POST   /?fileName=       body: raw .xlsx. Detects the kind, checks it and stores it as a batch.
 *   GET    /                 recent batches (not discarded) and how many need decisions
 *   GET    /:id              one batch: issues, notes and preview
 *   PUT    /:id              { decisions?, options? }  re-checks with the user's decisions / line / column map
 *   POST   /:id/recheck      re-checks against the current master data (e.g. after adding a machine type)
 *   POST   /:id/commit       saves it; refused while an issue has no decision or says "Fix in workbook"
 *   DELETE /:id              discards it
 *
 * Kinds: the "OB GSD" sheet (operation bulletin) and the skill-matrix sheet (reuses skill-matrix/import.ts).
 */
import express, { Router, type Request } from 'express';
import { z } from 'zod';
import type { ImportBatch, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../lib/errors.js';
import { requirePermission } from '../auth/permissions.js';
import { loadWorkbook } from '../lib/excel.js';
import { applyImport, findSkillSheet, planImport, type Resolution } from '../skill-matrix/import.js';
import { applyBulletin, findBulletinSheet, parseBulletin, planBulletin } from './bulletin.js';
import { blocked, DECISIONS, decisionsOf, undecided, type Decisions, type Issue } from './issues.js';

export const importsRouter = Router();

interface SkillOptions {
  lineId?: number | null;
  columnMap?: Record<string, Resolution>;
  /** Bulletin: planned headcount typed on the page; overrides the OB GSD "MO + HLP" cells. */
  operators?: number | null;
  helpers?: number | null;
}

const resolution = z.union([z.number().int().positive(), z.literal('create'), z.literal('ignore')]);
const optionsBody = z.object({
  lineId: z.coerce.number().int().positive().nullish(),
  columnMap: z.record(resolution).optional(),
  operators: z.number().int().min(0).max(999).nullish(),
  helpers: z.number().int().min(0).max(999).nullish(),
});
const updateBody = z.object({
  decisions: z
    .record(z.object({ decision: z.enum(DECISIONS).nullable(), value: z.string().trim().max(20).nullish() }))
    .optional(),
  options: optionsBody.optional(),
});

/* ---------- checking ---------- */

interface Checked {
  summary: Record<string, unknown>;
  issues: Issue[];
}

const typedHeadcount = (o: SkillOptions) => ({ operators: o.operators ?? null, helpers: o.helpers ?? null });

async function checkBulletin(file: Buffer, decisions: Decisions, options: SkillOptions): Promise<Checked> {
  const plan = await planBulletin(await parseBulletin(file), decisions, typedHeadcount(options));
  return { summary: plan.summary, issues: plan.issues };
}

async function skillLine(lineId: number | null | undefined) {
  if (!lineId) return null;
  return prisma.line.findFirst({ where: { id: lineId, deletedAt: null }, select: { id: true, code: true, name: true } });
}

async function checkSkill(file: Buffer, options: SkillOptions): Promise<Checked> {
  const line = await skillLine(options.lineId);
  if (!line) {
    return {
      summary: { label: 'Skill matrix', rows: 0, errors: 1, warnings: 0, notes: [], preview: null },
      issues: [
        {
          id: 'line',
          kind: 'PICK_LINE',
          severity: 'error',
          where: 'Import settings',
          text: 'Pick the line this skill matrix belongs to. New operators are added to it.',
          options: [],
          decision: null,
        },
      ],
    };
  }
  const plan = await planImport(file, line, options.columnMap ?? {});
  const p = plan.preview;
  return {
    summary: {
      label: `Line ${line.code}`,
      line,
      rows: p.operatorCount,
      errors: 0,
      warnings: p.warnings.length,
      notes: p.warnings,
      preview: p,
    },
    issues: [],
  };
}

const check = (b: { kind: ImportBatch['kind']; fileData: Uint8Array }, decisions: Decisions, options: SkillOptions) =>
  b.kind === 'OPERATION_BULLETIN' ? checkBulletin(Buffer.from(b.fileData), decisions, options) : checkSkill(Buffer.from(b.fileData), options);

const statusOf = (issues: Issue[]) => (undecided(issues) || blocked(issues) ? 'NEEDS_DECISIONS' : 'READY');

/* ---------- DTOs ---------- */

const listSelect = {
  id: true,
  kind: true,
  status: true,
  fileName: true,
  summary: true,
  createdAt: true,
  committedAt: true,
  createdBy: { select: { username: true } },
} satisfies Prisma.ImportBatchSelect;

function listDto(b: Prisma.ImportBatchGetPayload<{ select: typeof listSelect }>) {
  const s = (b.summary ?? {}) as { label?: string; rows?: number; errors?: number; warnings?: number };
  return {
    id: b.id,
    kind: b.kind,
    status: b.status,
    fileName: b.fileName,
    label: s.label ?? null,
    rows: s.rows ?? 0,
    errors: s.errors ?? 0,
    warnings: s.warnings ?? 0,
    createdAt: b.createdAt,
    committedAt: b.committedAt,
    createdBy: b.createdBy.username,
  };
}

const detailSelect = { ...listSelect, issues: true, options: true, result: true } satisfies Prisma.ImportBatchSelect;

function detailDto(b: Prisma.ImportBatchGetPayload<{ select: typeof detailSelect }>) {
  return { ...listDto(b), summary: b.summary, issues: b.issues as unknown as Issue[], options: b.options, result: b.result };
}

async function load(req: Request) {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const b = await prisma.importBatch.findUnique({ where: { id } });
  if (!b || b.status === 'DISCARDED') throw new HttpError(404, 'This import no longer exists', 'NOT_FOUND');
  return b;
}
const editable = (b: ImportBatch) => {
  if (b.status === 'COMMITTED') throw new HttpError(409, 'This import has already been saved', 'COMMITTED');
};

async function saveChecked(id: number, checked: Checked, options: SkillOptions) {
  const b = await prisma.importBatch.update({
    where: { id },
    data: {
      summary: checked.summary as Prisma.InputJsonValue,
      issues: checked.issues as unknown as Prisma.InputJsonValue,
      options: options as Prisma.InputJsonValue,
      status: statusOf(checked.issues),
    },
    select: detailSelect,
  });
  return detailDto(b);
}

/* ---------- routes ---------- */

importsRouter.get('/', requirePermission('imports', 'view'), async (_req, res) => {
  const [rows, needsDecisions] = await Promise.all([
    prisma.importBatch.findMany({ where: { status: { not: 'DISCARDED' } }, orderBy: { id: 'desc' }, take: 50, select: listSelect }),
    prisma.importBatch.count({ where: { status: 'NEEDS_DECISIONS' } }),
  ]);
  res.json({ data: rows.map(listDto), needsDecisions });
});

importsRouter.post('/', requirePermission('imports', 'add'), express.raw({ type: () => true, limit: '5mb' }), async (req, res) => {
  const { fileName } = z.object({ fileName: z.string().trim().min(1).max(255).default('workbook.xlsx') }).parse(req.query);
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new HttpError(400, 'Choose an .xlsx file to import', 'VALIDATION');
  const file = req.body;

  const wb = await loadWorkbook(file);
  const kind = findBulletinSheet(wb) ? 'OPERATION_BULLETIN' : findSkillSheet(wb) ? 'SKILL_MATRIX' : null;
  if (!kind) {
    throw new HttpError(
      400,
      'This workbook is not a format LineIQ knows. Upload an IE layout workbook with an "OB GSD" sheet, or a skill matrix with an "EMP No" column.',
      'UNKNOWN_FORMAT',
    );
  }

  const options: SkillOptions = {};
  const bytes = new Uint8Array(file);
  const checked = await check({ kind, fileData: bytes }, {}, options);
  const b = await prisma.importBatch.create({
    data: {
      kind,
      fileName,
      fileData: bytes,
      summary: checked.summary as Prisma.InputJsonValue,
      issues: checked.issues as unknown as Prisma.InputJsonValue,
      options: options as Prisma.InputJsonValue,
      status: statusOf(checked.issues),
      createdById: req.user!.id,
    },
    select: detailSelect,
  });
  res.status(201).json({ data: detailDto(b) });
});

importsRouter.get('/:id', requirePermission('imports', 'view'), async (req, res) => {
  const b = await load(req);
  const full = await prisma.importBatch.findUniqueOrThrow({ where: { id: b.id }, select: detailSelect });
  res.json({ data: detailDto(full) });
});

importsRouter.put('/:id', requirePermission('imports', 'edit'), async (req, res) => {
  const b = await load(req);
  editable(b);
  const body = updateBody.parse(req.body);

  for (const [id, d] of Object.entries(body.decisions ?? {})) {
    if (d.decision === 'value' && (!d.value || !/^[A-Za-z0-9._+-]{1,20}$/.test(d.value))) {
      throw new HttpError(400, 'Op numbers use letters, numbers and . _ + - only, up to 20 characters', 'VALIDATION', { [id]: 'Not a valid op number' });
    }
  }
  const decisions: Decisions = { ...decisionsOf(b.issues as unknown as Issue[]), ...(body.decisions ?? {}) };
  const options: SkillOptions = { ...(b.options as SkillOptions), ...(body.options ?? {}) };
  if (body.options && 'lineId' in body.options && body.options.lineId && !(await skillLine(body.options.lineId))) {
    throw new HttpError(400, 'This line no longer exists', 'VALIDATION');
  }
  res.json({ data: await saveChecked(b.id, await check(b, decisions, options), options) });
});

importsRouter.post('/:id/recheck', requirePermission('imports', 'edit'), async (req, res) => {
  const b = await load(req);
  editable(b);
  const options = b.options as SkillOptions;
  res.json({ data: await saveChecked(b.id, await check(b, decisionsOf(b.issues as unknown as Issue[]), options), options) });
});

importsRouter.post('/:id/commit', requirePermission('imports', 'add'), async (req, res) => {
  const b = await load(req);
  editable(b);
  const decisions = decisionsOf(b.issues as unknown as Issue[]);
  const options = b.options as SkillOptions;
  const file = Buffer.from(b.fileData);

  // Always re-check against the database as it is now; the stored check may be stale.
  let result: Record<string, unknown>;
  let checked: Checked;
  if (b.kind === 'OPERATION_BULLETIN') {
    const plan = await planBulletin(await parseBulletin(file), decisions, typedHeadcount(options));
    checked = { summary: plan.summary, issues: plan.issues };
    if (statusOf(plan.issues) !== 'READY') {
      await saveChecked(b.id, checked, options);
      throw new HttpError(409, blocked(plan.issues) ? 'Fix the workbook and upload it again, or change the "Fix in workbook" decisions.' : 'Some issues still need a decision.', 'NEEDS_DECISIONS');
    }
    result = await applyBulletin(plan);
  } else {
    const line = await skillLine(options.lineId);
    if (!line) throw new HttpError(409, 'Pick the line this skill matrix belongs to.', 'NEEDS_DECISIONS');
    const plan = await planImport(file, line, options.columnMap ?? {});
    checked = await checkSkill(file, options);
    result = { ...(await applyImport(plan, line)), line: line.code };
  }

  const saved = await prisma.importBatch.update({
    where: { id: b.id },
    data: {
      status: 'COMMITTED',
      committedAt: new Date(),
      summary: checked.summary as Prisma.InputJsonValue,
      issues: checked.issues as unknown as Prisma.InputJsonValue,
      result: result as Prisma.InputJsonValue,
    },
    select: detailSelect,
  });
  res.json({ data: detailDto(saved) });
});

importsRouter.delete('/:id', requirePermission('imports', 'delete'), async (req, res) => {
  const b = await load(req);
  editable(b);
  await prisma.importBatch.update({ where: { id: b.id }, data: { status: 'DISCARDED' } });
  res.status(204).end();
});

/** Records an import made elsewhere (the Skill matrix page dialog) so it shows under Recent imports. */
export async function recordSkillImport(
  req: Request,
  file: Buffer,
  fileName: string,
  line: { id: number; code: string },
  columnMap: Record<string, Resolution>,
  rows: number,
  result: Record<string, unknown>,
) {
  await prisma.importBatch.create({
    data: {
      kind: 'SKILL_MATRIX',
      status: 'COMMITTED',
      fileName,
      fileData: new Uint8Array(file),
      summary: { label: `Line ${line.code}`, line, rows, errors: 0, warnings: 0, notes: [], preview: null },
      issues: [],
      options: { lineId: line.id, columnMap } as Prisma.InputJsonValue,
      result: { ...result, line: line.code } as Prisma.InputJsonValue,
      committedAt: new Date(),
      createdById: req.user!.id,
    },
  });
}
