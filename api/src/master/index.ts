import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { createResourceRouter, type ResourceDef } from './resource.js';
import { requireMasterAccess } from '../auth/permissions.js';
import { factories } from './resources/factories.js';
import { lines } from './resources/lines.js';
import { styles } from './resources/styles.js';
import { machineTypes } from './resources/machine-types.js';
import { operations } from './resources/operations.js';
import { operators } from './resources/operators.js';
import { operationGrades } from './resources/operation-grades.js';
import { skillOperations } from './resources/skill-operations.js';

// Each definition has its own row type; the router factory only needs the shared shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const resources: ResourceDef<any>[] = [factories, lines, operators, styles, operations, machineTypes, operationGrades, skillOperations];

export const masterRouter = Router();

/** Live record count per master, for the tab badges. */
masterRouter.get('/counts', async (_req, res) => {
  const alive = { where: { deletedAt: null } };
  const [f, l, op, s, o, m, g, so] = await Promise.all([
    prisma.factory.count(alive),
    prisma.line.count(alive),
    prisma.operator.count(alive),
    prisma.style.count(alive),
    prisma.operation.count(alive),
    prisma.machineType.count(alive),
    prisma.operationGrade.count(alive),
    prisma.skillOperation.count(alive),
  ]);
  res.json({ data: { factories: f, lines: l, operators: op, styles: s, operations: o, 'machine-types': m, 'operation-grades': g, 'skill-operations': so } });
});

for (const def of resources) masterRouter.use(`/${def.path}`, requireMasterAccess(def.path), createResourceRouter(def));
