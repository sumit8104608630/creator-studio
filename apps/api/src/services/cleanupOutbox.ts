import type { PoolClient } from 'pg';
import type { CloudinaryResourceType } from '@creatiq/shared';
import { env } from '../config/env.js';
import { query } from '../db/pool.js';
import { hasCloudinarySchemaColumns } from '../db/schemaCapabilities.js';
import { logger } from '../lib/logger.js';
import { buildCloudinaryPublicId, removeStorageTarget } from '../lib/storage.js';
import { enqueueCleanupJobs, type StorageCleanupJobPayload } from '../queue/redis.js';

export interface OutboxEnqueueInput {
  cleanupScope: 'account' | 'project' | 'asset';
  targetUserId: string;
  targetProjectId: string | null;
  targetAssetId: string | null;
  relativePath: string;
  storageDriver?: 'local' | 'cloudinary' | null;
  cloudinaryPublicId?: string | null;
  resourceType?: CloudinaryResourceType | null;
  deliveryType?: 'authenticated' | null;
}

export function buildPrefixCleanupOutboxEntries(params: {
  cleanupScope: 'account' | 'project';
  targetUserId: string;
  targetProjectId: string | null;
  relativePath: string;
}): OutboxEnqueueInput[] {
  if (env.STORAGE_DRIVER === 'cloudinary') {
    const prefixPublicId = buildCloudinaryPublicId(params.relativePath);
    return (['image', 'video'] as const).map((resourceType) => ({
      cleanupScope: params.cleanupScope,
      targetUserId: params.targetUserId,
      targetProjectId: params.targetProjectId,
      targetAssetId: null,
      relativePath: params.relativePath,
      storageDriver: 'cloudinary',
      cloudinaryPublicId: prefixPublicId,
      resourceType,
      deliveryType: 'authenticated',
    }));
  }

  return [
    {
      cleanupScope: params.cleanupScope,
      targetUserId: params.targetUserId,
      targetProjectId: params.targetProjectId,
      targetAssetId: null,
      relativePath: params.relativePath,
      storageDriver: 'local',
      deliveryType: null,
    },
  ];
}

export interface InsertedOutboxEntry {
  id: string;
  cleanupScope: 'account' | 'project' | 'asset';
  relativePath: string;
  storageDriver: 'local' | 'cloudinary' | null;
  cloudinaryPublicId: string | null;
  resourceType: CloudinaryResourceType | null;
  deliveryType: 'authenticated' | null;
}

export async function insertOutboxCleanupEntries(
  client: PoolClient,
  entries: OutboxEnqueueInput[],
): Promise<InsertedOutboxEntry[]> {
  if (entries.length === 0) return [];
  const hasCloudinaryCols = await hasCloudinarySchemaColumns();
  const inserted: InsertedOutboxEntry[] = [];

  for (const entry of entries) {
    const effectiveDriver = entry.storageDriver ?? env.STORAGE_DRIVER;
    const effectiveDeliveryType =
      entry.deliveryType ?? (effectiveDriver === 'cloudinary' ? 'authenticated' : null);

    if (hasCloudinaryCols) {
      const res = await client.query<{ id: string; relative_path: string }>(
        `
        INSERT INTO storage_cleanup_outbox (
          cleanup_scope,
          target_user_id,
          target_project_id,
          target_asset_id,
          relative_path,
          storage_driver,
          cloudinary_public_id,
          resource_type,
          delivery_type,
          status
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending')
        RETURNING id, relative_path
        `,
        [
          entry.cleanupScope,
          entry.targetUserId,
          entry.targetProjectId,
          entry.targetAssetId,
          entry.relativePath,
          effectiveDriver,
          entry.cloudinaryPublicId ?? null,
          entry.resourceType ?? null,
          effectiveDeliveryType,
        ],
      );
      const row = res.rows[0];
      if (row) {
        inserted.push({
          id: row.id,
          cleanupScope: entry.cleanupScope,
          relativePath: row.relative_path,
          storageDriver: effectiveDriver,
          cloudinaryPublicId: entry.cloudinaryPublicId ?? null,
          resourceType: entry.resourceType ?? null,
          deliveryType: effectiveDeliveryType,
        });
      }
      continue;
    }

    const res = await client.query<{ id: string; relative_path: string }>(
      `
      INSERT INTO storage_cleanup_outbox (
        cleanup_scope,
        target_user_id,
        target_project_id,
        target_asset_id,
        relative_path,
        status
      )
      VALUES ($1, $2, $3, $4, $5, 'pending')
      RETURNING id, relative_path
      `,
      [
        entry.cleanupScope,
        entry.targetUserId,
        entry.targetProjectId,
        entry.targetAssetId,
        entry.relativePath,
      ],
    );
    const row = res.rows[0];
    if (row) {
      inserted.push({
        id: row.id,
        cleanupScope: entry.cleanupScope,
        relativePath: row.relative_path,
        storageDriver: effectiveDriver,
        cloudinaryPublicId: entry.cloudinaryPublicId ?? null,
        resourceType: entry.resourceType ?? null,
        deliveryType: effectiveDeliveryType,
      });
    }
  }
  return inserted;
}

/**
 * Attempts immediate lease-guarded cleanup after DB commit.
 * Any failure transitions the outbox row to retryable 'failed' state with backoff
 * and notifies the durable BullMQ storage-cleanup worker.
 */
export async function executeImmediateCleanupWithOutboxFallback(
  entries: InsertedOutboxEntry[],
  trigger: StorageCleanupJobPayload['trigger'],
): Promise<void> {
  if (entries.length === 0) return;

  const failedIds: string[] = [];

  for (const entry of entries) {
    const claimRes = await query<{ id: string }>(
      `
      UPDATE storage_cleanup_outbox
      SET status = 'processing',
          locked_by = 'api-immediate',
          lease_expires_at = NOW() + INTERVAL '30 seconds',
          attempts = attempts + 1
      WHERE id = $1
        AND status = 'pending'
        AND attempts < max_attempts
      RETURNING id
      `,
      [entry.id],
    );

    if ((claimRes.rowCount ?? 0) === 0) {
      continue;
    }

    try {
      await removeStorageTarget({
        relativePath: entry.relativePath,
        driver: entry.storageDriver,
        publicId: entry.cloudinaryPublicId,
        resourceType: entry.resourceType,
        deliveryType: entry.deliveryType,
        isPrefix: entry.cleanupScope === 'account' || entry.cleanupScope === 'project',
      });
      await query(
        `
        UPDATE storage_cleanup_outbox
        SET status = 'completed',
            locked_by = NULL,
            lease_expires_at = NULL,
            last_error = NULL,
            completed_at = NOW()
        WHERE id = $1
        `,
        [entry.id],
      );
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      logger.warn('Immediate storage cleanup failed; scheduling durable outbox retry', {
        outboxId: entry.id,
        relativePath: entry.relativePath,
        error: errorMsg,
      });

      await query(
        `
        UPDATE storage_cleanup_outbox
        SET status = 'failed',
            locked_by = NULL,
            lease_expires_at = NULL,
            last_error = $2,
            next_retry_at = NOW() + INTERVAL '5 seconds'
        WHERE id = $1
        `,
        [entry.id, errorMsg.slice(0, 500)],
      );
      failedIds.push(entry.id);
    }
  }

  if (failedIds.length > 0) {
    await enqueueCleanupJobs(failedIds, trigger);
  }
}
