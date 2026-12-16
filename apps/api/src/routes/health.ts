import { Router, type Request, type Response } from 'express';
import type { ApiResponse, HealthCheckData } from '@creatiq/shared';
import { env } from '../config/env.js';
import { checkPostgresHealth } from '../db/pool.js';
import { checkRedisHealth } from '../queue/redis.js';

export const healthRouter = Router();

async function buildHealthResponse(_req: Request, res: Response): Promise<void> {
  const [postgres, redis] = await Promise.all([
    checkPostgresHealth(),
    checkRedisHealth(),
  ]);

  const healthy = postgres === 'up' && redis === 'up';
  const data: HealthCheckData = {
    service: `${env.APP_NAME.toLowerCase()}-api`,
    status: healthy ? 'ok' : 'degraded',
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    dependencies: {
      postgres,
      redis,
    },
  };

  const payload: ApiResponse<HealthCheckData> = {
    success: healthy,
    data,
    error: healthy
      ? null
      : {
          code: 'SERVICE_DEGRADED',
          message: 'One or more backing dependencies are unavailable',
        },
  };

  res.status(healthy ? 200 : 503).json(payload);
}

healthRouter.get('/live', (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    data: { service: `${env.APP_NAME.toLowerCase()}-api`, status: 'alive' },
    error: null,
  });
});

healthRouter.get('/', buildHealthResponse);
