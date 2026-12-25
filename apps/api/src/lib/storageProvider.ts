import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';

export interface StorageProvider {
  readonly driver: 'local' | 'cloudinary';
  putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void>;
  readObjectExists(key: string): Promise<boolean>;
  deleteObjectOrPrefix(keyOrPrefix: string): Promise<void>;
}

export function getStorageRoot(): string {
  return path.resolve(env.STORAGE_ROOT);
}

/**
 * Validates relative object/filesystem keys against traversal, backslashes, drive letters, and leading slashes.
 */
export function validateRelativeStorageKey(relativeKey: string): string {
  const trimmed = relativeKey.trim();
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

  const segments = trimmed.split('/').filter(Boolean);
  if (segments.length === 0) {
    throw new AppError(400, 'INVALID_STORAGE_PATH', 'Invalid storage path');
  }

  return segments.join('/');
}

export function resolveSafeStoragePath(relativePath: string): string {
  const normalized = validateRelativeStorageKey(relativePath);
  const root = getStorageRoot();
  const resolved = path.resolve(root, ...normalized.split('/'));
  const rootWithSep = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (!resolved.startsWith(rootWithSep)) {
    throw new AppError(400, 'INVALID_STORAGE_PATH', 'Storage path escapes storage root');
  }
  return resolved;
}

export class LocalStorageProvider implements StorageProvider {
  public readonly driver = 'local' as const;

  async putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void> {
    const absolutePath = resolveSafeStoragePath(params.key);
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, params.body);
  }

  async readObjectExists(key: string): Promise<boolean> {
    const absolutePath = resolveSafeStoragePath(key);
    try {
      const stat = await fs.stat(absolutePath);
      return stat.isFile();
    } catch {
      return false;
    }
  }

  async deleteObjectOrPrefix(keyOrPrefix: string): Promise<void> {
    const absolutePath = resolveSafeStoragePath(keyOrPrefix);
    await fs.rm(absolutePath, { recursive: true, force: true });
  }
}

const localProvider = new LocalStorageProvider();

export function getStorageProvider(): StorageProvider {
  return localProvider;
}
