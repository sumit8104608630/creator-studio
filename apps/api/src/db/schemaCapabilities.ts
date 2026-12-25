import { query } from './pool.js';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';

let cachedCloudinarySchemaSupport: boolean | null = null;

export function resetSchemaCapabilitiesCache(): void {
  cachedCloudinarySchemaSupport = null;
}

/**
 * Checks once per process whether migration 004_cloudinary_storage.sql columns exist.
 * When STORAGE_DRIVER=cloudinary, missing 004 columns fail explicitly with MIGRATION_004_REQUIRED.
 */
export async function hasCloudinarySchemaColumns(): Promise<boolean> {
  if (cachedCloudinarySchemaSupport !== null) {
    return cachedCloudinarySchemaSupport;
  }

  const res = await query<{ cnt: string }>(
    `
    SELECT COUNT(*)::text AS cnt
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND (
        (table_name = 'media_assets' AND column_name IN ('public_id', 'resource_type', 'delivery_type', 'version', 'format', 'bytes', 'duration'))
        OR (table_name = 'storage_cleanup_outbox' AND column_name IN ('storage_driver', 'cloudinary_public_id', 'resource_type', 'delivery_type'))
      )
    `,
  );

  const count = Number.parseInt(res.rows[0]?.cnt ?? '0', 10);
  cachedCloudinarySchemaSupport = count === 11;
  return cachedCloudinarySchemaSupport;
}

export async function assertCloudinarySchemaIfEnabled(): Promise<boolean> {
  const supported = await hasCloudinarySchemaColumns();
  if (!supported && env.STORAGE_DRIVER === 'cloudinary') {
    throw new AppError(
      500,
      'MIGRATION_004_REQUIRED',
      'Database migration 004_cloudinary_storage.sql must be applied when STORAGE_DRIVER=cloudinary',
    );
  }
  return supported;
}
