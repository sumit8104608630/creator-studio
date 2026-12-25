import fs from 'node:fs/promises';
import {
  buildCloudinaryPublicId,
  getCloudinaryProvider,
  getStorageProvider,
  getStorageRoot,
  resolveSafeStoragePath,
  validateRelativeStorageKey,
  type StoredObjectMetadata,
} from './storageProvider.js';
import type { CloudinaryResourceType } from '@creatiq/shared';

export {
  buildCloudinaryPublicId,
  getCloudinaryProvider,
  getStorageProvider,
  getStorageRoot,
  resolveSafeStoragePath,
  validateRelativeStorageKey,
  type StoredObjectMetadata,
};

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

export async function storeStreamedTempFile(params: {
  filePath: string;
  relativePath: string;
  byteSize: number;
  resourceType: CloudinaryResourceType;
}): Promise<StoredObjectMetadata> {
  const provider = getStorageProvider();
  return provider.uploadFileStream({
    filePath: params.filePath,
    key: params.relativePath,
    byteSize: params.byteSize,
    resourceType: params.resourceType,
  });
}

export async function removeTempUploadFile(filePath: string | undefined): Promise<void> {
  if (!filePath) return;
  await fs.rm(filePath, { force: true }).catch(() => undefined);
}

export async function removeStorageTarget(params: {
  relativePath: string;
  driver?: string | null;
  publicId?: string | null;
  resourceType?: CloudinaryResourceType | null;
  deliveryType?: string | null;
  isPrefix?: boolean;
}): Promise<void> {
  if (params.driver === 'cloudinary') {
    await getCloudinaryProvider().deleteObjectOrPrefix(params.relativePath, {
      publicId: params.publicId ?? null,
      resourceType: params.resourceType ?? null,
      deliveryType: params.deliveryType ?? null,
      isPrefix: params.isPrefix,
    });
    return;
  }

  if (params.driver === 'local') {
    await fs.rm(resolveSafeStoragePath(params.relativePath), { recursive: true, force: true });
    return;
  }

  await getStorageProvider().deleteObjectOrPrefix(params.relativePath, {
    publicId: params.publicId ?? null,
    resourceType: params.resourceType ?? null,
    deliveryType: params.deliveryType ?? null,
    isPrefix: params.isPrefix,
  });
}

export async function writeBufferToSafeStorage(
  relativePath: string,
  buffer: Buffer,
  mimeType = 'application/octet-stream',
): Promise<string> {
  const provider = getStorageProvider();
  await provider.putObject({
    key: relativePath,
    body: buffer,
    contentType: mimeType,
  });
  return provider.driver === 'local'
    ? resolveSafeStoragePath(relativePath)
    : validateRelativeStorageKey(relativePath);
}

export async function removeLocalTarget(relativePath: string): Promise<void> {
  await removeStorageTarget({ relativePath });
}
