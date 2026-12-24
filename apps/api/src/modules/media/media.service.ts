import crypto from 'node:crypto';
import {
  ALLOWED_UPLOAD_MIME_SET,
  type MediaAssetDto,
  type MediaAssetType,
} from '@creatiq/shared';
import { query, withTransaction } from '../../db/pool.js';
import {
  buildAssetRelativePath,
  getStorageProvider,
  removeLocalTarget,
  resolveSafeStoragePath,
  writeBufferToSafeStorage,
} from '../../lib/storage.js';
import { AppError } from '../../middleware/errorHandler.js';
import {
  executeImmediateCleanupWithOutboxFallback,
  insertOutboxCleanupEntries,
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
  created_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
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
    streamUrl: `/api/v1/media/${row.id}/stream`,
    downloadUrl: `/api/v1/media/${row.id}/download`,
    createdAt: toIso(row.created_at),
  };
}

export async function listUserMediaAssets(
  userId: string,
  filters: { projectId?: string; assetType?: MediaAssetType },
): Promise<MediaAssetDto[]> {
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

  const result = await query<MediaAssetRow>(
    `
    SELECT m.id, m.user_id, m.project_id, p.title AS project_title,
           m.asset_type, m.original_filename, m.mime_type, m.storage_path,
           m.byte_size, m.width, m.height, m.duration_ms, m.provider, m.model,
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

export async function createUploadedMediaAsset(
  userId: string,
  input: {
    projectId?: string;
    assetType: MediaAssetType;
    originalFilename: string;
    mimeType: string;
    buffer: Buffer;
  },
): Promise<MediaAssetDto> {
  if (!ALLOWED_UPLOAD_MIME_SET.has(input.mimeType)) {
    throw new AppError(
      400,
      'UNSUPPORTED_MEDIA_TYPE',
      `File type ${input.mimeType} is not allowed`,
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

  const assetId = crypto.randomUUID();
  const safeOriginalFilename = input.originalFilename
    .replace(/[\r\n\\/:"*?<>|]/g, '_')
    .slice(0, 180);
  const relativePath = buildAssetRelativePath(
    userId,
    safeProjectId,
    assetId,
    input.mimeType,
  );

  await writeBufferToSafeStorage(relativePath, input.buffer, input.mimeType);

  try {
    const inserted = await query<MediaAssetRow>(
      `
      INSERT INTO media_assets (
        id, user_id, project_id, asset_type, original_filename,
        mime_type, storage_path, byte_size, provider
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'user_upload')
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
        input.mimeType,
        relativePath,
        input.buffer.byteLength,
      ],
    );

    const insertedRow = inserted.rows[0];
    if (!insertedRow) {
      throw new Error('Failed to insert media asset record');
    }

    return mapMediaRowToDto({
      ...insertedRow,
      project_title: projectTitle,
    });
  } catch (err) {
    await removeLocalTarget(relativePath).catch(() => undefined);
    throw err;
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
      mode: 'signed_url';
      signedUrl: string;
      expiresInSec: number;
      mimeType: string;
      originalFilename: string;
    };

export async function getOwnedMediaAssetAccess(
  userId: string,
  assetId: string,
  disposition: 'inline' | 'attachment',
): Promise<MediaAssetAccess> {
  const result = await query<{
    storage_path: string;
    mime_type: string;
    original_filename: string;
  }>(
    `
    SELECT storage_path, mime_type, original_filename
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
  const provider = getStorageProvider();

  if (provider.driver === 'r2') {
    const exists = await provider.readObjectExists(asset.storage_path);
    if (!exists) {
      throw new AppError(404, 'MEDIA_FILE_MISSING', 'Media asset object is missing in R2 bucket');
    }

    const signed = await provider.getSignedReadUrl({
      key: asset.storage_path,
      contentType: asset.mime_type,
      disposition,
      filename: originalFilename,
    });
    if (!signed) {
      throw new Error('R2StorageProvider returned null signed URL');
    }

    return {
      mode: 'signed_url',
      signedUrl: signed.url,
      expiresInSec: signed.expiresInSec,
      mimeType: asset.mime_type,
      originalFilename,
    };
  }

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
  const outboxItems = await withTransaction(async (client) => {
    const res = await client.query<{
      id: string;
      project_id: string | null;
      storage_path: string;
    }>(
      `
      SELECT id, project_id, storage_path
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

    const createdOutbox = await insertOutboxCleanupEntries(client, [
      {
        cleanupScope: 'asset',
        targetUserId: userId,
        targetProjectId: row.project_id,
        targetAssetId: row.id,
        relativePath: row.storage_path,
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
