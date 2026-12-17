-- 002_auth_and_workspace.sql
-- Phase 2: Multi-user isolated authentication (Argon2id), HTTP-only cookie
-- sessions with CSRF binding, atomic OTP challenge guards with retirement,
-- projects with project_type & aspect-ratio validation, media assets with
-- composite ownership FKs, and claim-and-lease durable storage cleanup outbox.

-- 1. Shared updated_at maintenance trigger
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 2. Users (isolated workspace root)
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_users_email_normalized CHECK (
    email = LOWER(TRIM(email))
    AND LENGTH(email) > 3
    AND POSITION('@' IN email) > 1
  ),
  CONSTRAINT chk_users_password_argon2id CHECK (
    password_hash LIKE '$argon2id$v=19$%'
  )
);

CREATE UNIQUE INDEX idx_users_email_lower ON users (LOWER(email));

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 3. HTTP-only cookie sessions with CSRF binding & revocation
CREATE TABLE user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token_hash TEXT NOT NULL,
  user_agent TEXT,
  ip_address TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_user_sessions_expiry CHECK (expires_at > created_at)
);

CREATE INDEX idx_user_sessions_user_active
  ON user_sessions (user_id, expires_at)
  WHERE revoked_at IS NULL;

-- 4. Projects (video_reel and instagram_image_post)
CREATE TABLE projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_type TEXT NOT NULL DEFAULT 'video_reel',
  title TEXT NOT NULL,
  topic TEXT NOT NULL DEFAULT '',
  context TEXT NOT NULL DEFAULT '',
  duration_preset_sec INTEGER NOT NULL DEFAULT 30,
  aspect_ratio TEXT NOT NULL DEFAULT '9:16',
  visual_style TEXT NOT NULL DEFAULT 'cinematic',
  voice_id TEXT NOT NULL DEFAULT 'rachel',
  language TEXT NOT NULL DEFAULT 'en',
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_projects_user_id_id UNIQUE (user_id, id),
  CONSTRAINT chk_projects_type CHECK (project_type IN ('video_reel', 'instagram_image_post')),
  CONSTRAINT chk_projects_title_len CHECK (LENGTH(TRIM(title)) BETWEEN 1 AND 200),
  CONSTRAINT chk_projects_duration CHECK (duration_preset_sec IN (15, 30, 60, 90)),
  CONSTRAINT chk_projects_aspect_ratio CHECK (aspect_ratio IN ('9:16', '1:1', '16:9', '4:5')),
  CONSTRAINT chk_projects_type_aspect_ratio CHECK (
    (project_type = 'video_reel' AND aspect_ratio IN ('9:16', '1:1', '16:9')) OR
    (project_type = 'instagram_image_post' AND aspect_ratio IN ('1:1', '4:5'))
  ),
  CONSTRAINT chk_projects_visual_style CHECK (visual_style IN ('cinematic', 'photorealistic', 'minimalist', 'illustration', 'editorial')),
  CONSTRAINT chk_projects_language CHECK (language IN ('en')),
  CONSTRAINT chk_projects_status CHECK (status IN ('draft', 'active', 'completed'))
);

CREATE INDEX idx_projects_user_updated ON projects (user_id, updated_at DESC);

CREATE TRIGGER trg_projects_updated_at
  BEFORE UPDATE ON projects
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 5. Media Assets (composite ownership FK & path-traversal CHECK)
-- Limitation: one-project-per-media-asset (1:N); project deletion cascades project-linked assets.
CREATE TABLE media_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id UUID,
  asset_type TEXT NOT NULL,
  original_filename TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL,
  storage_path TEXT NOT NULL UNIQUE,
  byte_size BIGINT NOT NULL,
  width INTEGER,
  height INTEGER,
  duration_ms INTEGER,
  provider TEXT,
  model TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_media_assets_project_owner
    FOREIGN KEY (user_id, project_id) REFERENCES projects(user_id, id) ON DELETE CASCADE,
  CONSTRAINT chk_media_assets_type CHECK (asset_type IN ('scene_image', 'scene_audio', 'social_bg', 'social_composed', 'rendered_video', 'user_upload')),
  CONSTRAINT chk_media_assets_storage_safe CHECK (
    LENGTH(TRIM(storage_path)) > 0
    AND LEFT(TRIM(storage_path), 1) <> '/'
    AND POSITION(CHR(92) IN storage_path) = 0
    AND POSITION('..' IN storage_path) = 0
    AND POSITION(':' IN storage_path) = 0
  ),
  CONSTRAINT chk_media_assets_byte_size CHECK (byte_size >= 0),
  CONSTRAINT chk_media_assets_width CHECK (width IS NULL OR width > 0),
  CONSTRAINT chk_media_assets_height CHECK (height IS NULL OR height > 0),
  CONSTRAINT chk_media_assets_duration CHECK (duration_ms IS NULL OR duration_ms >= 0)
);

CREATE INDEX idx_media_assets_user_created ON media_assets (user_id, created_at DESC);
CREATE INDEX idx_media_assets_user_project ON media_assets (user_id, project_id, asset_type);

-- 6. OTP challenge guards (atomic concurrency, safe retirement & no raw OTP)
CREATE TABLE auth_otp_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  purpose TEXT NOT NULL,
  send_count INTEGER NOT NULL DEFAULT 1,
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verify_attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  retired_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_otp_email_normalized CHECK (
    email = LOWER(TRIM(email))
    AND LENGTH(email) > 3
    AND POSITION('@' IN email) > 1
  ),
  CONSTRAINT chk_otp_purpose CHECK (purpose IN ('register', 'reset_password')),
  CONSTRAINT chk_otp_send_count CHECK (send_count BETWEEN 1 AND 5),
  CONSTRAINT chk_otp_attempts CHECK (
    verify_attempts >= 0
    AND max_attempts >= 1
    AND verify_attempts <= max_attempts
  ),
  CONSTRAINT chk_otp_terminal_exclusive CHECK (
    NOT (consumed_at IS NOT NULL AND retired_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX idx_otp_challenges_active
  ON auth_otp_challenges (LOWER(email), purpose)
  WHERE consumed_at IS NULL AND retired_at IS NULL;

CREATE TRIGGER trg_auth_otp_challenges_updated_at
  BEFORE UPDATE ON auth_otp_challenges
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 7. Durable filesystem cleanup outbox with claim-and-lease & final-attempt reaper
CREATE TABLE storage_cleanup_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cleanup_scope TEXT NOT NULL,
  target_user_id UUID NOT NULL,
  target_project_id UUID,
  target_asset_id UUID,
  relative_path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  locked_by TEXT,
  lease_expires_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_cleanup_scope CHECK (cleanup_scope IN ('account', 'project', 'asset')),
  CONSTRAINT chk_cleanup_path_safe CHECK (
    LENGTH(TRIM(relative_path)) > 0
    AND LEFT(TRIM(relative_path), 1) <> '/'
    AND POSITION(CHR(92) IN relative_path) = 0
    AND POSITION('..' IN relative_path) = 0
    AND POSITION(':' IN relative_path) = 0
  ),
  CONSTRAINT chk_cleanup_status CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  CONSTRAINT chk_cleanup_lease CHECK (
    (status <> 'processing') OR (locked_by IS NOT NULL AND lease_expires_at IS NOT NULL)
  ),
  CONSTRAINT chk_cleanup_attempts CHECK (
    attempts >= 0
    AND max_attempts >= 1
    AND attempts <= max_attempts
  )
);

CREATE INDEX idx_storage_cleanup_claimable
  ON storage_cleanup_outbox (next_retry_at, lease_expires_at)
  WHERE status IN ('pending', 'failed', 'processing');

CREATE INDEX idx_storage_cleanup_user
  ON storage_cleanup_outbox (target_user_id, created_at DESC);

CREATE TRIGGER trg_storage_cleanup_outbox_updated_at
  BEFORE UPDATE ON storage_cleanup_outbox
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
