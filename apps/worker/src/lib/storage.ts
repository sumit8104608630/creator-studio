import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

export function getWorkerStorageRoot(): string {
  return path.resolve(env.STORAGE_ROOT);
}

/**
 * Strictly validates relative storage paths against STORAGE_ROOT before filesystem removal.
 * Mirrors API containment checks so tampered/corrupted paths can never escape STORAGE_ROOT.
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

export async function removeLocalTarget(relativePath: string): Promise<void> {
  const absolutePath = resolveSafeStoragePath(relativePath);
  await fs.rm(absolutePath, { recursive: true, force: true });
}
