import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import { env } from '../config/env.js';

export function getWorkerStorageRoot(): string {
  return path.resolve(env.STORAGE_ROOT);
}

/**
 * Strictly validates relative storage keys against traversal, backslashes, drive letters, and leading slashes.
 */
export function resolveSafeStoragePath(relativePath: string): string {
  const trimmed = relativePath.trim();
  if (
    trimmed.length === 0 ||
    trimmed.includes('\0') ||
    trimmed.startsWith('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    trimmed.includes(':')
  ) {
    throw new Error(`Unsafe storage path rejected: ${relativePath}`);
  }

  const root = getWorkerStorageRoot();
  const segments = trimmed.split('/').filter(Boolean);
  if (segments.length === 0) {
    throw new Error(`Empty storage path rejected: ${relativePath}`);
  }

  const resolved = path.resolve(root, ...segments);
  const rootWithSep = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (!resolved.startsWith(rootWithSep)) {
    throw new Error(`Path escape rejected: ${relativePath}`);
  }

  return resolved;
}

function validateSafeKey(relativePath: string): string {
  resolveSafeStoragePath(relativePath);
  return relativePath.trim().split('/').filter(Boolean).join('/');
}

let workerR2Client: S3Client | null = null;
function getWorkerR2Client(): S3Client {
  if (!workerR2Client) {
    const endpoint =
      env.R2_ENDPOINT.trim() || `https://${env.R2_ACCOUNT_ID.trim()}.r2.cloudflarestorage.com`;
    workerR2Client = new S3Client({
      region: 'auto',
      endpoint,
      credentials: {
        accessKeyId: env.R2_ACCESS_KEY_ID.trim(),
        secretAccessKey: env.R2_SECRET_ACCESS_KEY.trim(),
      },
    });
  }
  return workerR2Client;
}

export async function removeLocalTarget(relativePath: string): Promise<void> {
  if (env.STORAGE_DRIVER === 'r2') {
    const safeKey = validateSafeKey(relativePath);
    const client = getWorkerR2Client();
    const bucket = env.R2_BUCKET_NAME.trim();

    await client.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: safeKey,
      }),
    );

    const prefix = safeKey.endsWith('/') ? safeKey : `${safeKey}/`;
    let continuationToken: string | undefined;

    do {
      const listed = await client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
      );
      const objects = (listed.Contents ?? [])
        .map((obj) => obj.Key)
        .filter((k): k is string => Boolean(k))
        .map((k) => ({ Key: k }));

      if (objects.length > 0) {
        await client.send(
          new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: { Objects: objects, Quiet: true },
          }),
        );
      }
      continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
    } while (continuationToken);
    return;
  }

  const absolutePath = resolveSafeStoragePath(relativePath);
  await fs.rm(absolutePath, { recursive: true, force: true });
}
