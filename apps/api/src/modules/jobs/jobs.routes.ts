import { Router } from 'express';
import {
  createGenerationJobSchema,
  idempotencyKeySchema,
  retryUnknownJobSchema,
  uuidParamSchema,
  type ApiResponse,
  type CreateGenerationJobResultDto,
  type GenerationJobDto,
  type JobStageDto,
  type JobType,
} from '@creatiq/shared';
import { retryUnknownGenerationJob } from '../studio/studio.service.js';
import { requireAuth } from '../../middleware/auth.js';
import { requireCsrf, requireOrigin } from '../../middleware/csrf.js';
import { AppError } from '../../middleware/errorHandler.js';
import { validateBody } from '../../middleware/validate.js';
import {
  createOrGetIdempotentJob,
  getOwnedGenerationJobWithStages,
  listOwnedProjectJobs,
} from './jobs.service.js';

export const jobsRouter = Router();

jobsRouter.use(requireAuth);

jobsRouter.post(
  '/',
  requireOrigin({ requireHeader: true }),
  requireCsrf,
  validateBody(createGenerationJobSchema),
  async (req, res, next) => {
    try {
      const body = req.body as {
        projectId: string;
        jobType: JobType;
        idempotencyKey?: string;
        requestPayload: Record<string, unknown>;
      };

      const rawHeaderKey = req.get('idempotency-key');
      const rawKey = rawHeaderKey ?? body.idempotencyKey;
      const parsedKey = idempotencyKeySchema.safeParse(rawKey);
      if (!parsedKey.success) {
        throw new AppError(
          400,
          'IDEMPOTENCY_KEY_REQUIRED',
          'Idempotency-Key header (8-128 chars) is required',
        );
      }

      const result = await createOrGetIdempotentJob(req.authUser!.id, {
        projectId: body.projectId,
        jobType: body.jobType,
        idempotencyKey: parsedKey.data,
        requestPayload: body.requestPayload,
      });

      const response: ApiResponse<CreateGenerationJobResultDto> = {
        success: true,
        data: result,
        error: null,
      };
      res.status(result.deduplicated ? 200 : 201).json(response);
    } catch (err) {
      next(err);
    }
  },
);

jobsRouter.get('/:id', async (req, res, next) => {
  try {
    const parsedId = uuidParamSchema.safeParse(req.params.id);
    if (!parsedId.success) {
      throw new AppError(400, 'INVALID_ID', 'Invalid job ID format');
    }
    const data = await getOwnedGenerationJobWithStages(req.authUser!.id, parsedId.data);
    const response: ApiResponse<{ job: GenerationJobDto; stages: JobStageDto[] }> = {
      success: true,
      data,
      error: null,
    };
    res.status(200).json(response);
  } catch (err) {
    next(err);
  }
});

jobsRouter.post(
  '/:id/retry-unknown',
  requireOrigin({ requireHeader: true }),
  requireCsrf,
  validateBody(retryUnknownJobSchema),
  async (req, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params.id);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_ID', 'Invalid job ID format');
      }
      const data = await retryUnknownGenerationJob(req.authUser!.id, parsedId.data);
      const response: ApiResponse<GenerationJobDto> = {
        success: true,
        data,
        error: null,
      };
      res.status(200).json(response);
    } catch (err) {
      next(err);
    }
  },
);

jobsRouter.get('/project/:projectId', async (req, res, next) => {
  try {
    const parsedId = uuidParamSchema.safeParse(req.params.projectId);
    if (!parsedId.success) {
      throw new AppError(400, 'INVALID_ID', 'Invalid project ID format');
    }
    const data = await listOwnedProjectJobs(req.authUser!.id, parsedId.data);
    const response: ApiResponse<GenerationJobDto[]> = {
      success: true,
      data,
      error: null,
    };
    res.status(200).json(response);
  } catch (err) {
    next(err);
  }
});

jobsRouter.post(
  '/:id/retry-unknown',
  requireOrigin({ requireHeader: true }),
  requireCsrf,
  validateBody(retryUnknownJobSchema),
  async (req, res, next) => {
    try {
      const parsedId = uuidParamSchema.safeParse(req.params.id);
      if (!parsedId.success) {
        throw new AppError(400, 'INVALID_ID', 'Invalid job ID format');
      }
      const data = await retryUnknownGenerationJob(req.authUser!.id, parsedId.data);
      const response: ApiResponse<GenerationJobDto> = {
        success: true,
        data,
        error: null,
      };
      res.status(200).json(response);
    } catch (err) {
      next(err);
    }
  },
);
