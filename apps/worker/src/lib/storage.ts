import fs from 'node:fs/promises';
import path from 'node:path';
import { v2 as cloudinary } from 'cloudinary';
import type { CloudinaryResourceType } from '@creatiq/shared';
import { env } from '../config/env.js';

let cloudinaryConfigured = false;

function ensureCloudinaryConfigured(): void {
  if (cloudinaryConfigured) return;
  if (
    !env.CLOUDINARY_CLOUD_NAME.trim() ||
    !env.CLOUDINARY_API_KEY.trim() ||
    !env.CLOUDINARY_API_SECRET.trim() ||
    !env.CLOUDINARY_FOLDER.trim()
  ) {
    throw new Error('Cloudinary configuration missing in worker environment');
  }
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  cloudinaryConfigured = true;
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { http_code?: number; message?: string; error?: { http_code?: number; message?: string } };
  const code = record.http_code ?? record.error?.http_code;
  const msg = (record.message ?? record.error?.message ?? '').toLowerCase();
  return code === 404 || msg.includes('not found') || msg.includes('cannot find folder');
}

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

export async function removeLocalTarget(relativePath: string): Promise<void> {
  const absolutePath = resolveSafeStoragePath(relativePath);
  await fs.rm(absolutePath, { recursive: true, force: true });
}

export interface CleanupTargetDescriptor {
  cleanupScope: 'account' | 'project' | 'asset';
  relativePath: string;
  storageDriver?: 'local' | 'cloudinary' | null;
  cloudinaryPublicId?: string | null;
  resourceType?: CloudinaryResourceType | null;
  deliveryType?: string | null;
}

function buildPublicIdFromRelative(relativeKey: string): string {
  const folder = env.CLOUDINARY_FOLDER.replace(/^\/+|\/+$/g, '');
  const cleaned = relativeKey.replace(/^\/+|\/+$/g, '').replace(/\.[^./]+$/, '');
  return `${folder}/${cleaned}`;
}

export async function removeCloudinaryTarget(target: CleanupTargetDescriptor): Promise<void> {
  ensureCloudinaryConfigured();

  const isPrefix = target.cleanupScope === 'account' || target.cleanupScope === 'project';
  if (isPrefix) {
    const folder = env.CLOUDINARY_FOLDER.replace(/^\/+|\/+$/g, '');
    const prefix =
      target.cloudinaryPublicId || `${folder}/${target.relativePath.replace(/^\/+|\/+$/g, '')}`;
    const resourceTypes: CloudinaryResourceType[] = target.resourceType
      ? [target.resourceType]
      : ['image', 'video'];

    for (const resourceType of resourceTypes) {
      try {
        await cloudinary.api.delete_resources_by_prefix(`${prefix}/`, {
          resource_type: resourceType,
          type: 'authenticated',
          invalidate: true,
        });
      } catch (err) {
        if (!isNotFoundError(err)) {
          throw err;
        }
      }
    }
    try {
      await cloudinary.api.delete_folder(prefix);
    } catch (err) {
      if (!isNotFoundError(err)) {
        throw err;
      }
    }
    return;
  }

  const publicId = target.cloudinaryPublicId || buildPublicIdFromRelative(target.relativePath);
  const resourceTypes: CloudinaryResourceType[] = target.resourceType
    ? [target.resourceType]
    : ['image', 'video'];

  for (const resourceType of resourceTypes) {
    const res = (await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType,
      type: 'authenticated',
      invalidate: true,
    })) as { result?: string };
    if (res?.result !== 'ok' && res?.result !== 'not found') {
      throw new Error(`Cloudinary destroy failed for ${publicId}: ${res?.result ?? 'unknown'}`);
    }
  }
}

export async function removeCleanupTarget(target: CleanupTargetDescriptor): Promise<void> {
  const driver = target.storageDriver ?? (target.cloudinaryPublicId ? 'cloudinary' : 'local');
  if (driver === 'cloudinary') {
    await removeCloudinaryTarget(target);
    return;
  }
  await removeLocalTarget(target.relativePath);
}
