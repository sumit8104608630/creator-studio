import {
  getStorageProvider,
  getStorageRoot,
  resolveSafeStoragePath,
  validateRelativeStorageKey,
} from './storageProvider.js';

export {
  getStorageProvider,
  getStorageRoot,
  resolveSafeStoragePath,
  validateRelativeStorageKey,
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
  await getStorageProvider().deleteObjectOrPrefix(relativePath);
}
