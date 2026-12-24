import { z } from 'zod';
import {
  JOB_TYPES,
  type JobStatus,
  type JobType,
  type PipelineStageCode,
} from '../constants/presets.js';

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, 'Idempotency key must be at least 8 characters')
  .max(128, 'Idempotency key cannot exceed 128 characters');

export const createGenerationJobSchema = z.object({
  projectId: z.string().uuid('Valid projectId UUID is required'),
  jobType: z.enum(JOB_TYPES),
  idempotencyKey: idempotencyKeySchema.optional(),
  requestPayload: z.record(z.unknown()).default({}),
});

export type EnqueueStatus = 'pending' | 'enqueued' | 'failed';
export type JobStageStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'unknown'
  | 'skipped';

export interface GenerationJobDto {
  id: string;
  userId: string;
  projectId: string;
  jobType: JobType;
  idempotencyKey: string;
  requestPayload: Record<string, unknown>;
  currentStage: PipelineStageCode;
  status: JobStatus;
  enqueueStatus: EnqueueStatus;
  enqueueAttempts: number;
  enqueuedAt: string | null;
  bullmqJobId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface JobStageDto {
  id: string;
  jobId: string;
  userId: string;
  stageCode: PipelineStageCode;
  attemptNumber: number;
  status: JobStageStatus;
  provider: string | null;
  model: string | null;
  inputPayload: Record<string, unknown>;
  outputPayload: Record<string, unknown> | null;
  errorCode: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateGenerationJobResultDto {
  job: GenerationJobDto;
  deduplicated: boolean;
}
