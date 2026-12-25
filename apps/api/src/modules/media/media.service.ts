import crypto from 'node:crypto';
import type { Readable } from 'node:stream';
import {
  cloudinaryResourceTypeForMime,
  type CloudinaryResourceType,
  type MediaAssetDto,
  type MediaAssetType,
} from '@creatiq/shared';
import { env } from '../../config/env.js';
import { pool, query, withTransaction } from '../../db/pool.js';
import { assertCloudinarySchemaIfEnabled, hasCloudinarySchemaColumns } from '../../db/schemaCapabilities.js';
import { checkCloudinaryCreditUsageWarning } from '../../lib/cloudinaryUsage.js';
import { validateUploadedTempFile } from '../../lib/fileValidation.js';
import { logger } from '../../lib/logger.js';
import {
  buildAssetRelativePath,
  getCloudinaryProvider,
  getStorageProvider,
  removeTempUploadFile,
  resolveSafeStoragePath,
  storeStreamedTempFile,
  type StoredObjectMetadata,
} from '../../lib/storage.js';
import { AppError } from '../../middleware/errorHandler.js';
import {
  executeImmediateCleanupWithOutboxFallback,
  insertOutboxCleanupEntries,
  type InsertedOutboxEntry,
} from '../../services/cleanupOutbox.js';

interface MediaAssetRow {
  id: string;
  user_id: string;
  project_id: string | null;
  project_title?: string | null;
  asset_type: MediaAssetType;
  original_filename: string;
  mime_type: string;
  storage_path: string;
  byte_size: string | number;
  width: number | null;
  height: number | null;
  duration_ms: number | null;
  provider: string | null;
  model: string | null;
  public_id?: string | null;
  resource_type?: CloudinaryResourceType | null;
  delivery_type?: string | null;
  format?: string | null;
  duration?: string | number | null;
  created_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function parseNumericOrNull(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function mapMediaRowToDto(row: MediaAssetRow): MediaAssetDto {
  return {
    id: row.id,
    userId: row.user_id,
    projectId: row.project_id,
    projectTitle: row.project_title ?? null,
    assetType: row.asset_type,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    byteSize:
      typeof row.byte_size === 'number'
        ? row.byte_size
        : Number.parseInt(row.byte_size, 10),
    width: row.width,
    height: row.height,
    durationMs: row.duration_ms,
    provider: row.provider,
    model: row.model,
    resourceType: row.resource_type ?? null,
    deliveryType: row.delivery_type ?? null,
    format: row.format ?? null,
    duration: parseNumericOrNull(row.duration),
    streamUrl: `/api/v1/media/${row.id}/stream`,
    downloadUrl: `/api/v1/media/${row.id}/download`,
    createdAt: toIso(row.created_at),
  };
}

export async function listUserMediaAssets(
  userId: string,
  filters: { projectId?: string; assetType?: MediaAssetType },
): Promise<MediaAssetDto[]> {
  const hasCloudinaryCols = await hasCloudinarySchemaColumns();
  const conditions: string[] = ['m.user_id = $1'];
  const params: unknown[] = [userId];

  if (filters.projectId) {
    params.push(filters.projectId);
    conditions.push(`m.project_id = $${params.length}`);
  }
  if (filters.assetType) {
    params.push(filters.assetType);
    conditions.push(`m.asset_type = $${params.length}`);
  }

  const extraCols = hasCloudinaryCols
    ? ', m.public_id, m.resource_type, m.delivery_type, m.format, m.duration'
    : '';

  const result = await query<MediaAssetRow>(
    `
    SELECT m.id, m.user_id, m.project_id, p.title AS project_title,
           m.asset_type, m.original_filename, m.mime_type, m.storage_path,
           m.byte_size, m.width, m.height, m.duration_ms, m.provider, m.model${extraCols},
           m.created_at
    FROM media_assets m
    LEFT JOIN projects p ON p.id = m.project_id AND p.user_id = m.user_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY m.created_at DESC
    `,
    params,
  );

  return result.rows.map(mapMediaRowToDto);
}

async function getUserUsedStorageBytes(userId: string): Promise<number> {
  const res = await query<{ used_bytes: string }>(
    `
    SELECT COALESCE(SUM(byte_size), 0)::bigint::text AS used_bytes
    FROM media_assets
    WHERE user_id = $1
    `,
    [userId],
  );
  return Number.parseInt(res.rows[0]?.used_bytes ?? '0', 10);
}

async function enqueueOrphanCleanupAfterFailedDbWrite(params: {
  userId: string;
  projectId: string | null;
  assetId: string;
  relativePath: string;
  stored: StoredObjectMetadata;
}): Promise<void> {
  try {
    const client = await pool.connect();
    let entries: InsertedOutboxEntry[] = [];
    try {
      entries = await insertOutboxCleanupEntries(client, [
        {
          cleanupScope: 'asset',
          targetUserId: params.userId,
          targetProjectId: params.projectId,
          targetAssetId: params.assetId,
          relativePath: params.relativePath,
          storageDriver: params.stored.driver,
          cloudinaryPublicId: params.stored.publicId,
          resourceType: params.stored.resourceType,
          deliveryType: params.stored.deliveryType,
        },
      ]);
    } finally {
      client.release();
    }

    await executeImmediateCleanupWithOutboxFallback(entries, 'asset_delete');
  } catch (cleanupErr) {
    logger.error('Failed to queue orphan media cleanup after DB write error', {
      assetId: params.assetId,
      relativePath: params.relativePath,
      error: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
    });
  }
}

export async function createUploadedMediaAsset(
  userId: string,
  input: {
    projectId?: string;
    assetType: MediaAssetType;
    originalFilename: string;
    mimeType: string;
    filePath: string;
    byteSize: number;
    beforeDbInsertHook?: () => Promise<void>;
  },
): Promise<MediaAssetDto> {
  try {
    const hasCloudinaryCols = await assertCloudinarySchemaIfEnabled();

    const validatedFile = await validateUploadedTempFile({
      filePath: input.filePath,
      declaredMimeType: input.mimeType,
      byteSize: input.byteSize,
      maxImageUploadMb: env.MAX_IMAGE_UPLOAD_MB,
      maxVideoAudioUploadMb: env.MAX_VIDEO_AUDIO_UPLOAD_MB,
    });

    const maxUserStorageBytes = env.MAX_USER_STORAGE_MB * 1024 * 1024;
    const currentUsedBytes = await getUserUsedStorageBytes(userId);
    if (currentUsedBytes + validatedFile.byteSize > maxUserStorageBytes) {
      throw new AppError(
        413,
        'USER_STORAGE_QUOTA_EXCEEDED',
        `Account storage quota exceeded (${env.MAX_USER_STORAGE_MB} MB maximum per user)`,
      );
    }

    const safeProjectId = input.projectId ?? null;
    let projectTitle: string | null = null;

    if (safeProjectId) {
      const projectRes = await query<{ id: string; title: string }>(
        `SELECT id, title FROM projects WHERE id = $1 AND user_id = $2 LIMIT 1`,
        [safeProjectId, userId],
      );
      const ownedProject = projectRes.rows[0];
      if (!ownedProject) {
        throw new AppError(404, 'PROJECT_NOT_FOUND', 'Target project not found');
      }
      projectTitle = ownedProject.title;
    }

    void checkCloudinaryCreditUsageWarning();

    const assetId = crypto.randomUUID();
    const safeOriginalFilename = input.originalFilename
      .replace(/[\r\n\\/:"*?<>|]/g, '_')
      .slice(0, 180);
    const relativePath = buildAssetRelativePath(
      userId,
      safeProjectId,
      assetId,
      validatedFile.detectedMimeType,
    );

    const stored = await storeStreamedTempFile({
      filePath: input.filePath,
      relativePath,
      byteSize: validatedFile.byteSize,
      resourceType: validatedFile.resourceType,
    });

    try {
      if (input.beforeDbInsertHook) {
        await input.beforeDbInsertHook();
      }

      const durationMs =
        stored.duration !== null ? Math.max(0, Math.round(stored.duration * 1000)) : null;

      let insertedRow: MediaAssetRow | undefined;

      if (hasCloudinaryCols) {
        const inserted = await query<MediaAssetRow>(
          `
          INSERT INTO media_assets (
            id, user_id, project_id, asset_type, original_filename,
            mime_type, storage_path, byte_size, duration_ms, provider,
            public_id, resource_type, delivery_type, version, format, bytes, duration
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
          RETURNING id, user_id, project_id, asset_type, original_filename,
                    mime_type, storage_path, byte_size, width, height,
                    duration_ms, provider, model, public_id, resource_type,
                    delivery_type, format, duration, created_at
          `,
          [
            assetId,
            userId,
            safeProjectId,
            input.assetType,
            safeOriginalFilename,
            validatedFile.detectedMimeType,
            relativePath,
            stored.bytes,
            durationMs,
            stored.driver,
            stored.publicId,
            stored.resourceType ?? cloudinaryResourceTypeForMime(validatedFile.detectedMimeType),
            stored.deliveryType,
            stored.version,
            stored.format ?? validatedFile.format,
            stored.bytes,
            stored.duration,
          ],
        );
        insertedRow = inserted.rows[0];
      } else {
        const inserted = await query<MediaAssetRow>(
          `
          INSERT INTO media_assets (
            id, user_id, project_id, asset_type, original_filename,
            mime_type, storage_path, byte_size, provider
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'local')
          RETURNING id, user_id, project_id, asset_type, original_filename,
                    mime_type, storage_path, byte_size, width, height,
                    duration_ms, provider, model, created_at
          `,
          [
            assetId,
            userId,
            safeProjectId,
            input.assetType,
            safeOriginalFilename,
            validatedFile.detectedMimeType,
            relativePath,
            stored.bytes,
          ],
        );
        insertedRow = inserted.rows[0];
      }

      if (!insertedRow) {
        throw new Error('Failed to insert media asset record');
      }

      return mapMediaRowToDto({
        ...insertedRow,
        project_title: projectTitle,
      });
    } catch (dbErr) {
      await enqueueOrphanCleanupAfterFailedDbWrite({
        userId,
        projectId: safeProjectId,
        assetId,
        relativePath,
        stored,
      });
      throw dbErr;
    }
  } finally {
    await removeTempUploadFile(input.filePath);
  }
}

export type MediaAssetAccess =
  | {
      mode: 'local';
      absolutePath: string;
      mimeType: string;
      originalFilename: string;
    }
  | {
      mode: 'cloudinary';
      status: number;
      mimeType: string;
      originalFilename: string;
      contentLength: string | null;
      contentRange: string | null;
      acceptRanges: string | null;
      bodyStream: Readable;
    };

export async function getOwnedMediaAssetAccess(
  userId: string,
  assetId: string,
  rangeHeader?: string,
): Promise<MediaAssetAccess> {
  const hasCloudinaryCols = await hasCloudinarySchemaColumns();
  const extraCols = hasCloudinaryCols
    ? ', provider, public_id, resource_type, delivery_type, version, format'
    : '';

  const result = await query<{
    storage_path: string;
    mime_type: string;
    original_filename: string;
    provider?: string | null;
    public_id?: string | null;
    resource_type?: CloudinaryResourceType | null;
    delivery_type?: string | null;
    version?: number | null;
    format?: string | null;
  }>(
    `
    SELECT storage_path, mime_type, original_filename${extraCols}
    FROM media_assets
    WHERE id = $1 AND user_id = $2
    LIMIT 1
    `,
    [assetId, userId],
  );

  const asset = result.rows[0];
  if (!asset) {
    throw new AppError(404, 'MEDIA_ASSET_NOT_FOUND', 'Media asset not found');
  }

  const originalFilename = asset.original_filename || `${assetId}`;
  if (asset.provider === 'cloudinary' && asset.public_id) {
    const resourceType: CloudinaryResourceType =
      asset.resource_type ?? cloudinaryResourceTypeForMime(asset.mime_type);
    const streamResult = await getCloudinaryProvider().fetchAuthenticatedStream({
      publicId: asset.public_id,
      resourceType,
      version: asset.version ?? null,
      format: asset.format ?? null,
      rangeHeader,
    });

    return {
      mode: 'cloudinary',
      status: streamResult.status,
      mimeType: asset.mime_type,
      originalFilename,
      contentLength: streamResult.contentLength,
      contentRange: streamResult.contentRange,
      acceptRanges: streamResult.acceptRanges,
      bodyStream: streamResult.bodyStream,
    };
  }

  const provider = getStorageProvider();
  const absolutePath = resolveSafeStoragePath(asset.storage_path);
  const exists = await provider.readObjectExists(asset.storage_path);
  if (!exists) {
    throw new AppError(404, 'MEDIA_FILE_MISSING', 'Media asset file is missing');
  }

  return {
    mode: 'local',
    absolutePath,
    mimeType: asset.mime_type,
    originalFilename,
  };
}

export async function deleteOwnedMediaAsset(
  userId: string,
  assetId: string,
): Promise<{ deleted: boolean; cleanupOutboxIds: string[] }> {
  const hasCloudinaryCols = await hasCloudinarySchemaColumns();

  const outboxItems = await withTransaction(async (client) => {
    const selectCols = hasCloudinaryCols
      ? 'id, project_id, storage_path, provider, public_id, resource_type, delivery_type'
      : 'id, project_id, storage_path';

    const res = await client.query<{
      id: string;
      project_id: string | null;
      storage_path: string;
      provider?: string | null;
      public_id?: string | null;
      resource_type?: CloudinaryResourceType | null;
      delivery_type?: string | null;
    }>(
      `
      SELECT ${selectCols}
      FROM media_assets
      WHERE id = $1 AND user_id = $2
      FOR UPDATE
      `,
      [assetId, userId],
    );

    const row = res.rows[0];
    if (!row) {
      throw new AppError(404, 'MEDIA_ASSET_NOT_FOUND', 'Media asset not found');
    }

    const storageDriver: 'local' | 'cloudinary' =
      row.provider === 'cloudinary' || Boolean(row.public_id) ? 'cloudinary' : 'local';

    const createdOutbox = await insertOutboxCleanupEntries(client, [
      {
        cleanupScope: 'asset',
        targetUserId: userId,
        targetProjectId: row.project_id,
        targetAssetId: row.id,
        relativePath: row.storage_path,
        storageDriver,
        cloudinaryPublicId: row.public_id ?? null,
        resourceType: row.resource_type ?? null,
        deliveryType: row.delivery_type === 'authenticated' ? 'authenticated' : null,
      },
    ]);

    await client.query(`DELETE FROM media_assets WHERE id = $1 AND user_id = $2`, [
      assetId,
      userId,
    ]);

    return createdOutbox;
  });

  await executeImmediateCleanupWithOutboxFallback(outboxItems, 'asset_delete');

  return {
    deleted: true,
    cleanupOutboxIds: outboxItems.map((item) => item.id),
  };
}
