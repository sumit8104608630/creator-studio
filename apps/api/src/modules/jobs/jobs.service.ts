import type {
  CreateGenerationJobResultDto,
  EnqueueStatus,
  GenerationJobDto,
  JobStageDto,
  JobStageStatus,
  JobStatus,
  JobType,
  PipelineStageCode,
} from '@creatiq/shared';
import { query, withTransaction } from '../../db/pool.js';
import { logger } from '../../lib/logger.js';
import { AppError } from '../../middleware/errorHandler.js';
import { getQueueForJobType } from '../../queue/redis.js';
import { assertAiGenerationEnabled } from '../usage/budget.service.js';

export interface GenerationJobRow {
  id: string;
  user_id: string;
  project_id: string;
  job_type: JobType;
  idempotency_key: string;
  request_payload: Record<string, unknown>;
  current_stage: PipelineStageCode;
  status: JobStatus;
  enqueue_status: EnqueueStatus;
  enqueue_attempts: number;
  enqueued_at: Date | string | null;
  bullmq_job_id: string | null;
  error_code: string | null;
  error_message: string | null;
  started_at: Date | string | null;
  completed_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface JobStageRow {
  id: string;
  job_id: string;
  user_id: string;
  stage_code: PipelineStageCode;
  attempt_number: number;
  status: JobStageStatus;
  provider: string | null;
  model: string | null;
  input_payload: Record<string, unknown>;
  output_payload: Record<string, unknown> | null;
  error_code: string | null;
  error_message: string | null;
  started_at: Date | string | null;
  completed_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toNullableIso(value: Date | string | null): string | null {
  return value ? toIso(value) : null;
}

export function mapJobRowToDto(row: GenerationJobRow): GenerationJobDto {
  return {
    id: row.id,
    userId: row.user_id,
    projectId: row.project_id,
    jobType: row.job_type,
    idempotencyKey: row.idempotency_key,
    requestPayload: row.request_payload ?? {},
    currentStage: row.current_stage,
    status: row.status,
    enqueueStatus: row.enqueue_status,
    enqueueAttempts: row.enqueue_attempts,
    enqueuedAt: toNullableIso(row.enqueued_at),
    bullmqJobId: row.bullmq_job_id,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    startedAt: toNullableIso(row.started_at),
    completedAt: toNullableIso(row.completed_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function mapStageRowToDto(row: JobStageRow): JobStageDto {
  return {
    id: row.id,
    jobId: row.job_id,
    userId: row.user_id,
    stageCode: row.stage_code,
    attemptNumber: row.attempt_number,
    status: row.status,
    provider: row.provider,
    model: row.model,
    inputPayload: row.input_payload ?? {},
    outputPayload: row.output_payload,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    startedAt: toNullableIso(row.started_at),
    completedAt: toNullableIso(row.completed_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

const JOB_SELECT_COLUMNS = `
  id, user_id, project_id, job_type, idempotency_key, request_payload,
  current_stage, status, enqueue_status, enqueue_attempts, enqueued_at,
  bullmq_job_id, error_code, error_message, started_at, completed_at,
  created_at, updated_at
`;

export interface DispatchJobOptions {
  simulatePreEnqueueCrash?: boolean;
  enqueueFn?: (job: GenerationJobDto) => Promise<string>;
}

async function defaultEnqueueJob(job: GenerationJobDto): Promise<string> {
  const queue = getQueueForJobType(job.jobType);
  const bullId = job.currentStage === 'P1' ? job.id : `${job.id}__${job.currentStage}__a1`;
  const added = await queue.add(
    job.jobType,
    {
      jobId: job.id,
      userId: job.userId,
      projectId: job.projectId,
      resumeStage: job.currentStage,
    },
    {
      jobId: bullId,
      attempts: 1, // Provider-level retries are explicitly managed; unknown timeouts never auto-retry.
      removeOnComplete: 100,
      removeOnFail: 200,
    },
  );
  return String(added.id ?? bullId);
}

/**
 * Atomically creates an idempotent generation job inside a DB transaction, commits first,
 * and dispatches to BullMQ afterwards. If enqueue fails or crashes after commit, the job
 * remains in enqueue_status='pending'|'failed' so the worker outbox sweeper recovers it.
 */
export async function createOrGetIdempotentJob(
  userId: string,
  input: {
    projectId: string;
    jobType: JobType;
    idempotencyKey: string;
    requestPayload: Record<string, unknown>;
  },
  options: DispatchJobOptions = {},
): Promise<CreateGenerationJobResultDto> {
  assertAiGenerationEnabled();

  const committed = await withTransaction(async (client) => {
    const projectRes = await client.query<{ id: string }>(
      `SELECT id FROM projects WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [input.projectId, userId],
    );
    if ((projectRes.rowCount ?? 0) === 0) {
      throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
    }

    const inserted = await client.query<GenerationJobRow>(
      `
      INSERT INTO generation_jobs (
        user_id, project_id, job_type, idempotency_key, request_payload, enqueue_status
      )
      VALUES ($1, $2, $3, $4, $5::jsonb, 'pending')
      ON CONFLICT (user_id, project_id, job_type, idempotency_key) DO NOTHING
      RETURNING ${JOB_SELECT_COLUMNS}
      `,
      [
        userId,
        input.projectId,
        input.jobType,
        input.idempotencyKey,
        JSON.stringify(input.requestPayload ?? {}),
      ],
    );

    const createdRow = inserted.rows[0];
    if (createdRow) {
      await client.query(
        `
        INSERT INTO job_stages (job_id, user_id, stage_code, attempt_number, status, input_payload)
        VALUES ($1, $2, 'P1', 1, 'pending', $3::jsonb)
        `,
        [createdRow.id, userId, JSON.stringify(input.requestPayload ?? {})],
      );
      return { row: createdRow, deduplicated: false };
    }

    const existing = await client.query<GenerationJobRow>(
      `
      SELECT ${JOB_SELECT_COLUMNS}
      FROM generation_jobs
      WHERE user_id = $1
        AND project_id = $2
        AND job_type = $3
        AND idempotency_key = $4
      LIMIT 1
      `,
      [userId, input.projectId, input.jobType, input.idempotencyKey],
    );
    const existingRow = existing.rows[0];
    if (!existingRow) {
      throw new Error('Failed to load existing idempotent job');
    }
    return { row: existingRow, deduplicated: true };
  });

  let jobDto = mapJobRowToDto(committed.row);

  if (options.simulatePreEnqueueCrash) {
    // Intentional test hook: simulates process crash immediately after DB commit before BullMQ add().
    return { job: jobDto, deduplicated: committed.deduplicated };
  }

  if (jobDto.enqueueStatus !== 'enqueued') {
    const enqueueFn = options.enqueueFn ?? defaultEnqueueJob;
    try {
      const bullmqId = await enqueueFn(jobDto);
      const updated = await query<GenerationJobRow>(
        `
        UPDATE generation_jobs
        SET enqueue_status = 'enqueued',
            enqueue_attempts = enqueue_attempts + 1,
            enqueued_at = COALESCE(enqueued_at, NOW()),
            bullmq_job_id = $2
        WHERE id = $1
        RETURNING ${JOB_SELECT_COLUMNS}
        `,
        [jobDto.id, bullmqId],
      );
      if (updated.rows[0]) {
        jobDto = mapJobRowToDto(updated.rows[0]);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn('Failed to enqueue generation job after commit; outbox sweeper will recover', {
        jobId: jobDto.id,
        error: message,
      });
      const marked = await query<GenerationJobRow>(
        `
        UPDATE generation_jobs
        SET enqueue_status = 'failed',
            enqueue_attempts = enqueue_attempts + 1,
            error_code = 'ENQUEUE_PENDING_RECOVERY',
            error_message = $2
        WHERE id = $1
        RETURNING ${JOB_SELECT_COLUMNS}
        `,
        [jobDto.id, message.slice(0, 500)],
      );
      if (marked.rows[0]) {
        jobDto = mapJobRowToDto(marked.rows[0]);
      }
    }
  }

  return {
    job: jobDto,
    deduplicated: committed.deduplicated,
  };
}

export async function getOwnedGenerationJobWithStages(
  userId: string,
  jobId: string,
): Promise<{ job: GenerationJobDto; stages: JobStageDto[] }> {
  const jobRes = await query<GenerationJobRow>(
    `
    SELECT ${JOB_SELECT_COLUMNS}
    FROM generation_jobs
    WHERE id = $1 AND user_id = $2
    LIMIT 1
    `,
    [jobId, userId],
  );
  const jobRow = jobRes.rows[0];
  if (!jobRow) {
    throw new AppError(404, 'JOB_NOT_FOUND', 'Generation job not found');
  }

  const stagesRes = await query<JobStageRow>(
    `
    SELECT id, job_id, user_id, stage_code, attempt_number, status, provider, model,
           input_payload, output_payload, error_code, error_message,
           started_at, completed_at, created_at, updated_at
    FROM job_stages
    WHERE job_id = $1 AND user_id = $2
    ORDER BY created_at ASC, attempt_number ASC
    `,
    [jobId, userId],
  );

  return {
    job: mapJobRowToDto(jobRow),
    stages: stagesRes.rows.map(mapStageRowToDto),
  };
}

export async function listOwnedProjectJobs(
  userId: string,
  projectId: string,
): Promise<GenerationJobDto[]> {
  const res = await query<GenerationJobRow>(
    `
    SELECT ${JOB_SELECT_COLUMNS}
    FROM generation_jobs
    WHERE project_id = $1 AND user_id = $2
    ORDER BY created_at DESC
    `,
    [projectId, userId],
  );
  return res.rows.map(mapJobRowToDto);
}
