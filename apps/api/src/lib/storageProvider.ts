import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { v2 as cloudinary, type UploadApiOptions, type UploadApiResponse } from 'cloudinary';
import type { CloudinaryResourceType } from '@creatiq/shared';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';

export interface StoredObjectMetadata {
  driver: 'local' | 'cloudinary';
  relativeKey: string;
  publicId: string | null;
  resourceType: CloudinaryResourceType | null;
  deliveryType: 'authenticated' | null;
  version: number | null;
  format: string | null;
  bytes: number;
  duration: number | null;
  existing?: boolean;
}

export interface StorageProvider {
  readonly driver: 'local' | 'cloudinary';
  putObject(params: {
    key: string;
    body: Buffer;
    contentType: string;
    resourceType?: CloudinaryResourceType;
  }): Promise<StoredObjectMetadata>;
  uploadFileStream(params: {
    filePath: string;
    key: string;
    byteSize: number;
    resourceType: CloudinaryResourceType;
  }): Promise<StoredObjectMetadata>;
  readObjectExists(key: string): Promise<boolean>;
  deleteObjectOrPrefix(
    keyOrPrefix: string,
    options?: {
      publicId?: string | null;
      resourceType?: CloudinaryResourceType | null;
      deliveryType?: string | null;
      isPrefix?: boolean;
    },
  ): Promise<void>;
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

export function buildCloudinaryPublicId(relativeKeyNoExt: string, folderOverride?: string): string {
  const normalizedFolder = validateRelativeStorageKey(
    (folderOverride ?? env.CLOUDINARY_FOLDER).replace(/^\/+|\/+$/g, ''),
  );
  const normalizedKey = validateRelativeStorageKey(relativeKeyNoExt.replace(/^\/+|\/+$/g, ''));
  return `${normalizedFolder}/${normalizedKey}`;
}

export class LocalStorageProvider implements StorageProvider {
  public readonly driver = 'local' as const;

  async putObject(params: {
    key: string;
    body: Buffer;
    contentType: string;
  }): Promise<StoredObjectMetadata> {
    const absolutePath = resolveSafeStoragePath(params.key);
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, params.body);
    return {
      driver: 'local',
      relativeKey: validateRelativeStorageKey(params.key),
      publicId: null,
      resourceType: null,
      deliveryType: null,
      version: null,
      format: null,
      bytes: params.body.byteLength,
      duration: null,
    };
  }

  async uploadFileStream(params: {
    filePath: string;
    key: string;
    byteSize: number;
    resourceType: CloudinaryResourceType;
  }): Promise<StoredObjectMetadata> {
    const absolutePath = resolveSafeStoragePath(params.key);
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await new Promise<void>((resolve, reject) => {
      const readStream = fsSync.createReadStream(params.filePath);
      const writeStream = fsSync.createWriteStream(absolutePath);
      readStream.on('error', reject);
      writeStream.on('error', reject);
      writeStream.on('finish', resolve);
      readStream.pipe(writeStream);
    });

    return {
      driver: 'local',
      relativeKey: validateRelativeStorageKey(params.key),
      publicId: null,
      resourceType: params.resourceType,
      deliveryType: null,
      version: null,
      format: path.extname(params.key).replace(/^\./, '') || null,
      bytes: params.byteSize,
      duration: null,
    };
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

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { http_code?: number; message?: string; error?: { http_code?: number; message?: string } };
  const code = record.http_code ?? record.error?.http_code;
  const msg = (record.message ?? record.error?.message ?? '').toLowerCase();
  return code === 404 || msg.includes('not found') || msg.includes('cannot find folder');
}

function mapUploadResult(
  relativeKey: string,
  result: UploadApiResponse,
  resourceType: CloudinaryResourceType,
  fallbackBytes: number,
): StoredObjectMetadata {
  const extra = result as UploadApiResponse & { duration?: unknown; existing?: unknown };
  const durationVal = typeof extra.duration === 'number' ? Number(extra.duration) : null;

  return {
    driver: 'cloudinary',
    relativeKey,
    publicId: result.public_id,
    resourceType,
    deliveryType: 'authenticated',
    version: typeof result.version === 'number' ? result.version : null,
    format: typeof result.format === 'string' && result.format ? result.format : null,
    bytes: typeof result.bytes === 'number' ? result.bytes : fallbackBytes,
    duration: durationVal,
    existing: Boolean(extra.existing),
  };
}

export class CloudinaryStorageProvider implements StorageProvider {
  public readonly driver = 'cloudinary' as const;
  private configured = false;

  private ensureConfigured(): void {
    if (this.configured) return;
    if (
      !env.CLOUDINARY_CLOUD_NAME.trim() ||
      !env.CLOUDINARY_API_KEY.trim() ||
      !env.CLOUDINARY_API_SECRET.trim() ||
      !env.CLOUDINARY_FOLDER.trim()
    ) {
      throw new AppError(
        500,
        'CLOUDINARY_CONFIG_MISSING',
        'Cloudinary configuration is incomplete',
      );
    }

    cloudinary.config({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
      secure: true,
    });
    this.configured = true;
  }

  private buildUploadOptions(
    publicId: string,
    resourceType: CloudinaryResourceType,
  ): UploadApiOptions {
    return {
      resource_type: resourceType,
      type: 'authenticated',
      public_id: publicId,
      overwrite: false,
      unique_filename: false,
      use_filename: false,
    };
  }

  private streamToCloudinary(
    source: Readable,
    options: UploadApiOptions,
    byteSize: number,
  ): Promise<UploadApiResponse> {
    this.ensureConfigured();
    const useChunked = byteSize > 20 * 1024 * 1024;
    return new Promise<UploadApiResponse>((resolve, reject) => {
      const callback = (error: unknown, result?: UploadApiResponse) => {
        if (error) {
          reject(error);
          return;
        }
        if (!result) {
          reject(new Error('Cloudinary upload returned empty response'));
          return;
        }
        resolve(result);
      };

      const uploadStream = useChunked
        ? cloudinary.uploader.upload_chunked_stream(
            { ...options, chunk_size: 6_000_000 },
            callback,
          )
        : cloudinary.uploader.upload_stream(options, callback);

      source.on('error', reject);
      uploadStream.on('error', reject);
      source.pipe(uploadStream);
    });
  }

  async putObject(params: {
    key: string;
    body: Buffer;
    contentType: string;
    resourceType?: CloudinaryResourceType;
  }): Promise<StoredObjectMetadata> {
    const publicId = buildCloudinaryPublicId(params.key.replace(/\.[^./]+$/, ''));
    const resourceType: CloudinaryResourceType =
      params.resourceType ?? (params.contentType.startsWith('image/') ? 'image' : 'video');
    const result = await this.streamToCloudinary(
      Readable.from(params.body),
      this.buildUploadOptions(publicId, resourceType),
      params.body.byteLength,
    );
    return mapUploadResult(
      validateRelativeStorageKey(params.key),
      result,
      resourceType,
      params.body.byteLength,
    );
  }

  async uploadFileStream(params: {
    filePath: string;
    key: string;
    byteSize: number;
    resourceType: CloudinaryResourceType;
    folderOverride?: string;
  }): Promise<StoredObjectMetadata> {
    const keyNoExt = params.key.replace(/\.[^./]+$/, '');
    const publicId = buildCloudinaryPublicId(keyNoExt, params.folderOverride);
    const readStream = fsSync.createReadStream(params.filePath);
    const result = await this.streamToCloudinary(
      readStream,
      this.buildUploadOptions(publicId, params.resourceType),
      params.byteSize,
    );
    return mapUploadResult(
      validateRelativeStorageKey(params.key),
      result,
      params.resourceType,
      params.byteSize,
    );
  }

  /**
   * Server-side ONLY: generates an authenticated delivery URL for backend proxying.
   * Never expose this URL in API responses or logs.
   */
  private buildServerSignedDeliveryUrl(params: {
    publicId: string;
    resourceType: CloudinaryResourceType;
    version: number | null;
    format: string | null;
  }): string {
    this.ensureConfigured();
    const url = cloudinary.url(params.publicId, {
      resource_type: params.resourceType,
      type: 'authenticated',
      sign_url: true,
      secure: true,
      ...(params.version ? { version: params.version } : {}),
      ...(params.format ? { format: params.format } : {}),
    });

    if (!url || !url.startsWith('https://') || !url.includes('/authenticated/s--')) {
      throw new AppError(502, 'STORAGE_PROXY_ERROR', 'Failed to sign authenticated Cloudinary URL');
    }

    return url;
  }

  async fetchAuthenticatedStream(params: {
    publicId: string;
    resourceType: CloudinaryResourceType;
    version: number | null;
    format: string | null;
    rangeHeader?: string;
  }): Promise<{
    status: number;
    contentType: string | null;
    contentLength: string | null;
    contentRange: string | null;
    acceptRanges: string | null;
    bodyStream: Readable;
  }> {
    const signedUrl = this.buildServerSignedDeliveryUrl(params);
    const upstreamHeaders: Record<string, string> = {};
    if (params.rangeHeader) {
      upstreamHeaders['Range'] = params.rangeHeader;
    }

    const upstream = await fetch(signedUrl, { headers: upstreamHeaders });
    if (upstream.status === 416) {
      const contentRange = upstream.headers.get('content-range');
      throw new AppError(
        416,
        'RANGE_NOT_SATISFIABLE',
        contentRange ? `Requested range not satisfiable (${contentRange})` : 'Range Not Satisfiable',
      );
    }

    if (!upstream.ok && upstream.status !== 206) {
      throw new AppError(
        upstream.status === 404 ? 404 : 502,
        upstream.status === 404 ? 'MEDIA_FILE_MISSING' : 'STORAGE_UPSTREAM_ERROR',
        upstream.status === 404
          ? 'Media asset file is missing from remote storage'
          : `Remote media fetch failed with status ${upstream.status}`,
      );
    }

    if (!upstream.body) {
      throw new AppError(502, 'STORAGE_UPSTREAM_ERROR', 'Remote media response contained no stream body');
    }

    return {
      status: upstream.status,
      contentType: upstream.headers.get('content-type'),
      contentLength: upstream.headers.get('content-length'),
      contentRange: upstream.headers.get('content-range'),
      acceptRanges: upstream.headers.get('accept-ranges'),
      bodyStream: Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]),
    };
  }

  async readObjectExists(key: string): Promise<boolean> {
    this.ensureConfigured();
    const publicId = buildCloudinaryPublicId(key.replace(/\.[^./]+$/, ''));
    for (const resourceType of ['image', 'video'] as const) {
      try {
        await cloudinary.api.resource(publicId, {
          resource_type: resourceType,
          type: 'authenticated',
        });
        return true;
      } catch (err) {
        if (!isNotFoundError(err)) {
          throw err;
        }
      }
    }
    return false;
  }

  async deleteAuthenticatedAsset(params: {
    publicId: string;
    resourceType: CloudinaryResourceType;
  }): Promise<void> {
    this.ensureConfigured();
    const res = (await cloudinary.uploader.destroy(params.publicId, {
      resource_type: params.resourceType,
      type: 'authenticated',
      invalidate: true,
    })) as { result?: string };

    if (res?.result !== 'ok' && res?.result !== 'not found') {
      throw new Error(`Cloudinary destroy failed for ${params.publicId}: ${res?.result ?? 'unknown'}`);
    }
  }

  async deleteAuthenticatedPrefix(
    relativePrefix: string,
    options?: {
      publicIdPrefix?: string | null;
      resourceType?: CloudinaryResourceType | null;
    },
  ): Promise<void> {
    this.ensureConfigured();
    const normalizedPrefix =
      options?.publicIdPrefix ||
      buildCloudinaryPublicId(relativePrefix.replace(/\/+$/, ''));
    const resourceTypes: CloudinaryResourceType[] = options?.resourceType
      ? [options.resourceType]
      : ['image', 'video'];

    for (const resourceType of resourceTypes) {
      try {
        await cloudinary.api.delete_resources_by_prefix(`${normalizedPrefix}/`, {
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
      await cloudinary.api.delete_folder(normalizedPrefix);
    } catch (err) {
      if (!isNotFoundError(err)) {
        throw err;
      }
    }
  }

  async deleteObjectOrPrefix(
    keyOrPrefix: string,
    options?: {
      publicId?: string | null;
      resourceType?: CloudinaryResourceType | null;
      deliveryType?: string | null;
      isPrefix?: boolean;
    },
  ): Promise<void> {
    if (options?.publicId && !options.isPrefix) {
      const resourceTypes: CloudinaryResourceType[] = options.resourceType
        ? [options.resourceType]
        : ['image', 'video'];
      for (const rt of resourceTypes) {
        await this.deleteAuthenticatedAsset({
          publicId: options.publicId,
          resourceType: rt,
        });
      }
      return;
    }

    if (options?.isPrefix) {
      await this.deleteAuthenticatedPrefix(keyOrPrefix, {
        publicIdPrefix: options.publicId ?? null,
        resourceType: options.resourceType ?? null,
      });
      return;
    }

    // Fallback when publicId wasn't captured: remove derived publicId across both resource types.
    const derivedPublicId = buildCloudinaryPublicId(keyOrPrefix.replace(/\.[^./]+$/, ''));
    for (const rt of ['image', 'video'] as const) {
      await this.deleteAuthenticatedAsset({
        publicId: derivedPublicId,
        resourceType: rt,
      });
    }
  }
}

const localProvider = new LocalStorageProvider();
const cloudinaryProvider = new CloudinaryStorageProvider();

export function getStorageProvider(): StorageProvider {
  return env.STORAGE_DRIVER === 'cloudinary' ? cloudinaryProvider : localProvider;
}

export function getCloudinaryProvider(): CloudinaryStorageProvider {
  return cloudinaryProvider;
}
