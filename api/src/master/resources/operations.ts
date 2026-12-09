import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { collect, keyCode, missingRef, optNumber, optRefId, optText, refId, text } from '../fields.js';
import type { ResourceDef } from '../resource.js';
import { unconfirmSequence } from '../../sequence/index.js';
import { figures, headcountOf, pitchTime, round } from '../../lib/obd.js';

/** Each style's pitch time (line SMV ÷ planned headcount) and the figures it comes from. */
export async function obdContext(styleIds: number[]) {
  const [styles, sums] = await Promise.all([
    prisma.style.findMany({ where: { id: { in: styleIds } }, select: { id: true, plannedOperators: true, plannedHelpers: true } }),
    prisma.operation.groupBy({ by: ['styleId'], where: { styleId: { in: styleIds }, deletedAt: null, inLineSmv: true }, _sum: { smv: true } }),
  ]);
  return new Map(
    styles.map((s) => {
      const lineSmv = round(Number(sums.find((x) => x.styleId === s.id)?._sum.smv ?? 0), 4);
      const heads = headcountOf(s.plannedOperators, s.plannedHelpers);
      return [s.id, { operators: s.plannedOperators, helpers: s.plannedHelpers, heads, lineSmv, pitch: pitchTime(lineSmv, heads) }];
    }),
  );
}

/**
 * Lines whose current style is this one, and how many of them lack a machine type the style's sewing / finishing
 * operations use (count 0 on the Machine capacity page). Manual workplaces have no limit and are not checked.
 */
async function lineShortages(styleId: number) {
  const [lines, used] = await Promise.all([
    prisma.line.findMany({
      where: { currentStyleId: styleId, deletedAt: null },
      orderBy: { code: 'asc' },
      select: { id: true, machines: { where: { count: { gt: 0 } }, select: { machineTypeId: true } } },
    }),
    prisma.operation.findMany({
      where: { styleId, deletedAt: null, category: { in: ['SEWING', 'FINISHING'] }, machineType: { isManual: false } },
      distinct: ['machineTypeId'],
      select: { machineTypeId: true },
    }),
  ]);
  const needed = used.map((u) => u.machineTypeId!).filter(Boolean);
  let shortLines = 0;
  let shortTypes = 0;
  let firstShortLineId = 0;
  for (const l of lines) {
    const has = new Set(l.machines.map((m) => m.machineTypeId));
    const missing = needed.filter((id) => !has.has(id)).length;
    if (missing) {
      shortLines++;
      shortTypes += missing;
      firstShortLineId ||= l.id;
    }
  }
  return { runningLines: lines.length, shortLines, shortTypes, firstLineId: lines[0]?.id ?? 0, firstShortLineId };
}

async function nextSeq(styleId: number) {
  const agg = await prisma.operation.aggregate({ where: { styleId, deletedAt: null }, _max: { seq: true } });
  return (agg._max.seq ?? 0) + 1;
}

export const OP_GRADES = ['A', 'B', 'C', 'D'] as const;
export const OP_CATEGORIES = ['SEWING', 'HELPER', 'QC', 'FINISHING'] as const;

const include = {
  style: { select: { code: true, product: true } },
  machineType: { select: { code: true, name: true, isManual: true } },
} satisfies Prisma.OperationInclude;
type Row = Prisma.OperationGetPayload<{ include: typeof include }>;

const smv = z.coerce
  .number({ invalid_type_error: 'Enter a number' })
  .min(0.0001, 'Must be at least 0.0001')
  .max(60, 'Must be at most 60')
  .transform((v) => Math.round(v * 10_000) / 10_000);

export const operations: ResourceDef<Row> = {
  path: 'operations',
  single: 'operation',
  delegate: prisma.operation,
  key: { field: 'opNo', scope: ['styleId'] },
  include,
  searchFields: ['opNo', 'name', 'section', 'workAid', 'machineType.code'],
  sorts: {
    seq: (dir) => ({ seq: dir }),
    opNo: (dir) => ({ opNo: dir }),
    name: (dir) => ({ name: dir }),
    section: (dir) => ({ section: dir }),
    machine: (dir) => ({ machineType: { code: dir } }),
    smv: (dir) => ({ smv: dir }),
  },
  defaultSort: 'seq',
  filters: {
    styleId: (id) => ({ styleId: id }),
    machineTypeId: (id) => ({ machineTypeId: id }),
  },
  schema: z.object({
    styleId: refId('Pick a style'),
    opNo: keyCode(20),
    name: text(160),
    section: optText(40),
    category: z.enum(OP_CATEGORIES, { message: 'Pick a category' }).default('SEWING'),
    // Helper and QC operations have no machine. Others must have one when saved from the form (see validate);
    // imported rows may still lack it until someone edits them.
    machineTypeId: optRefId,
    smv,
    requiredGrade: z
      .union([z.literal(''), z.enum(OP_GRADES, { message: 'Pick A, B, C or D' })])
      .nullish()
      .transform((v) => v || null),
    workAid: optText(120),
    // OBD: whether it counts in the line SMV / MAN LVL, and the IE's REQ EMP and REQ MC's.
    inLineSmv: z.boolean().default(false),
    reqEmployees: optNumber(0, 99, 2),
    reqMachines: optNumber(0, 99),
  }),
  lockedOnEdit: ['styleId', 'opNo'],
  inlineFields: ['requiredGrade', 'reqEmployees', 'reqMachines'],

  validate: (d) =>
    collect({
      styleId: missingRef(prisma.style, d.styleId, 'This style no longer exists'),
      machineTypeId:
        // Create and edit: sewing and finishing need a machine. A restore (deletedAt set) keeps what it had.
        !d.deletedAt && d.machineTypeId == null && d.category !== 'HELPER' && d.category !== 'QC'
          ? Promise.resolve('Pick a machine')
          : missingRef(prisma.machineType, d.machineTypeId, 'This machine type no longer exists'),
    }),

  // The sequence is arranged in the sequence editor: a new or restored operation goes to the end, waits to be
  // placed there, and the style's sequence is no longer confirmed.
  prepareCreate: async (d) => ({ seq: (await nextSeq(Number(d.styleId))), unplaced: true }),
  afterCreate: async (r) => unconfirmSequence(prisma, r.styleId),
  restore: async (r) => {
    await prisma.operation.update({ where: { id: r.id }, data: { deletedAt: null, seq: await nextSeq(r.styleId), unplaced: true } });
    await unconfirmSequence(prisma, r.styleId);
  },

  toDto: (r) => ({
    id: r.id,
    styleId: r.styleId,
    style: r.style,
    opNo: r.opNo,
    seq: r.seq,
    name: r.name,
    section: r.section,
    category: r.category,
    machineTypeId: r.machineTypeId,
    machineType: r.machineType,
    smv: Number(r.smv),
    unplaced: r.unplaced,
    requiredGrade: r.requiredGrade,
    workAid: r.workAid,
    inLineSmv: r.inLineSmv,
    reqEmployees: r.reqEmployees == null ? null : Number(r.reqEmployees),
    reqMachines: r.reqMachines,
    updatedAt: r.updatedAt,
  }),
  // 100% TGT, MAN LVL and BLS LVL, worked out from the style's line SMV and planned headcount.
  async decorate(rows) {
    const ctx = await obdContext([...new Set(rows.map((r) => r.styleId))]);
    return rows.map((r) => {
      const dto = operations.toDto(r) as { smv: number; inLineSmv: boolean; reqEmployees: number | null };
      return { ...dto, ...figures(dto, ctx.get(r.styleId)?.pitch ?? null) };
    });
  },
  describe: (r) => `op ${r.opNo} · ${r.name}`,
  optionLabel: (r) => `${r.opNo} · ${r.name}`,

  impact: async (r) => `The ${r.category === 'SEWING' ? 'balancing' : 'non-sewing'} SMV of style ${r.style.code} drops by ${Number(r.smv).toFixed(4)}.`,

  async summary(where) {
    const groups = await prisma.operation.groupBy({
      by: ['category'],
      where: where as Prisma.OperationWhereInput,
      _sum: { smv: true },
      _count: { _all: true },
    });
    const sewing = groups.find((g) => g.category === 'SEWING');
    const other = groups.filter((g) => g.category !== 'SEWING');
    const unplaced = await prisma.operation.count({ where: { AND: [where as Prisma.OperationWhereInput, { unplaced: true }] } });
    // The list is always filtered to one style: report whether its sequence is confirmed (1) or not (0).
    const first = await prisma.operation.findFirst({
      where: where as Prisma.OperationWhereInput,
      select: { styleId: true, style: { select: { sequenceConfirmedAt: true } } },
    });
    const sequenceConfirmed = first?.style.sequenceConfirmedAt ? 1 : 0;
    const noGrade = await prisma.operation.count({
      where: { AND: [where as Prisma.OperationWhereInput, { category: 'SEWING', requiredGrade: null }] },
    });
    const lines = first ? await lineShortages(first.styleId) : { runningLines: 0, shortLines: 0, shortTypes: 0, firstLineId: 0, firstShortLineId: 0 };
    // OBD totals (the sheet's TOTAL row). Missing headcount is reported as 0 operators and 0 helpers.
    const o = first ? (await obdContext([first.styleId])).get(first.styleId) : undefined;
    const req = await prisma.operation.aggregate({ where: where as Prisma.OperationWhereInput, _sum: { reqEmployees: true, reqMachines: true } });
    const obd = {
      plannedOperators: o?.operators ?? 0,
      plannedHelpers: o?.helpers ?? 0,
      hasHeadcount: o?.heads ? 1 : 0,
      lineSmv: o?.lineSmv ?? 0,
      pitch: o?.pitch ?? 0,
      reqEmployees: Number(req._sum.reqEmployees ?? 0),
      reqMachines: req._sum.reqMachines ?? 0,
    };
    const noMachine = await prisma.operation.count({
      where: { AND: [where as Prisma.OperationWhereInput, { machineTypeId: null, category: { in: ['SEWING', 'FINISHING'] } }] },
    });
    return {
      totalSmv: Number(sewing?._sum.smv ?? 0),
      count: sewing?._count._all ?? 0,
      otherSmv: other.reduce((t, g) => t + Number(g._sum.smv ?? 0), 0),
      otherCount: other.reduce((t, g) => t + g._count._all, 0),
      noMachine,
      unplaced,
      sequenceConfirmed,
      noGrade,
      ...lines,
      ...obd,
    };
  },
};
