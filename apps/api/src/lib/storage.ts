import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';

export function getStorageRoot(): string {
  return path.resolve(env.STORAGE_ROOT);
}

/**
 * Validates and resolves a relative storage path strictly inside STORAGE_ROOT.
 * Rejects leading slashes, backslashes, '..' traversal segments, drive letters, and null bytes.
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
    throw new AppError(400, 'INVALID_STORAGE_PATH', 'Invalid storage path');
  }

  const root = getStorageRoot();
  const segments = trimmed.split('/').filter(Boolean);
  if (segments.length === 0) {
    throw new AppError(400, 'INVALID_STORAGE_PATH', 'Invalid storage path');
  }

  const resolved = path.resolve(root, ...segments);
  const rootWithSep = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (!resolved.startsWith(rootWithSep)) {
    throw new AppError(400, 'INVALID_STORAGE_PATH', 'Storage path escapes storage root');
  }

  return resolved;
}

const MIME_EXTENSION_MAP: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
};

export function extensionForMimeType(mimeType: string): string {
  return MIME_EXTENSION_MAP[mimeType] ?? '.bin';
}

export function buildUserRootRelativePath(userId: string): string {
  return `users/${userId}`;
}

export function buildProjectRootRelativePath(userId: string, projectId: string): string {
  return `users/${userId}/projects/${projectId}`;
}

export function buildAssetRelativePath(
  userId: string,
  projectId: string | null,
  assetId: string,
  mimeType: string,
): string {
  const ext = extensionForMimeType(mimeType);
  if (projectId) {
    return `users/${userId}/projects/${projectId}/${assetId}${ext}`;
  }
  return `users/${userId}/library/${assetId}${ext}`;
}

export async function writeBufferToSafeStorage(
  relativePath: string,
  buffer: Buffer,
): Promise<string> {
  const absolutePath = resolveSafeStoragePath(relativePath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, buffer);
  return absolutePath;
}

export async function removeLocalTarget(relativePath: string): Promise<void> {
  const absolutePath = resolveSafeStoragePath(relativePath);
  await fs.rm(absolutePath, { recursive: true, force: true });
}
