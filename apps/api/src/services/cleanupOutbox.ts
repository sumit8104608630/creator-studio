import type { PoolClient } from 'pg';
import { query } from '../db/pool.js';
import { logger } from '../lib/logger.js';
import { removeLocalTarget } from '../lib/storage.js';
import { enqueueCleanupJobs, type StorageCleanupJobPayload } from '../queue/redis.js';

export interface OutboxEnqueueInput {
  cleanupScope: 'account' | 'project' | 'asset';
  targetUserId: string;
  targetProjectId: string | null;
  targetAssetId: string | null;
  relativePath: string;
}

export async function insertOutboxCleanupEntries(
  client: PoolClient,
  entries: OutboxEnqueueInput[],
): Promise<Array<{ id: string; relativePath: string }>> {
  const inserted: Array<{ id: string; relativePath: string }> = [];
  for (const entry of entries) {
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
      inserted.push({ id: row.id, relativePath: row.relative_path });
    }
  }
  return inserted;
}

/**
 * Attempts immediate lease-guarded local cleanup after DB commit.
 * Any failure transitions the outbox row to retryable 'failed' state with exponential backoff
 * and notifies the durable BullMQ storage-cleanup worker.
 */
export async function executeImmediateCleanupWithOutboxFallback(
  entries: Array<{ id: string; relativePath: string }>,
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
      await removeLocalTarget(entry.relativePath);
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
