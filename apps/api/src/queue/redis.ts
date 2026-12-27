import { Redis, type RedisOptions } from 'ioredis';
import { Queue } from 'bullmq';
import { SYSTEM_QUEUES, type DependencyState } from '@creatiq/shared';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

function createRedisClient(): Redis {
  const baseOptions: RedisOptions = {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    lazyConnect: true,
    connectTimeout: 5_000,
    retryStrategy: (times) => Math.min(times * 250, 2_000),
  };

  if (env.REDIS_URL) {
    return new Redis(env.REDIS_URL, baseOptions);
  }

  return new Redis({
    ...baseOptions,
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    password: env.REDIS_PASSWORD || undefined,
  });
}

export const redisConnection = createRedisClient();

redisConnection.on('error', (err) => {
  logger.warn('Redis connection error', { error: err.message });
});

export const systemHealthQueue = new Queue(SYSTEM_QUEUES.HEALTH, {
  connection: redisConnection,
  prefix: env.QUEUE_PREFIX,
});

export const storageCleanupQueue = new Queue(SYSTEM_QUEUES.CLEANUP, {
  connection: redisConnection,
  prefix: env.QUEUE_PREFIX,
});

export const videoPipelineQueue = new Queue(SYSTEM_QUEUES.VIDEO_PIPELINE, {
  connection: redisConnection,
  prefix: env.QUEUE_PREFIX,
});

export const socialRenderQueue = new Queue(SYSTEM_QUEUES.SOCIAL_RENDER, {
  connection: redisConnection,
  prefix: env.QUEUE_PREFIX,
});

export const fakeTestQueue = new Queue(SYSTEM_QUEUES.FAKE_TEST, {
  connection: redisConnection,
  prefix: env.QUEUE_PREFIX,
});

export function getQueueForJobType(
  jobType: 'video_generation' | 'social_post_generation' | 'fake_test',
): Queue {
  if (jobType === 'video_generation') return videoPipelineQueue;
  if (jobType === 'social_post_generation') return socialRenderQueue;
  return fakeTestQueue;
}

export interface StorageCleanupJobPayload {
  outboxIds: string[];
  trigger: 'account_delete' | 'project_delete' | 'asset_delete';
}

export async function enqueueCleanupJobs(
  outboxIds: string[],
  trigger: StorageCleanupJobPayload['trigger'],
): Promise<void> {
  if (outboxIds.length === 0) return;
  try {
    await storageCleanupQueue.add(
      'process-cleanup-outbox',
      { outboxIds, trigger } satisfies StorageCleanupJobPayload,
      {
        removeOnComplete: 50,
        removeOnFail: 100,
      },
    );
  } catch (err) {
    logger.warn('Failed to enqueue immediate storage cleanup notification; outbox poller will recover', {
      trigger,
      outboxCount: outboxIds.length,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function checkRedisHealth(): Promise<DependencyState> {
  try {
    const pingPromise = (async () => {
      if (redisConnection.status === 'wait') {
        await redisConnection.connect();
      }
      const pong = await redisConnection.ping();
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

/**
 * Pattern helper ensuring database state is committed before a BullMQ job is enqueued.
 * If enqueueing fails after DB commit, the provided failure callback marks the persisted job FAILED.
 */
export async function enqueueAfterDbCommit<T>(
  commitDbFn: () => Promise<T>,
  enqueueFn: (committed: T) => Promise<void>,
  onEnqueueFailure: (committed: T, error: Error) => Promise<void>,
): Promise<T> {
  const committed = await commitDbFn();
  try {
    await enqueueFn(committed);
  } catch (err) {
    const error = err instanceof Error ? err : new Error(String(err));
    await onEnqueueFailure(committed, error);
    throw error;
  }
  return committed;
}

export async function closeQueueConnections(): Promise<void> {
  await Promise.all([
    systemHealthQueue.close(),
    storageCleanupQueue.close(),
    videoPipelineQueue.close(),
    socialRenderQueue.close(),
    fakeTestQueue.close(),
  ]);
  if (redisConnection.status !== 'wait' && redisConnection.status !== 'end') {
    await redisConnection.quit().catch(() => {
      redisConnection.disconnect();
    });
  } else {
    redisConnection.disconnect();
  }
}
