import { createApp } from './app.js';
import { env } from './config/env.js';
import { checkPostgresHealth, closePool } from './db/pool.js';
import { logger } from './lib/logger.js';
import { checkRedisHealth, closeQueueConnections } from './queue/redis.js';

async function bootstrap(): Promise<void> {
  const app = createApp();

  const server = app.listen(env.API_PORT, () => {
    logger.info('API server started', {
      port: env.API_PORT,
      environment: env.NODE_ENV,
      emailMockMode: env.EMAIL_MOCK_MODE,
    });
    void Promise.all([checkPostgresHealth(), checkRedisHealth()]).then(
      ([postgres, redis]) => {
        logger.info('Initial dependency health check', { postgres, redis });
      },
    );
  });

  const shutdown = async (signal: string) => {
    logger.info('Shutting down API server', { signal });
    server.close(async () => {
      await Promise.allSettled([closeQueueConnections(), closePool()]);
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.error('Failed to start API server', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
