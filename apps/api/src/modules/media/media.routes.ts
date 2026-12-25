import crypto from 'node:crypto';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Router, type Response } from 'express';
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
import { removeTempUploadFile } from '../../lib/storage.js';
import { requireAuth } from '../../middleware/auth.js';
import { requireCsrf, requireOrigin } from '../../middleware/csrf.js';
import { AppError } from '../../middleware/errorHandler.js';
import { validateQuery } from '../../middleware/validate.js';
import {
  createUploadedMediaAsset,
  deleteOwnedMediaAsset,
  getOwnedMediaAssetAccess,
  listUserMediaAssets,
  type MediaAssetAccess,
} from './media.service.js';

export const mediaRouter = Router();

const TEMP_UPLOAD_DIR = path.join(os.tmpdir(), 'creatiq-uploads');
fsSync.mkdirSync(TEMP_UPLOAD_DIR, { recursive: true });

const maxPossibleUploadBytes =
  Math.max(env.MAX_IMAGE_UPLOAD_MB, env.MAX_VIDEO_AUDIO_UPLOAD_MB) * 1024 * 1024;

const uploadMiddleware = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, TEMP_UPLOAD_DIR),
    filename: (_req, _file, cb) => cb(null, `${crypto.randomUUID()}.upload.tmp`),
  }),
  limits: {
    fileSize: maxPossibleUploadBytes,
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

function sendMediaAccessResponse(
  res: Response,
  access: MediaAssetAccess,
  dispositionHeader: string,
): void {
  res.setHeader('Content-Type', access.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', dispositionHeader);
  res.setHeader('Cache-Control', 'private, no-store');

  if (access.mode === 'local') {
    res.sendFile(access.absolutePath, { acceptRanges: true });
    return;
  }

  res.status(access.status);
  if (access.contentLength) {
    res.setHeader('Content-Length', access.contentLength);
  }
  if (access.contentRange) {
    res.setHeader('Content-Range', access.contentRange);
  }
  res.setHeader('Accept-Ranges', access.acceptRanges || 'bytes');

  access.bodyStream.on('error', () => {
    if (!res.headersSent) {
      res.status(502).end();
    } else {
      res.destroy();
    }
  });
  res.on('close', () => {
    if (!access.bodyStream.destroyed) {
      access.bodyStream.destroy();
    }
  });

  access.bodyStream.pipe(res);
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
    const file = req.file;
    try {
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
        filePath: file.path,
        byteSize: file.size,
      });

      const response: ApiResponse<MediaAssetDto> = {
        success: true,
        data,
        error: null,
      };
      res.status(201).json(response);
    } catch (err) {
      next(err);
    } finally {
      await removeTempUploadFile(file?.path);
    }
  },
);

mediaRouter.get('/:assetId/stream', async (req, res, next) => {
  try {
    const assetId = parseUuidOrThrow(req.params.assetId);
    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const access = await getOwnedMediaAssetAccess(req.authUser!.id, assetId, rangeHeader);
    sendMediaAccessResponse(res, access, 'inline');
  } catch (err) {
    next(err);
  }
});

mediaRouter.get('/:assetId/download', async (req, res, next) => {
  try {
    const assetId = parseUuidOrThrow(req.params.assetId);
    const access = await getOwnedMediaAssetAccess(req.authUser!.id, assetId);
    const safeFilename = sanitizeDownloadFilename(access.originalFilename);
    sendMediaAccessResponse(res, access, `attachment; filename="${safeFilename}"`);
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
