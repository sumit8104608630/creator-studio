import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { accountRouter } from './modules/account/account.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { jobsRouter } from './modules/jobs/jobs.routes.js';
import { mediaRouter } from './modules/media/media.routes.js';
import { dashboardRouter, projectsRouter } from './modules/projects/projects.routes.js';
import { studioRouter } from './modules/studio/studio.routes.js';
import { usageRouter } from './modules/usage/usage.routes.js';
import { healthRouter } from './routes/health.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: env.WEB_URL,
      credentials: true,
      allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use('/health', healthRouter);
  app.use('/api/v1/health', healthRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/account', accountRouter);
  app.use('/api/v1/dashboard', dashboardRouter);
  app.use('/api/v1/projects/:projectId/studio', studioRouter);
  app.use('/api/v1/projects', projectsRouter);
  app.use('/api/v1/jobs', jobsRouter);
  app.use('/api/v1/usage', usageRouter);
  app.use('/api/v1/media', mediaRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
