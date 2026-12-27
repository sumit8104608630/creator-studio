import { env } from './config/env.js';
import { checkPostgresHealth, closePool } from './db/pool.js';
import { startJobOutboxSweeper } from './jobs/jobOutboxSweeper.js';
import { startStorageCleanupWorker } from './jobs/storageCleanupWorker.js';
import { startVideoPipelineWorker } from './jobs/studioPipelineWorker.js';
import { logger } from './lib/logger.js';
import {
  checkRedisHealth,
  createRedisConnection,
  startHealthWorker,
} from './queue/worker.js';

async function bootstrap(): Promise<void> {
  const redis = createRedisConnection();
  const [postgresStatus, redisStatus] = await Promise.all([
    checkPostgresHealth(),
    checkRedisHealth(redis),
  ]);

  const healthWorker = startHealthWorker(redis);
  const videoPipelineWorker = startVideoPipelineWorker(redis);
  const cleanupHandle = startStorageCleanupWorker(redis);
  const jobSweeperHandle = startJobOutboxSweeper(redis);

  logger.info('Worker foundation started', {
    environment: env.NODE_ENV,
    renderConcurrency: env.WORKER_RENDER_CONCURRENCY,
    emailMockMode: env.EMAIL_MOCK_MODE,
    postgres: postgresStatus,
    redis: redisStatus,
  });

  const shutdown = async (signal: string) => {
    logger.info('Shutting down worker', { signal });
    jobSweeperHandle.stop();
    cleanupHandle.stopSweepTimer();
    await Promise.all([
      healthWorker.close(),
      videoPipelineWorker.close(),
      cleanupHandle.worker.close(),
    ]);
    if (redis.status !== 'wait' && redis.status !== 'end') {
      await redis.quit().catch(() => {
        redis.disconnect();
      });
    } else {
      redis.disconnect();
    }
    await closePool();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.error('Worker failed to start', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
