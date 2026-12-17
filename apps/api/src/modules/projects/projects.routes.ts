import { Router } from 'express';
import {
  createProjectSchema,
  updateProjectSchema,
  uuidParamSchema,
  type ApiResponse,
  type DashboardSummaryDto,
  type ProjectDto,
  type ProjectHistoryEventDto,
} from '@creatiq/shared';
import { requireAuth } from '../../middleware/auth.js';
import { requireCsrf, requireOrigin } from '../../middleware/csrf.js';
import { AppError } from '../../middleware/errorHandler.js';
import { validateBody } from '../../middleware/validate.js';
import {
  createUserProject,
  deleteUserProjectSafely,
  getDashboardSummary,
  getUserProjectById,
  getUserProjectHistory,
  listUserProjects,
  updateUserProject,
} from './projects.service.js';

export const dashboardRouter = Router();
export const projectsRouter = Router();

function parseUuidOrThrow(rawId: string | string[] | undefined): string {
  const parsed = uuidParamSchema.safeParse(rawId);
  if (!parsed.success) {
    throw new AppError(400, 'INVALID_ID', 'Invalid project ID format');
  }
  return parsed.data;
}

dashboardRouter.use(requireAuth);

dashboardRouter.get('/', async (req, res, next) => {
  try {
    const data = await getDashboardSummary(req.authUser!.id);
    const response: ApiResponse<DashboardSummaryDto> = {
      success: true,
      data,
      error: null,
    };
    res.status(200).json(response);
  } catch (err) {
    next(err);
  }
});

projectsRouter.use(requireAuth);

projectsRouter.get('/', async (req, res, next) => {
  try {
    const data = await listUserProjects(req.authUser!.id);
    const response: ApiResponse<ProjectDto[]> = {
      success: true,
      data,
      error: null,
    };
    res.status(200).json(response);
  } catch (err) {
    next(err);
  }
});

projectsRouter.post(
  '/',
  requireOrigin({ requireHeader: true }),
  requireCsrf,
  validateBody(createProjectSchema),
  async (req, res, next) => {
    try {
      const data = await createUserProject(req.authUser!.id, req.body);
      const response: ApiResponse<ProjectDto> = {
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

projectsRouter.get('/:id', async (req, res, next) => {
  try {
    const projectId = parseUuidOrThrow(req.params.id);
    const data = await getUserProjectById(req.authUser!.id, projectId);
    const response: ApiResponse<ProjectDto> = {
      success: true,
      data,
      error: null,
    };
    res.status(200).json(response);
  } catch (err) {
    next(err);
  }
});

projectsRouter.patch(
  '/:id',
  requireOrigin({ requireHeader: true }),
  requireCsrf,
  validateBody(updateProjectSchema),
  async (req, res, next) => {
    try {
      const projectId = parseUuidOrThrow(req.params.id);
      const data = await updateUserProject(req.authUser!.id, projectId, req.body);
      const response: ApiResponse<ProjectDto> = {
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

projectsRouter.get('/:id/history', async (req, res, next) => {
  try {
    const projectId = parseUuidOrThrow(req.params.id);
    const data = await getUserProjectHistory(req.authUser!.id, projectId);
    const response: ApiResponse<ProjectHistoryEventDto[]> = {
      success: true,
      data,
      error: null,
    };
    res.status(200).json(response);
  } catch (err) {
    next(err);
  }
});

projectsRouter.delete(
  '/:id',
  requireOrigin({ requireHeader: true }),
  requireCsrf,
  async (req, res, next) => {
    try {
      const projectId = parseUuidOrThrow(req.params.id);
      const result = await deleteUserProjectSafely(req.authUser!.id, projectId);
      const response: ApiResponse<{ deleted: boolean; cleanupOutboxIds: string[] }> = {
        success: true,
        data: result,
        error: null,
      };
      res.status(200).json(response);
    } catch (err) {
      next(err);
    }
  },
);
