import { Redis, type RedisOptions } from 'ioredis';
import { Worker } from 'bullmq';
import { SYSTEM_QUEUES, type DependencyState } from '@creatiq/shared';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

export function createRedisConnection(): Redis {
  const baseOptions: RedisOptions = {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    lazyConnect: true,
    connectTimeout: 5_000,
    retryStrategy: (times) => Math.min(times * 250, 2_000),
  };

  const client = env.REDIS_URL
    ? new Redis(env.REDIS_URL, baseOptions)
    : new Redis({
        ...baseOptions,
        host: env.REDIS_HOST,
        port: env.REDIS_PORT,
        password: env.REDIS_PASSWORD || undefined,
      });

  client.on('error', (err) => {
    logger.warn('Worker Redis connection error', { error: err.message });
  });

  return client;
}

export async function checkRedisHealth(client: Redis): Promise<DependencyState> {
  try {
    const pingPromise = (async () => {
      if (client.status === 'wait') {
        await client.connect();
      }
      const pong = await client.ping();
      return pong === 'PONG' ? ('up' as const) : ('down' as const);
    })();

    const timeoutPromise = new Promise<DependencyState>((resolve) => {
      setTimeout(() => resolve('down'), 4_000);
    });

    return await Promise.race([pingPromise, timeoutPromise]);
  } catch {
    return 'down';
  }
}

export function startHealthWorker(connection: Redis): Worker {
  const worker = new Worker(
    SYSTEM_QUEUES.HEALTH,
    async (job) => {
      logger.info('Processed system health ping job', {
        jobId: job.id,
        name: job.name,
      });
      return { ok: true, processedAt: new Date().toISOString() };
    },
    {
      connection,
      prefix: env.QUEUE_PREFIX,
      concurrency: env.WORKER_RENDER_CONCURRENCY,
    },
  );

  worker.on('failed', (job, err) => {
    logger.error('Worker job failed', {
      jobId: job?.id,
      error: err.message,
    });
  });

  return worker;
}
