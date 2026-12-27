import { Router, type Request } from 'express';
import {
  approveScriptSchema,
  editScriptSchema,
  editStoryboardSchema,
  generateStudioRequestSchema,
  idempotencyKeySchema,
  uuidParamSchema,
  type ApiResponse,
  type GenerationJobDto,
  type ProjectStudioStateDto,
  type ScriptDto,
  type StoryboardDto,
} from '@creatiq/shared';
import { requireAuth } from '../../middleware/auth.js';
import { requireCsrf, requireOrigin } from '../../middleware/csrf.js';
import { AppError } from '../../middleware/errorHandler.js';
import { validateBody } from '../../middleware/validate.js';
import {
  approveScriptVersion,
  approveStoryboardVersion,
  createEditedScriptVersion,
  createEditedStoryboardVersion,
  getProjectStudioState,
  triggerGenerateScriptJob,
  triggerGenerateStoryboardJob,
} from './studio.service.js';

export const studioRouter = Router({ mergeParams: true });

studioRouter.use(requireAuth);

function parseUuidOrThrow(req: Request, key: string, label: string): string {
  const params = req.params as Record<string, string | string[] | undefined>;
  const parsed = uuidParamSchema.safeParse(params[key]);
  if (!parsed.success) {
    throw new AppError(400, 'INVALID_ID', `Invalid ${label} ID format`);
  }
  return parsed.data;
}

function parseIdempotencyKeyOrThrow(req: Request, bodyKey?: string): string {
  const raw = req.get('idempotency-key') ?? bodyKey;
  const parsed = idempotencyKeySchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError(
      400,
      'IDEMPOTENCY_KEY_REQUIRED',
      'Idempotency-Key header (8-128 chars) is required',
    );
  }
  return parsed.data;
}

studioRouter.get('/', async (req, res, next) => {
  try {
    const projectId = parseUuidOrThrow(req, 'projectId', 'project');
    const data = await getProjectStudioState(req.authUser!.id, projectId);
    const response: ApiResponse<ProjectStudioStateDto> = {
      success: true,
      data,
      error: null,
    };
    res.status(200).json(response);
  } catch (err) {
    next(err);
  }
});

studioRouter.post(
  '/generate-script',
  requireOrigin({ requireHeader: true }),
  requireCsrf,
  validateBody(generateStudioRequestSchema),
  async (req, res, next) => {
    try {
      const projectId = parseUuidOrThrow(req, 'projectId', 'project');
      const body = req.body as { idempotencyKey?: string };
      const idempotencyKey = parseIdempotencyKeyOrThrow(req, body.idempotencyKey);
      const testScenario = req.get('x-creatiq-fake-scenario') ?? undefined;

      const result = await triggerGenerateScriptJob(
        req.authUser!.id,
        projectId,
        idempotencyKey,
        { testScenario },
      );

      const response: ApiResponse<{ job: GenerationJobDto; deduplicated: boolean }> = {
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

studioRouter.patch(
  '/scripts/:scriptId/edit',
  requireOrigin({ requireHeader: true }),
  requireCsrf,
  validateBody(editScriptSchema),
  async (req, res, next) => {
    try {
      const projectId = parseUuidOrThrow(req, 'projectId', 'project');
      const scriptId = parseUuidOrThrow(req, 'scriptId', 'script');
      const data = await createEditedScriptVersion(
        req.authUser!.id,
        projectId,
        scriptId,
        req.body,
      );
      const response: ApiResponse<ScriptDto> = {
        success: true,
        data,
        error: null,
      };
      res.status(201).json(response);
    } catch (err) {
      next(err);
    }
  },
);

studioRouter.post(
  '/scripts/:scriptId/approve',
  requireOrigin({ requireHeader: true }),
  requireCsrf,
  validateBody(approveScriptSchema),
  async (req, res, next) => {
    try {
      const projectId = parseUuidOrThrow(req, 'projectId', 'project');
      const scriptId = parseUuidOrThrow(req, 'scriptId', 'script');
      const body = req.body as { generateStoryboardNow?: boolean; idempotencyKey?: string };
      const testScenario = req.get('x-creatiq-fake-scenario') ?? undefined;
      const headerIdem = req.get('idempotency-key') ?? body.idempotencyKey;

      const data = await approveScriptVersion(req.authUser!.id, projectId, scriptId, {
        generateStoryboardNow: body.generateStoryboardNow,
        idempotencyKey: headerIdem,
        testScenario,
      });

      const response: ApiResponse<{ script: ScriptDto; job: GenerationJobDto | null }> = {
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

studioRouter.post(
  '/generate-storyboard',
  requireOrigin({ requireHeader: true }),
  requireCsrf,
  validateBody(generateStudioRequestSchema),
  async (req, res, next) => {
    try {
      const projectId = parseUuidOrThrow(req, 'projectId', 'project');
      const body = req.body as { idempotencyKey?: string };
      const idempotencyKey = parseIdempotencyKeyOrThrow(req, body.idempotencyKey);
      const testScenario = req.get('x-creatiq-fake-scenario') ?? undefined;

      const result = await triggerGenerateStoryboardJob(
        req.authUser!.id,
        projectId,
        idempotencyKey,
        { testScenario },
      );

      const response: ApiResponse<{ job: GenerationJobDto; deduplicated: boolean }> = {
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

studioRouter.patch(
  '/storyboards/:storyboardId/edit',
  requireOrigin({ requireHeader: true }),
  requireCsrf,
  validateBody(editStoryboardSchema),
  async (req, res, next) => {
    try {
      const projectId = parseUuidOrThrow(req, 'projectId', 'project');
      const storyboardId = parseUuidOrThrow(req, 'storyboardId', 'storyboard');
      const data = await createEditedStoryboardVersion(
        req.authUser!.id,
        projectId,
        storyboardId,
        req.body,
      );
      const response: ApiResponse<StoryboardDto> = {
        success: true,
        data,
        error: null,
      };
      res.status(201).json(response);
    } catch (err) {
      next(err);
    }
  },
);

studioRouter.post(
  '/storyboards/:storyboardId/approve',
  requireOrigin({ requireHeader: true }),
  requireCsrf,
  async (req, res, next) => {
    try {
      const projectId = parseUuidOrThrow(req, 'projectId', 'project');
      const storyboardId = parseUuidOrThrow(req, 'storyboardId', 'storyboard');
      const data = await approveStoryboardVersion(req.authUser!.id, projectId, storyboardId);
      const response: ApiResponse<StoryboardDto> = {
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
