import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { prisma } from './lib/prisma.js';
import { errorHandler, notFoundHandler } from './lib/errors.js';
import { masterRouter } from './master/index.js';
import { skillMatrixRouter } from './skill-matrix/index.js';
import { authRouter, requireAdmin, requireAuth } from './auth/index.js';
import { requirePageAccess } from './auth/permissions.js';
import { usersRouter } from './users/index.js';
import { importsRouter } from './imports/index.js';
import { sequenceRouter } from './sequence/index.js';
import { machineCapacityRouter } from './machine-capacity/index.js';
import { settingsRouter } from './settings/index.js';
import { balancingRouter } from './balancing/index.js';
import { skillAssessmentRouter } from './skill-assessment/index.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // nginx (Docker) sits in front of the API: trust its X-Forwarded-Proto so Secure cookies work behind HTTPS.
  app.set('trust proxy', 'loopback, uniquelocal');
  app.use(helmet());
  app.use(cors({ credentials: true, origin: (process.env.CORS_ORIGIN ?? 'http://localhost:5173').split(',').map((s) => s.trim()) }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true });
  });
  app.use('/api/auth', authRouter);
  app.use('/api/master', requireAuth, masterRouter);
  app.use('/api/skill-matrix', requireAuth, skillMatrixRouter);
  app.use('/api/imports', requireAuth, importsRouter);
  app.use('/api/sequence', requireAuth, requirePageAccess('sequence'), sequenceRouter);
  app.use('/api/machine-capacity', requireAuth, requirePageAccess('machine-capacity'), machineCapacityRouter);
  app.use('/api/settings', requireAuth, settingsRouter);
  app.use('/api/balancing', requireAuth, balancingRouter);
  app.use('/api/skill-assessment', requireAuth, skillAssessmentRouter);
  app.use('/api/users', requireAuth, requireAdmin, usersRouter);

  app.use('/api', notFoundHandler);
  app.use(errorHandler);
  return app;
}
