import { env } from '../../config/env.js';
import { withTransaction } from '../../db/pool.js';
import { hasCloudinarySchemaColumns } from '../../db/schemaCapabilities.js';
import { verifyPassword } from '../../lib/password.js';
import { buildUserRootRelativePath } from '../../lib/storage.js';
import { AppError } from '../../middleware/errorHandler.js';
import {
  executeImmediateCleanupWithOutboxFallback,
  insertOutboxCleanupEntries,
  type OutboxEnqueueInput,
} from '../../services/cleanupOutbox.js';
import { sendNotificationEmailBestEffort } from '../../services/emailServiceClient.js';
import { findUserById } from '../auth/auth.repository.js';

export async function deleteUserAccountSafely(
  userId: string,
  plainPassword: string,
): Promise<{ deleted: boolean; cleanupOutboxIds: string[] }> {
  const user = await findUserById(userId);
  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User account not found');
  }

  const passwordValid = await verifyPassword(plainPassword, user.password_hash);
  if (!passwordValid) {
    throw new AppError(401, 'INVALID_PASSWORD', 'Password confirmation failed');
  }

  const userRootRelative = buildUserRootRelativePath(userId);
  const hasCloudinaryCols = await hasCloudinarySchemaColumns();

  const outboxItems = await withTransaction(async (client) => {
    const selectCols = hasCloudinaryCols
      ? 'id, project_id, storage_path, provider, public_id, resource_type, delivery_type'
      : 'id, project_id, storage_path';

    const assetRows = await client.query<{
      id: string;
      project_id: string | null;
      storage_path: string;
      provider?: string | null;
      public_id?: string | null;
      resource_type?: 'image' | 'video' | null;
      delivery_type?: string | null;
    }>(
      `
      SELECT ${selectCols}
      FROM media_assets
      WHERE user_id = $1
      FOR UPDATE
      `,
      [userId],
    );

    const entries: OutboxEnqueueInput[] = [];
    for (const asset of assetRows.rows) {
      const storageDriver: 'local' | 'cloudinary' =
        asset.provider === 'cloudinary' || Boolean(asset.public_id) ? 'cloudinary' : 'local';

      if (storageDriver === 'cloudinary' || !asset.storage_path.startsWith(`${userRootRelative}/`)) {
        entries.push({
          cleanupScope: 'asset',
          targetUserId: userId,
          targetProjectId: asset.project_id,
          targetAssetId: asset.id,
          relativePath: asset.storage_path,
          storageDriver,
          cloudinaryPublicId: asset.public_id ?? null,
          resourceType: asset.resource_type ?? null,
          deliveryType: asset.delivery_type === 'authenticated' ? 'authenticated' : null,
        });
      }
    }

    entries.push({
      cleanupScope: 'account',
      targetUserId: userId,
      targetProjectId: null,
      targetAssetId: null,
      relativePath: userRootRelative,
      storageDriver: env.STORAGE_DRIVER,
      deliveryType: env.STORAGE_DRIVER === 'cloudinary' ? 'authenticated' : null,
    });

    const createdOutbox = await insertOutboxCleanupEntries(client, entries);

    // Revoke any active sessions and cascade-delete user + projects + media_assets atomically.
    await client.query(`DELETE FROM users WHERE id = $1`, [userId]);

    return createdOutbox;
  });

  await executeImmediateCleanupWithOutboxFallback(outboxItems, 'account_delete');

  void sendNotificationEmailBestEffort({
    to: user.email,
    subject: 'Creatiq — Account Deleted',
    text: 'Your Creatiq account, sessions, projects, and uploaded media files have been deleted.',
  });

  return {
    deleted: true,
    cleanupOutboxIds: outboxItems.map((item) => item.id),
  };
}
