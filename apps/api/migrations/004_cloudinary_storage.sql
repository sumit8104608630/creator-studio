-- Migration 004: Cloudinary authenticated storage metadata & outbox deletion support
-- Preserves all composite ownership constraints and existing local rows.

ALTER TABLE media_assets
  ADD COLUMN IF NOT EXISTS public_id TEXT,
  ADD COLUMN IF NOT EXISTS resource_type TEXT,
  ADD COLUMN IF NOT EXISTS delivery_type TEXT,
  ADD COLUMN IF NOT EXISTS version INTEGER,
  ADD COLUMN IF NOT EXISTS format TEXT,
  ADD COLUMN IF NOT EXISTS bytes BIGINT,
  ADD COLUMN IF NOT EXISTS duration NUMERIC(10, 3);

DO $$
BEGIN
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

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_media_assets_cloudinary_bytes') THEN
    ALTER TABLE media_assets
      ADD CONSTRAINT chk_media_assets_cloudinary_bytes
      CHECK (bytes IS NULL OR bytes >= 0);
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

ALTER TABLE storage_cleanup_outbox
  ADD COLUMN IF NOT EXISTS storage_driver TEXT,
  ADD COLUMN IF NOT EXISTS cloudinary_public_id TEXT,
  ADD COLUMN IF NOT EXISTS resource_type TEXT,
  ADD COLUMN IF NOT EXISTS delivery_type TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_cleanup_storage_driver') THEN
    ALTER TABLE storage_cleanup_outbox
      ADD CONSTRAINT chk_cleanup_storage_driver
      CHECK (storage_driver IS NULL OR storage_driver IN ('local', 'cloudinary'));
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
END
$$;
