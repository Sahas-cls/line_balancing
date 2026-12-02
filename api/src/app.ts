import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { prisma } from './lib/prisma.js';
import { errorHandler, notFoundHandler } from './lib/errors.js';
import { masterRouter } from './master/index.js';
import { skillMatrixRouter } from './skill-matrix/index.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: (process.env.CORS_ORIGIN ?? 'http://localhost:5173').split(',').map((s) => s.trim()) }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true });
  });
  app.use('/api/master', masterRouter);
  app.use('/api/skill-matrix', skillMatrixRouter);

  app.use('/api', notFoundHandler);
  app.use(errorHandler);
  return app;
}
