-- Migration 004: Cloudinary authenticated storage metadata & outbox deletion support
-- Preserves all composite ownership constraints and existing local rows.

-- 1. Enforce media_assets.provider strictly as the storage backend identifier ('local' | 'cloudinary').
-- Existing legacy rows (NULL or 'user_upload') are normalized to 'local'.
UPDATE media_assets
SET provider = 'local'
WHERE provider IS NULL
   OR provider NOT IN ('local', 'cloudinary');

ALTER TABLE media_assets
  ALTER COLUMN provider SET DEFAULT 'local',
  ALTER COLUMN provider SET NOT NULL;

ALTER TABLE media_assets
  ADD COLUMN IF NOT EXISTS public_id TEXT,
  ADD COLUMN IF NOT EXISTS resource_type TEXT,
  ADD COLUMN IF NOT EXISTS delivery_type TEXT,
  ADD COLUMN IF NOT EXISTS version INTEGER,
  ADD COLUMN IF NOT EXISTS format TEXT,
  ADD COLUMN IF NOT EXISTS duration NUMERIC(10, 3);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_media_assets_provider') THEN
    ALTER TABLE media_assets
      ADD CONSTRAINT chk_media_assets_provider
      CHECK (provider IN ('local', 'cloudinary'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_media_assets_resource_type') THEN
    ALTER TABLE media_assets
      ADD CONSTRAINT chk_media_assets_resource_type
      CHECK (resource_type IS NULL OR resource_type IN ('image', 'video'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_media_assets_delivery_type') THEN
    ALTER TABLE media_assets
      ADD CONSTRAINT chk_media_assets_delivery_type
      CHECK (delivery_type IS NULL OR delivery_type IN ('authenticated'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_media_assets_cloudinary_duration') THEN
    ALTER TABLE media_assets
      ADD CONSTRAINT chk_media_assets_cloudinary_duration
      CHECK (duration IS NULL OR duration >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_media_assets_cloudinary_integrity') THEN
    ALTER TABLE media_assets
      ADD CONSTRAINT chk_media_assets_cloudinary_integrity
      CHECK (
        provider IS DISTINCT FROM 'cloudinary'
        OR (
          public_id IS NOT NULL
          AND LENGTH(TRIM(public_id)) > 0
          AND LEFT(TRIM(public_id), 1) <> '/'
          AND POSITION(CHR(92) IN public_id) = 0
          AND POSITION('..' IN public_id) = 0
          AND POSITION(':' IN public_id) = 0
          AND resource_type IN ('image', 'video')
          AND delivery_type = 'authenticated'
        )
      );
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_media_assets_public_id_unique
  ON media_assets (public_id)
  WHERE public_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_media_assets_user_bytes
  ON media_assets (user_id, byte_size);

-- 2. Extend storage_cleanup_outbox for Cloudinary deletion & require remote metadata when storage_driver = 'cloudinary'.
ALTER TABLE storage_cleanup_outbox
  ADD COLUMN IF NOT EXISTS storage_driver TEXT DEFAULT 'local',
  ADD COLUMN IF NOT EXISTS cloudinary_public_id TEXT,
  ADD COLUMN IF NOT EXISTS resource_type TEXT,
  ADD COLUMN IF NOT EXISTS delivery_type TEXT;

UPDATE storage_cleanup_outbox
SET storage_driver = 'local'
WHERE storage_driver IS NULL;

ALTER TABLE storage_cleanup_outbox
  ALTER COLUMN storage_driver SET DEFAULT 'local',
  ALTER COLUMN storage_driver SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cleanup_storage_driver') THEN
    ALTER TABLE storage_cleanup_outbox
      ADD CONSTRAINT chk_cleanup_storage_driver
      CHECK (storage_driver IN ('local', 'cloudinary'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cleanup_resource_type') THEN
    ALTER TABLE storage_cleanup_outbox
      ADD CONSTRAINT chk_cleanup_resource_type
      CHECK (resource_type IS NULL OR resource_type IN ('image', 'video'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cleanup_delivery_type') THEN
    ALTER TABLE storage_cleanup_outbox
      ADD CONSTRAINT chk_cleanup_delivery_type
      CHECK (delivery_type IS NULL OR delivery_type IN ('authenticated'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cleanup_cloudinary_integrity') THEN
    ALTER TABLE storage_cleanup_outbox
      ADD CONSTRAINT chk_cleanup_cloudinary_integrity
      CHECK (
        storage_driver IS DISTINCT FROM 'cloudinary'
        OR (
          cloudinary_public_id IS NOT NULL
          AND LENGTH(TRIM(cloudinary_public_id)) > 0
          AND LEFT(TRIM(cloudinary_public_id), 1) <> '/'
          AND POSITION(CHR(92) IN cloudinary_public_id) = 0
          AND POSITION('..' IN cloudinary_public_id) = 0
          AND POSITION(':' IN cloudinary_public_id) = 0
          AND resource_type IN ('image', 'video')
          AND delivery_type = 'authenticated'
        )
      );
  END IF;
END
$$;
