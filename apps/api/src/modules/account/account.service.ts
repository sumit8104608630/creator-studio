import { withTransaction } from '../../db/pool.js';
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

  const outboxItems = await withTransaction(async (client) => {
    const assetRows = await client.query<{ id: string; storage_path: string }>(
      `
      SELECT id, storage_path
      FROM media_assets
      WHERE user_id = $1
      FOR UPDATE
      `,
      [userId],
    );

    const entries: OutboxEnqueueInput[] = [];
    for (const asset of assetRows.rows) {
      if (!asset.storage_path.startsWith(`${userRootRelative}/`)) {
        entries.push({
          cleanupScope: 'asset',
          targetUserId: userId,
          targetProjectId: null,
          targetAssetId: asset.id,
          relativePath: asset.storage_path,
        });
      }
    }

    entries.push({
      cleanupScope: 'account',
      targetUserId: userId,
      targetProjectId: null,
      targetAssetId: null,
      relativePath: userRootRelative,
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
