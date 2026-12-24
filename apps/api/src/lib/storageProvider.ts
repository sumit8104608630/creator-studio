import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';

export interface StorageProvider {
  readonly driver: 'local' | 'r2';
  putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void>;
  readObjectExists(key: string): Promise<boolean>;
  getSignedReadUrl(params: {
    key: string;
    contentType: string;
    disposition: 'inline' | 'attachment';
    filename?: string;
    ttlSec?: number;
  }): Promise<{ url: string; expiresInSec: number } | null>;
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

function sanitizeHeaderFilename(name: string): string {
  return name.replace(/["\\\r\n]/g, '_');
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

  async getSignedReadUrl(): Promise<null> {
    // Local provider streams directly through authenticated API routes instead of generating external signed URLs.
    return null;
  }

  async deleteObjectOrPrefix(keyOrPrefix: string): Promise<void> {
    const absolutePath = resolveSafeStoragePath(keyOrPrefix);
    await fs.rm(absolutePath, { recursive: true, force: true });
  }
}

export interface R2StorageConfig {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  endpoint?: string;
  defaultSignedUrlTtlSec: number;
}

export class R2StorageProvider implements StorageProvider {
  public readonly driver = 'r2' as const;
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly defaultTtlSec: number;

  constructor(config: R2StorageConfig) {
    const endpoint =
      config.endpoint?.trim() || `https://${config.accountId.trim()}.r2.cloudflarestorage.com`;
    this.bucket = config.bucketName.trim();
    this.defaultTtlSec = Math.min(Math.max(config.defaultSignedUrlTtlSec, 30), 900);
    this.client = new S3Client({
      region: 'auto',
      endpoint,
      credentials: {
        accessKeyId: config.accessKeyId.trim(),
        secretAccessKey: config.secretAccessKey.trim(),
      },
    });
  }

  async putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void> {
    const safeKey = validateRelativeStorageKey(params.key);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
        Body: params.body,
        ContentType: params.contentType,
      }),
    );
  }

  async readObjectExists(key: string): Promise<boolean> {
    const safeKey = validateRelativeStorageKey(key);
    try {
      await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: safeKey,
        }),
      );
      return true;
    } catch {
      return false;
    }
  }

  async getSignedReadUrl(params: {
    key: string;
    contentType: string;
    disposition: 'inline' | 'attachment';
    filename?: string;
    ttlSec?: number;
  }): Promise<{ url: string; expiresInSec: number }> {
    const safeKey = validateRelativeStorageKey(params.key);
    const expiresInSec = Math.min(
      Math.max(params.ttlSec ?? this.defaultTtlSec, 30),
      900,
    );
    const safeName = params.filename ? sanitizeHeaderFilename(params.filename) : undefined;
    const responseDisposition =
      params.disposition === 'attachment' && safeName
        ? `attachment; filename="${safeName}"`
        : params.disposition;

    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: safeKey,
      ResponseContentType: params.contentType,
      ResponseContentDisposition: responseDisposition,
    });

    const url = await getSignedUrl(this.client, command, { expiresIn: expiresInSec });
    return { url, expiresInSec };
  }

  async deleteObjectOrPrefix(keyOrPrefix: string): Promise<void> {
    const safeKey = validateRelativeStorageKey(keyOrPrefix);

    // Direct single-key delete (idempotent in S3/R2 even if missing)
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
      }),
    );

    // Prefix sweep for folder/project/account scopes (users/<userId> or users/<userId>/projects/<projectId>)
    const prefix = safeKey.endsWith('/') ? safeKey : `${safeKey}/`;
    let continuationToken: string | undefined;

    do {
      const listed = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
      );

      const objects = (listed.Contents ?? [])
        .map((obj) => obj.Key)
        .filter((k): k is string => Boolean(k))
        .map((k) => ({ Key: k }));

      if (objects.length > 0) {
        await this.client.send(
          new DeleteObjectsCommand({
            Bucket: this.bucket,
            Delete: { Objects: objects, Quiet: true },
          }),
        );
      }

      continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
    } while (continuationToken);
  }
}

let cachedProvider: StorageProvider | null = null;
let cachedSignature = '';

export function getStorageProvider(): StorageProvider {
  const sig = `${env.STORAGE_DRIVER}:${env.STORAGE_ROOT}:${env.R2_ACCOUNT_ID}:${env.R2_BUCKET_NAME}:${env.R2_ENDPOINT}:${env.R2_SIGNED_URL_TTL_SEC}`;
  if (cachedProvider && cachedSignature === sig) {
    return cachedProvider;
  }

  if (env.STORAGE_DRIVER === 'r2') {
    cachedProvider = new R2StorageProvider({
      accountId: env.R2_ACCOUNT_ID,
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      bucketName: env.R2_BUCKET_NAME,
      endpoint: env.R2_ENDPOINT || undefined,
      defaultSignedUrlTtlSec: env.R2_SIGNED_URL_TTL_SEC,
    });
  } else {
    cachedProvider = new LocalStorageProvider();
  }

  cachedSignature = sig;
  return cachedProvider;
}
