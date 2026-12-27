import crypto from 'node:crypto';
import type { Redis } from 'ioredis';
import { Worker } from 'bullmq';
import { SYSTEM_QUEUES, type CloudinaryResourceType } from '@creatiq/shared';
import { env } from '../config/env.js';
import { query } from '../db/pool.js';
import { logger } from '../lib/logger.js';
import { removeCleanupTarget } from '../lib/storage.js';

export interface CleanupOutboxRecord {
  id: string;
  cleanup_scope: 'account' | 'project' | 'asset';
  target_user_id: string;
  target_project_id: string | null;
  target_asset_id: string | null;
  relative_path: string;
  storage_driver?: 'local' | 'cloudinary' | null;
  cloudinary_public_id?: string | null;
  resource_type?: CloudinaryResourceType | null;
  delivery_type?: string | null;
  attempts: number;
  max_attempts: number;
}

export interface CleanupSweepOptions {
  workerId?: string;
  batchSize?: number;
  leaseSeconds?: number;
  retryDelayOverrideSec?: number;
  removeTargetFn?: (relativePath: string, record?: CleanupOutboxRecord) => Promise<void>;
}

export interface CleanupSweepResult {
  reapedFinalAttemptCount: number;
  claimedCount: number;
  completedCount: number;
  failedCount: number;
}

const DEFAULT_WORKER_ID = `worker-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;

let cachedOutboxCloudinaryCols: boolean | null = null;

async function hasOutboxCloudinaryColumns(): Promise<boolean> {
  if (cachedOutboxCloudinaryCols !== null) {
    return cachedOutboxCloudinaryCols;
  }
  const res = await query<{ cnt: string }>(
    `
    SELECT COUNT(*)::text AS cnt
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'storage_cleanup_outbox'
      AND column_name IN ('storage_driver', 'cloudinary_public_id', 'resource_type', 'delivery_type')
    `,
  );
  cachedOutboxCloudinaryCols = Number.parseInt(res.rows[0]?.cnt ?? '0', 10) === 4;
  return cachedOutboxCloudinaryCols;
}

/**
 * Transitions expired 'processing' leases that already consumed their final attempt
 * into terminal 'failed' status instead of leaving them stuck in 'processing'.
 */
export async function reapExpiredFinalAttemptLeases(): Promise<number> {
  const result = await query<{ id: string }>(
    `
    UPDATE storage_cleanup_outbox
    SET status = 'failed',
        locked_by = NULL,
        lease_expires_at = NULL,
        last_error = COALESCE(last_error, 'Worker lease expired on final attempt')
    WHERE status = 'processing'
      AND lease_expires_at < NOW()
      AND attempts >= max_attempts
    RETURNING id
    `,
  );
  return result.rowCount ?? 0;
}

/**
 * Atomically claims pending, retryable-failed, or expired-lease processing rows
 * (strictly where attempts < max_attempts) under a time-bounded worker lease.
 */
export async function claimCleanupBatch(
  workerId: string,
  batchSize: number,
  leaseSeconds: number,
): Promise<CleanupOutboxRecord[]> {
  const hasExtraCols = await hasOutboxCloudinaryColumns();
  const extraReturning = hasExtraCols
    ? ', o.storage_driver, o.cloudinary_public_id, o.resource_type, o.delivery_type'
    : '';

  const result = await query<CleanupOutboxRecord>(
    `
    WITH claimable AS (
      SELECT id
      FROM storage_cleanup_outbox
      WHERE (
        (status = 'pending' AND next_retry_at <= NOW())
        OR (status = 'failed' AND attempts < max_attempts AND next_retry_at <= NOW())
        OR (status = 'processing' AND lease_expires_at < NOW() AND attempts < max_attempts)
      )
      ORDER BY created_at ASC
      LIMIT $2
      FOR UPDATE SKIP LOCKED
    )
    UPDATE storage_cleanup_outbox o
    SET status = 'processing',
        locked_by = $1,
        lease_expires_at = NOW() + ($3::text || ' seconds')::interval,
        attempts = o.attempts + 1
    FROM claimable
    WHERE o.id = claimable.id
    RETURNING o.id, o.cleanup_scope, o.target_user_id, o.target_project_id,
              o.target_asset_id, o.relative_path, o.attempts, o.max_attempts${extraReturning}
    `,
    [workerId, batchSize, leaseSeconds],
  );
  return result.rows;
}

export async function processCleanupSweep(
  options: CleanupSweepOptions = {},
): Promise<CleanupSweepResult> {
  const workerId = options.workerId ?? DEFAULT_WORKER_ID;
  const batchSize = options.batchSize ?? 25;
  const leaseSeconds = options.leaseSeconds ?? 60;

  const reapedFinalAttemptCount = await reapExpiredFinalAttemptLeases();
  if (reapedFinalAttemptCount > 0) {
    logger.warn('Reaped expired final-attempt storage cleanup leases', {
      count: reapedFinalAttemptCount,
    });
  }

  const claimed = await claimCleanupBatch(workerId, batchSize, leaseSeconds);
  let completedCount = 0;
  let failedCount = 0;

  for (const record of claimed) {
    try {
      if (options.removeTargetFn) {
        await options.removeTargetFn(record.relative_path, record);
      } else {
        await removeCleanupTarget({
          cleanupScope: record.cleanup_scope,
          relativePath: record.relative_path,
          storageDriver: record.storage_driver ?? env.STORAGE_DRIVER,
          cloudinaryPublicId: record.cloudinary_public_id ?? null,
          resourceType: record.resource_type ?? null,
          deliveryType: record.delivery_type ?? null,
        });
      }

      await query(
        `
        UPDATE storage_cleanup_outbox
        SET status = 'completed',
            locked_by = NULL,
            lease_expires_at = NULL,
            last_error = NULL,
            completed_at = NOW()
        WHERE id = $1 AND locked_by = $2
        `,
        [record.id, workerId],
      );
      completedCount += 1;
    } catch (err) {
      failedCount += 1;
      const errorMsg = err instanceof Error ? err.message : String(err);
      const backoffSec =
        options.retryDelayOverrideSec ?? Math.min(300, Math.pow(2, record.attempts) * 5);

      await query(
        `
        UPDATE storage_cleanup_outbox
        SET status = 'failed',
            locked_by = NULL,
            lease_expires_at = NULL,
            last_error = $3,
            next_retry_at = NOW() + ($4::text || ' seconds')::interval
        WHERE id = $1 AND locked_by = $2
        `,
        [record.id, workerId, errorMsg.slice(0, 500), backoffSec],
      );

      logger.warn('Storage cleanup attempt failed', {
        outboxId: record.id,
        relativePath: record.relative_path,
        attempts: record.attempts,
        maxAttempts: record.max_attempts,
        error: errorMsg,
      });
    }
  }

  return {
    reapedFinalAttemptCount,
    claimedCount: claimed.length,
    completedCount,
    failedCount,
  };
}

export function startStorageCleanupWorker(connection: Redis): {
  worker: Worker;
  stopSweepTimer: () => void;
} {
  const worker = new Worker(
    SYSTEM_QUEUES.CLEANUP,
    async (job) => {
      logger.info('Processing storage cleanup outbox trigger', {
        jobId: job.id,
        name: job.name,
      });
      return processCleanupSweep();
    },
    {
      connection,
      prefix: env.QUEUE_PREFIX,
      concurrency: 1,
    },
  );

  worker.on('failed', (job, err) => {
    logger.error('Storage cleanup BullMQ job failed', {
      jobId: job?.id,
      error: err.message,
    });
  });

  const intervalHandle = setInterval(() => {
    void processCleanupSweep().catch((err) => {
      logger.error('Periodic storage cleanup sweep failed', {
        environment: env.NODE_ENV,
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }, 60_000);

  return {
    worker,
    stopSweepTimer: () => clearInterval(intervalHandle),
  };
}
