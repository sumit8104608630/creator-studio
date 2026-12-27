-- 005_scripts_and_storyboards.sql
-- Phase 3B: Versioned, immutable-on-approval scripts, storyboards, and storyboard_scenes
-- with strict composite user/project ownership foreign keys, one-approved-per-project
-- partial unique indexes, and expanded generation_jobs outbox sweeper coverage for
-- post-approval crash recovery.

-- 1. Extend generation_jobs enqueue sweeper index to cover post-approval resume states
DROP INDEX IF EXISTS idx_generation_jobs_enqueue_sweeper;
CREATE INDEX idx_generation_jobs_enqueue_sweeper
  ON generation_jobs (created_at ASC)
  WHERE enqueue_status IN ('pending', 'failed')
    AND status IN (
      'PENDING',
      'VALIDATING',
      'PROMPTING',
      'STORYBOARDING',
      'GENERATING_VISUALS',
      'GENERATING_AUDIO',
      'RENDERING',
      'QUALITY_CHECK'
    );

-- 2. Scripts (versioned per project; approved versions locked; max one approved per project)
CREATE TABLE scripts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  project_id UUID NOT NULL,
  job_id UUID REFERENCES generation_jobs(id) ON DELETE SET NULL,
  parent_script_id UUID,
  version INTEGER NOT NULL,
  title TEXT NOT NULL,
  hook TEXT NOT NULL,
  body TEXT NOT NULL,
  cta TEXT NOT NULL,
  full_narration TEXT NOT NULL,
  estimated_duration_sec INTEGER NOT NULL,
  word_count INTEGER NOT NULL,
  enhanced_brief JSONB NOT NULL DEFAULT '{}'::jsonb,
  source TEXT NOT NULL DEFAULT 'ai',
  is_approved BOOLEAN NOT NULL DEFAULT FALSE,
  approved_at TIMESTAMPTZ,
  superseded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_scripts_user_id_id UNIQUE (user_id, id),
  CONSTRAINT fk_scripts_project_owner
    FOREIGN KEY (user_id, project_id) REFERENCES projects(user_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_scripts_parent_owner
    FOREIGN KEY (user_id, parent_script_id) REFERENCES scripts(user_id, id) ON DELETE SET NULL (parent_script_id),
  CONSTRAINT uq_scripts_project_version UNIQUE (project_id, version),
  CONSTRAINT chk_scripts_version CHECK (version >= 1),
  CONSTRAINT chk_scripts_source CHECK (source IN ('ai', 'user_edit')),
  CONSTRAINT chk_scripts_title_len CHECK (LENGTH(TRIM(title)) BETWEEN 1 AND 200),
  CONSTRAINT chk_scripts_hook_len CHECK (LENGTH(TRIM(hook)) >= 1),
  CONSTRAINT chk_scripts_body_len CHECK (LENGTH(TRIM(body)) >= 1),
  CONSTRAINT chk_scripts_cta_len CHECK (LENGTH(TRIM(cta)) >= 1),
  CONSTRAINT chk_scripts_narration_len CHECK (LENGTH(TRIM(full_narration)) >= 1),
  CONSTRAINT chk_scripts_duration_bounds CHECK (estimated_duration_sec BETWEEN 15 AND 90),
  CONSTRAINT chk_scripts_word_count CHECK (word_count >= 1),
  CONSTRAINT chk_scripts_approval_state CHECK (
    (is_approved = FALSE) OR (is_approved = TRUE AND approved_at IS NOT NULL AND superseded_at IS NULL)
  )
);

CREATE UNIQUE INDEX idx_scripts_one_approved_per_project
  ON scripts (project_id)
  WHERE is_approved = TRUE;

CREATE INDEX idx_scripts_project_version
  ON scripts (project_id, version DESC);

CREATE TRIGGER trg_scripts_updated_at
  BEFORE UPDATE ON scripts
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- Enforce immutability of locked/approved script versions; allow only:
--   1) approval rotation (is_approved = TRUE -> FALSE with superseded_at = NOW()), OR
--   2) job_id cleared from non-NULL to NULL when its referenced generation_job is deleted.
CREATE OR REPLACE FUNCTION prevent_locked_script_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.is_approved = TRUE OR OLD.superseded_at IS NOT NULL THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.project_id IS DISTINCT FROM OLD.project_id
       OR NEW.parent_script_id IS DISTINCT FROM OLD.parent_script_id
       OR NEW.version IS DISTINCT FROM OLD.version
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.hook IS DISTINCT FROM OLD.hook
       OR NEW.body IS DISTINCT FROM OLD.body
       OR NEW.cta IS DISTINCT FROM OLD.cta
       OR NEW.full_narration IS DISTINCT FROM OLD.full_narration
       OR NEW.estimated_duration_sec IS DISTINCT FROM OLD.estimated_duration_sec
       OR NEW.word_count IS DISTINCT FROM OLD.word_count
       OR NEW.enhanced_brief IS DISTINCT FROM OLD.enhanced_brief
       OR NEW.source IS DISTINCT FROM OLD.source
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN
      RAISE EXCEPTION 'Approved or superseded script versions are immutable; create a new version instead'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.job_id IS DISTINCT FROM OLD.job_id THEN
      IF NOT (
        OLD.job_id IS NOT NULL
        AND NEW.job_id IS NULL
        AND NEW.is_approved IS NOT DISTINCT FROM OLD.is_approved
        AND NEW.superseded_at IS NOT DISTINCT FROM OLD.superseded_at
      ) THEN
        RAISE EXCEPTION 'Locked script job_id may only change from a value to NULL on job deletion'
          USING ERRCODE = '42501';
      END IF;
      RETURN NEW;
    END IF;

    IF OLD.superseded_at IS NOT NULL THEN
      RAISE EXCEPTION 'Superseded script versions cannot be modified or re-approved'
        USING ERRCODE = '42501';
    END IF;

    IF NOT (OLD.is_approved = TRUE AND NEW.is_approved = FALSE AND NEW.superseded_at IS NOT NULL) THEN
      RAISE EXCEPTION 'Approved script versions are locked'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_scripts_immutable_approved
  BEFORE UPDATE ON scripts
  FOR EACH ROW
  EXECUTE FUNCTION prevent_locked_script_mutation();

-- 3. Storyboards (versioned per project; requires script ownership; max one approved per project)
CREATE TABLE storyboards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  project_id UUID NOT NULL,
  script_id UUID NOT NULL,
  job_id UUID REFERENCES generation_jobs(id) ON DELETE SET NULL,
  parent_storyboard_id UUID,
  version INTEGER NOT NULL,
  total_duration_sec INTEGER NOT NULL,
  scene_count INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'ai',
  is_approved BOOLEAN NOT NULL DEFAULT FALSE,
  is_outdated BOOLEAN NOT NULL DEFAULT FALSE,
  outdated_reason TEXT,
  approved_at TIMESTAMPTZ,
  superseded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_storyboards_user_id_id UNIQUE (user_id, id),
  CONSTRAINT fk_storyboards_project_owner
    FOREIGN KEY (user_id, project_id) REFERENCES projects(user_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_storyboards_script_owner
    FOREIGN KEY (user_id, script_id) REFERENCES scripts(user_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_storyboards_parent_owner
    FOREIGN KEY (user_id, parent_storyboard_id) REFERENCES storyboards(user_id, id) ON DELETE SET NULL (parent_storyboard_id),
  CONSTRAINT uq_storyboards_project_version UNIQUE (project_id, version),
  CONSTRAINT chk_storyboards_version CHECK (version >= 1),
  CONSTRAINT chk_storyboards_duration CHECK (total_duration_sec BETWEEN 15 AND 90),
  CONSTRAINT chk_storyboards_scene_count CHECK (scene_count BETWEEN 1 AND 12),
  CONSTRAINT chk_storyboards_source CHECK (source IN ('ai', 'user_edit')),
  CONSTRAINT chk_storyboards_not_approved_and_outdated CHECK (NOT (is_approved = TRUE AND is_outdated = TRUE)),
  CONSTRAINT chk_storyboards_approval_state CHECK (
    (is_approved = FALSE) OR (is_approved = TRUE AND approved_at IS NOT NULL AND superseded_at IS NULL)
  )
);

CREATE UNIQUE INDEX idx_storyboards_one_approved_per_project
  ON storyboards (project_id)
  WHERE is_approved = TRUE;

CREATE INDEX idx_storyboards_project_version
  ON storyboards (project_id, version DESC);

CREATE INDEX idx_storyboards_script_id
  ON storyboards (script_id);

CREATE TRIGGER trg_storyboards_updated_at
  BEFORE UPDATE ON storyboards
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- Enforce approved script prerequisite on storyboard approval + immutability once approved
CREATE OR REPLACE FUNCTION guard_storyboard_lifecycle()
RETURNS TRIGGER AS $$
DECLARE
  script_is_approved BOOLEAN;
  script_project_id UUID;
BEGIN
  IF NEW.is_approved = TRUE THEN
    SELECT is_approved, project_id
    INTO script_is_approved, script_project_id
    FROM scripts
    WHERE id = NEW.script_id AND user_id = NEW.user_id;

    IF script_is_approved IS DISTINCT FROM TRUE OR script_project_id IS DISTINCT FROM NEW.project_id THEN
      RAISE EXCEPTION 'Cannot approve storyboard without an active approved script for the same project'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND (OLD.is_approved = TRUE OR OLD.superseded_at IS NOT NULL) THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.project_id IS DISTINCT FROM OLD.project_id
       OR NEW.script_id IS DISTINCT FROM OLD.script_id
       OR NEW.parent_storyboard_id IS DISTINCT FROM OLD.parent_storyboard_id
       OR NEW.version IS DISTINCT FROM OLD.version
       OR NEW.total_duration_sec IS DISTINCT FROM OLD.total_duration_sec
       OR NEW.scene_count IS DISTINCT FROM OLD.scene_count
       OR NEW.source IS DISTINCT FROM OLD.source
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN
      RAISE EXCEPTION 'Approved or superseded storyboard versions are immutable; create a new version instead'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.job_id IS DISTINCT FROM OLD.job_id THEN
      IF NOT (
        OLD.job_id IS NOT NULL
        AND NEW.job_id IS NULL
        AND NEW.is_approved IS NOT DISTINCT FROM OLD.is_approved
        AND NEW.superseded_at IS NOT DISTINCT FROM OLD.superseded_at
        AND NEW.is_outdated IS NOT DISTINCT FROM OLD.is_outdated
        AND NEW.outdated_reason IS NOT DISTINCT FROM OLD.outdated_reason
      ) THEN
        RAISE EXCEPTION 'Locked storyboard job_id may only change from a value to NULL on job deletion'
          USING ERRCODE = '42501';
      END IF;
      RETURN NEW;
    END IF;

    IF OLD.superseded_at IS NOT NULL THEN
      IF NEW.is_approved = TRUE OR NEW.superseded_at IS DISTINCT FROM OLD.superseded_at THEN
        RAISE EXCEPTION 'Superseded storyboard versions cannot be modified or re-approved'
          USING ERRCODE = '42501';
      END IF;
      IF NOT (NEW.is_outdated = TRUE) THEN
        RAISE EXCEPTION 'Superseded storyboard versions are locked'
          USING ERRCODE = '42501';
      END IF;
    END IF;

    IF OLD.is_approved = TRUE AND NOT (
      NEW.is_approved = FALSE AND (NEW.is_outdated = TRUE OR NEW.superseded_at IS NOT NULL)
    ) THEN
      RAISE EXCEPTION 'Approved storyboard versions are locked'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_storyboards_lifecycle_guard
  BEFORE INSERT OR UPDATE ON storyboards
  FOR EACH ROW
  EXECUTE FUNCTION guard_storyboard_lifecycle();

-- 4. Storyboard Scenes (composite ownership FK to both project and storyboard)
CREATE TABLE storyboard_scenes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  project_id UUID NOT NULL,
  storyboard_id UUID NOT NULL,
  scene_order INTEGER NOT NULL,
  narration_text TEXT NOT NULL,
  visual_prompt TEXT NOT NULL,
  motion_preset TEXT NOT NULL DEFAULT 'zoom_in',
  estimated_duration_sec INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_storyboard_scenes_project_owner
    FOREIGN KEY (user_id, project_id) REFERENCES projects(user_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_storyboard_scenes_board_owner
    FOREIGN KEY (user_id, storyboard_id) REFERENCES storyboards(user_id, id) ON DELETE CASCADE,
  CONSTRAINT uq_storyboard_scenes_order UNIQUE (storyboard_id, scene_order),
  CONSTRAINT chk_storyboard_scenes_order CHECK (scene_order BETWEEN 1 AND 12),
  CONSTRAINT chk_storyboard_scenes_narration_len CHECK (LENGTH(TRIM(narration_text)) >= 1),
  CONSTRAINT chk_storyboard_scenes_visual_len CHECK (LENGTH(TRIM(visual_prompt)) >= 1),
  CONSTRAINT chk_storyboard_scenes_motion CHECK (
    motion_preset IN ('zoom_in', 'zoom_out', 'pan_left', 'pan_right', 'static')
  ),
  CONSTRAINT chk_storyboard_scenes_duration CHECK (estimated_duration_sec BETWEEN 1 AND 90)
);

CREATE INDEX idx_storyboard_scenes_board_order
  ON storyboard_scenes (storyboard_id, scene_order ASC);

CREATE TRIGGER trg_storyboard_scenes_updated_at
  BEFORE UPDATE ON storyboard_scenes
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE OR REPLACE FUNCTION prevent_locked_storyboard_scene_mutation()
RETURNS TRIGGER AS $$
DECLARE
  target_board_id UUID;
  board_approved BOOLEAN;
  board_superseded TIMESTAMPTZ;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.storyboard_id IS DISTINCT FROM OLD.storyboard_id THEN
    RAISE EXCEPTION 'Cannot change storyboard_id on an existing storyboard scene'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'DELETE' THEN
    target_board_id := OLD.storyboard_id;
  ELSE
    target_board_id := NEW.storyboard_id;
  END IF;

  SELECT is_approved, superseded_at
  INTO board_approved, board_superseded
  FROM storyboards
  WHERE id = target_board_id;

  IF board_approved = TRUE OR board_superseded IS NOT NULL THEN
    RAISE EXCEPTION 'Scenes belonging to an approved or superseded storyboard are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_storyboard_scenes_immutable_approved
  BEFORE INSERT OR UPDATE OR DELETE ON storyboard_scenes
  FOR EACH ROW
  EXECUTE FUNCTION prevent_locked_storyboard_scene_mutation();
