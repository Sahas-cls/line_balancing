/**
 * Manual operation sequence of a style (the OB GSD does not hold the real sewing order).
 *
 *   GET /:styleId    the style, its operations in sequence order, and a version for conflict checks
 *   PUT /:styleId    { ids, version, confirm }  ids = every live operation, in the new order
 *
 * Every operation (sewing, helper, QC) is in one sequence. Saving renumbers 1..n and clears "unplaced".
 * confirm: true marks the sequence confirmed; saving a changed order without it clears the confirmation.
 */
import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../lib/errors.js';

export const sequenceRouter = Router();

const styleIdParam = z.object({ styleId: z.coerce.number().int().positive() });

async function loadStyle(styleId: number) {
  const style = await prisma.style.findFirst({
    where: { id: styleId, deletedAt: null },
    select: {
      id: true,
      code: true,
      product: true,
      buyer: true,
      sequenceConfirmedAt: true,
      sequenceConfirmedBy: { select: { username: true } },
    },
  });
  if (!style) throw new HttpError(404, 'This style no longer exists', 'NOT_FOUND');
  return style;
}

async function liveOperations(styleId: number) {
  return prisma.operation.findMany({
    where: { styleId, deletedAt: null },
    orderBy: [{ seq: 'asc' }, { opNo: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      seq: true,
      opNo: true,
      name: true,
      section: true,
      category: true,
      smv: true,
      unplaced: true,
      updatedAt: true,
      machineType: { select: { code: true } },
    },
  });
}

/** Changes whenever an operation is added, removed or edited. */
const versionOf = (ops: { id: number; updatedAt: Date }[]) =>
  `${ops.length}:${Math.max(0, ...ops.map((o) => o.updatedAt.getTime()))}:${ops.reduce((t, o) => t + o.id, 0)}`;

sequenceRouter.get('/:styleId', async (req, res) => {
  const { styleId } = styleIdParam.parse(req.params);
  const [style, ops] = await Promise.all([loadStyle(styleId), liveOperations(styleId)]);
  res.json({
    data: {
      style: {
        id: style.id,
        code: style.code,
        product: style.product,
        buyer: style.buyer,
        confirmedAt: style.sequenceConfirmedAt,
        confirmedBy: style.sequenceConfirmedBy?.username ?? null,
      },
      version: versionOf(ops),
      operations: ops.map((o) => ({
        id: o.id,
        seq: o.seq,
        opNo: o.opNo,
        name: o.name,
        section: o.section,
        category: o.category,
        machine: o.machineType?.code ?? null,
        smv: Number(o.smv),
        unplaced: o.unplaced,
      })),
    },
  });
});

const saveBody = z.object({
  ids: z.array(z.number().int().positive()).max(5000),
  version: z.string(),
  confirm: z.boolean().default(false),
});

sequenceRouter.put('/:styleId', async (req, res) => {
  const { styleId } = styleIdParam.parse(req.params);
  const body = saveBody.parse(req.body);
  await loadStyle(styleId);

  const result = await prisma.$transaction(
    async (tx) => {
      // Lock the style's operations so two people saving at once cannot interleave.
      await tx.$queryRaw`SELECT id FROM operations WHERE style_id = ${styleId} FOR UPDATE`;
      const ops = await tx.operation.findMany({
        where: { styleId, deletedAt: null },
        orderBy: [{ seq: 'asc' }, { opNo: 'asc' }, { id: 'asc' }],
        select: { id: true, seq: true, unplaced: true, updatedAt: true },
      });
      if (versionOf(ops) !== body.version) {
        throw new HttpError(409, 'The operations of this style changed since you opened the sequence. Reload to see the latest.', 'STALE');
      }
      const live = new Set(ops.map((o) => o.id));
      if (body.ids.length !== live.size || new Set(body.ids).size !== body.ids.length || body.ids.some((id) => !live.has(id))) {
        throw new HttpError(409, 'The list must contain every operation of the style exactly once. Reload and try again.', 'STALE');
      }

      const before = new Map(ops.map((o) => [o.id, o]));
      const changed = body.ids.filter((id, i) => before.get(id)!.seq !== i + 1 || before.get(id)!.unplaced);
      if (changed.length) {
        // One statement for the whole list: UPDATE … SET seq = CASE id WHEN … END WHERE id IN (…)
        const cases = Prisma.join(
          body.ids.map((id, i) => Prisma.sql`WHEN ${id} THEN ${i + 1}`),
          ' ',
        );
        await tx.$executeRaw`
          UPDATE operations
          SET seq = CASE id ${cases} END, unplaced = false, updated_at = NOW(3)
          WHERE style_id = ${styleId} AND id IN (${Prisma.join(body.ids)})`;
      }

      const orderChanged = body.ids.some((id, i) => before.get(id)!.seq !== i + 1);
      const style = await tx.style.update({
        where: { id: styleId },
        data: body.confirm
          ? { sequenceConfirmedAt: new Date(), sequenceConfirmedById: req.user!.id }
          : orderChanged
            ? { sequenceConfirmedAt: null, sequenceConfirmedById: null }
            : {},
        select: { sequenceConfirmedAt: true, sequenceConfirmedBy: { select: { username: true } } },
      });
      return { moved: changed.length, confirmedAt: style.sequenceConfirmedAt, confirmedBy: style.sequenceConfirmedBy?.username ?? null };
    },
    { timeout: 30_000 },
  );

  const ops = await liveOperations(styleId);
  res.json({ data: { ...result, version: versionOf(ops) } });
});

/** Called when operations are added or restored outside the editor: the sequence is no longer confirmed. */
export async function unconfirmSequence(tx: Prisma.TransactionClient | typeof prisma, styleId: number) {
  await tx.style.update({ where: { id: styleId }, data: { sequenceConfirmedAt: null, sequenceConfirmedById: null } });
}
