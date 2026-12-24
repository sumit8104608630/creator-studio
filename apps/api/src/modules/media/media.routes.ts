import { Router } from 'express';
import multer from 'multer';
import {
  mediaAssetQuerySchema,
  uploadMediaMetaSchema,
  uuidParamSchema,
  type ApiResponse,
  type MediaAssetDto,
  type MediaAssetType,
} from '@creatiq/shared';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.js';
import { requireCsrf, requireOrigin } from '../../middleware/csrf.js';
import { AppError } from '../../middleware/errorHandler.js';
import { validateQuery } from '../../middleware/validate.js';
import {
  createUploadedMediaAsset,
  deleteOwnedMediaAsset,
  getOwnedMediaAssetAccess,
  listUserMediaAssets,
} from './media.service.js';

export const mediaRouter = Router();

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_UPLOAD_MB * 1024 * 1024,
    files: 1,
  },
});

function parseUuidOrThrow(rawId: string | string[] | undefined): string {
  const parsed = uuidParamSchema.safeParse(rawId);
  if (!parsed.success) {
    throw new AppError(400, 'INVALID_ID', 'Invalid media asset ID format');
  }
  return parsed.data;
}

function sanitizeDownloadFilename(name: string): string {
  return name.replace(/["\\\r\n]/g, '_');
}

mediaRouter.use(requireAuth);

mediaRouter.get('/', validateQuery(mediaAssetQuerySchema), async (req, res, next) => {
  try {
    const queryFilters = req.query as {
      projectId?: string;
      assetType?: MediaAssetType;
    };
    const data = await listUserMediaAssets(req.authUser!.id, queryFilters);
    const response: ApiResponse<MediaAssetDto[]> = {
      success: true,
      data,
      error: null,
    };
    res.status(200).json(response);
  } catch (err) {
    next(err);
  }
});

mediaRouter.post(
  '/upload',
  requireOrigin({ requireHeader: true }),
  requireCsrf,
  uploadMiddleware.single('file'),
  async (req, res, next) => {
    try {
      const file = req.file;
      if (!file) {
        throw new AppError(400, 'FILE_REQUIRED', 'Multipart form field "file" is required');
      }

      const parsedMeta = uploadMediaMetaSchema.safeParse({
        projectId:
          typeof req.body?.projectId === 'string' && req.body.projectId.trim() !== ''
            ? req.body.projectId
            : undefined,
        assetType: req.body?.assetType || 'user_upload',
      });

      if (!parsedMeta.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsedMeta.error.issues[0]?.message || 'Invalid upload metadata',
        );
      }

      const data = await createUploadedMediaAsset(req.authUser!.id, {
        projectId: parsedMeta.data.projectId,
        assetType: parsedMeta.data.assetType,
        originalFilename: file.originalname || 'upload',
        mimeType: file.mimetype,
        buffer: file.buffer,
      });

      const response: ApiResponse<MediaAssetDto> = {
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

mediaRouter.get('/:assetId/signed-url', async (req, res, next) => {
  try {
    const assetId = parseUuidOrThrow(req.params.assetId);
    const access = await getOwnedMediaAssetAccess(req.authUser!.id, assetId, 'inline');
    if (access.mode === 'signed_url') {
      res.setHeader('Cache-Control', 'no-store, private');
      res.status(200).json({
        success: true,
        data: {
          driver: 'r2',
          url: access.signedUrl,
          expiresInSec: access.expiresInSec,
        },
        error: null,
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        driver: 'local',
        url: `/api/v1/media/${assetId}/stream`,
        expiresInSec: null,
      },
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

mediaRouter.get('/:assetId/stream', async (req, res, next) => {
  try {
    const assetId = parseUuidOrThrow(req.params.assetId);
    const access = await getOwnedMediaAssetAccess(req.authUser!.id, assetId, 'inline');
    if (access.mode === 'signed_url') {
      res.setHeader('Cache-Control', 'no-store, private');
      res.redirect(302, access.signedUrl);
      return;
    }
    res.setHeader('Content-Type', access.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline');
    res.sendFile(access.absolutePath);
  } catch (err) {
    next(err);
  }
});

mediaRouter.get('/:assetId/download', async (req, res, next) => {
  try {
    const assetId = parseUuidOrThrow(req.params.assetId);
    const access = await getOwnedMediaAssetAccess(req.authUser!.id, assetId, 'attachment');
    if (access.mode === 'signed_url') {
      res.setHeader('Cache-Control', 'no-store, private');
      res.redirect(302, access.signedUrl);
      return;
    }
    const safeFilename = sanitizeDownloadFilename(access.originalFilename);
    res.setHeader('Content-Type', access.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.sendFile(access.absolutePath);
  } catch (err) {
    next(err);
  }
});

mediaRouter.delete(
  '/:assetId',
  requireOrigin({ requireHeader: true }),
  requireCsrf,
  async (req, res, next) => {
    try {
      const assetId = parseUuidOrThrow(req.params.assetId);
      const result = await deleteOwnedMediaAsset(req.authUser!.id, assetId);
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
