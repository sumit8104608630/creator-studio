import type { Redis } from 'ioredis';
import { Queue } from 'bullmq';
import { SYSTEM_QUEUES, type JobStatus, type JobType, type PipelineStageCode } from '@creatiq/shared';
import { env } from '../config/env.js';
import { query, pool } from '../db/pool.js';
import { logger } from '../lib/logger.js';

interface UnenqueuedJobRow {
  id: string;
  user_id: string;
  project_id: string;
  job_type: JobType;
  current_stage: PipelineStageCode;
  status: JobStatus;
  max_stage_attempt: number;
}

export interface JobOutboxSweepOptions {
  batchSize?: number;
  enqueueFn?: (job: UnenqueuedJobRow) => Promise<string>;
}

export interface JobOutboxSweepResult {
  recoveredCount: number;
  failedCount: number;
}

/**
 * Sweeps generation_jobs rows committed with enqueue_status IN ('pending', 'failed')
 * across all recoverable active states (including post-approval transitions such as
 * STORYBOARDING and future P5+ states) so a crash between DB commit / approval and
 * BullMQ enqueue cannot lose a job.
 */
export async function sweepPendingJobOutbox(
  redisConnection: Redis | null,
  options: JobOutboxSweepOptions = {},
): Promise<JobOutboxSweepResult> {
  const batchSize = options.batchSize ?? 25;
  const client = await pool.connect();
  const onClientError = (err: Error) => {
    logger.warn('Job outbox sweeper client error', { error: err.message });
  };
  client.on('error', onClientError);

  let claimed: UnenqueuedJobRow[] = [];
  try {
    await client.query('BEGIN');
    const selectRes = await client.query<UnenqueuedJobRow>(
      `
      SELECT
        j.id,
        j.user_id,
        j.project_id,
        j.job_type,
        j.current_stage,
        j.status,
        COALESCE(
          (
            SELECT MAX(s.attempt_number)
            FROM job_stages s
            WHERE s.job_id = j.id AND s.stage_code = j.current_stage
          ),
          1
        )::int AS max_stage_attempt
      FROM generation_jobs j
      WHERE j.enqueue_status IN ('pending', 'failed')
        AND j.status IN (
          'PENDING',
          'VALIDATING',
          'PROMPTING',
          'STORYBOARDING',
          'GENERATING_VISUALS',
          'GENERATING_AUDIO',
          'RENDERING',
          'QUALITY_CHECK'
        )
      ORDER BY j.created_at ASC
      LIMIT $1
      FOR UPDATE OF j SKIP LOCKED
      `,
      [batchSize],
    );
    claimed = selectRes.rows;
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.removeListener('error', onClientError);
    client.release();
  }

  if (claimed.length === 0) {
    return { recoveredCount: 0, failedCount: 0 };
  }

  const queues = new Map<JobType, Queue>();
  const getQueue = (jobType: JobType): Queue => {
    const existing = queues.get(jobType);
    if (existing) return existing;
    if (!redisConnection) {
      throw new Error('Redis connection required to enqueue recovered job');
    }
    const queueName =
      jobType === 'video_generation'
        ? SYSTEM_QUEUES.VIDEO_PIPELINE
        : jobType === 'social_post_generation'
          ? SYSTEM_QUEUES.SOCIAL_RENDER
          : SYSTEM_QUEUES.FAKE_TEST;
    const queue = new Queue(queueName, {
      connection: redisConnection,
      prefix: env.QUEUE_PREFIX,
    });
    queues.set(jobType, queue);
    return queue;
  };

  let recoveredCount = 0;
  let failedCount = 0;

  try {
    for (const job of claimed) {
      try {
        const defaultBullId =
          job.current_stage === 'P1' && job.max_stage_attempt <= 1
            ? job.id
            : `${job.id}__${job.current_stage}__a${job.max_stage_attempt}`;

        const bullmqJobId = options.enqueueFn
          ? await options.enqueueFn(job)
          : String(
              (
                await getQueue(job.job_type).add(
                  job.job_type,
                  {
                    jobId: job.id,
                    userId: job.user_id,
                    projectId: job.project_id,
                    resumeStage: job.current_stage,
                  },
                  {
                    jobId: defaultBullId,
                    attempts: 1,
                    removeOnComplete: 100,
                    removeOnFail: 200,
                  },
                )
              ).id ?? defaultBullId,
            );

        await query(
          `
          UPDATE generation_jobs
          SET enqueue_status = 'enqueued',
              enqueue_attempts = enqueue_attempts + 1,
              enqueued_at = COALESCE(enqueued_at, NOW()),
              bullmq_job_id = $2,
              error_code = NULL,
              error_message = NULL
          WHERE id = $1
          `,
          [job.id, bullmqJobId],
        );
        recoveredCount += 1;
      } catch (err) {
        failedCount += 1;
        const msg = err instanceof Error ? err.message : String(err);
        await query(
          `
          UPDATE generation_jobs
          SET enqueue_status = 'failed',
              enqueue_attempts = enqueue_attempts + 1,
              error_code = 'ENQUEUE_RECOVERY_FAILED',
              error_message = $2
          WHERE id = $1
          `,
          [job.id, msg.slice(0, 500)],
        );
        logger.warn('Failed to sweep pending generation job enqueue', {
          jobId: job.id,
          error: msg,
        });
      }
    }
  } finally {
    await Promise.all([...queues.values()].map((q) => q.close().catch(() => undefined)));
  }

  return { recoveredCount, failedCount };
}

export function startJobOutboxSweeper(connection: Redis): { stop: () => void } {
  const intervalHandle = setInterval(() => {
    void sweepPendingJobOutbox(connection).catch((err) => {
      logger.error('Periodic job outbox sweep failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }, 15_000);

  return {
    stop: () => clearInterval(intervalHandle),
  };
}
