-- 003_jobs_stages_and_usage.sql
-- Phase 3A: Durable generation jobs with idempotency & enqueue outbox tracking,
-- stage-level execution state (including 'unknown' timeouts), and daily usage
-- cost ledger with atomic max-reserve / actual-settle and Asia/Kolkata day buckets.
-- (Scripts and storyboards intentionally deferred to 004 in Phase 3B.)

-- 1. Generation Jobs (composite ownership + idempotency + durable enqueue state)
CREATE TABLE generation_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id UUID NOT NULL,
  job_type TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  current_stage TEXT NOT NULL DEFAULT 'P1',
  status TEXT NOT NULL DEFAULT 'PENDING',
  enqueue_status TEXT NOT NULL DEFAULT 'pending',
  enqueue_attempts INTEGER NOT NULL DEFAULT 0,
  enqueued_at TIMESTAMPTZ,
  bullmq_job_id TEXT,
  error_code TEXT,
  error_message TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_generation_jobs_user_id_id UNIQUE (user_id, id),
  CONSTRAINT fk_generation_jobs_project_owner
    FOREIGN KEY (user_id, project_id) REFERENCES projects(user_id, id) ON DELETE CASCADE,
  CONSTRAINT chk_generation_jobs_type CHECK (
    job_type IN ('video_generation', 'social_post_generation', 'fake_test')
  ),
  CONSTRAINT chk_generation_jobs_idempotency_len CHECK (
    LENGTH(TRIM(idempotency_key)) BETWEEN 8 AND 128
  ),
  CONSTRAINT chk_generation_jobs_stage CHECK (
    current_stage IN ('P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P8', 'P9', 'P10', 'P11')
  ),
  CONSTRAINT chk_generation_jobs_status CHECK (
    status IN (
      'PENDING',
      'VALIDATING',
      'PROMPTING',
      'AWAITING_SCRIPT_APPROVAL',
      'STORYBOARDING',
      'AWAITING_STORYBOARD_APPROVAL',
      'GENERATING_VISUALS',
      'GENERATING_AUDIO',
      'RENDERING',
      'QUALITY_CHECK',
      'COMPLETED',
      'FAILED',
      'UNKNOWN',
      'CANCELLED'
    )
  ),
  CONSTRAINT chk_generation_jobs_enqueue_status CHECK (
    enqueue_status IN ('pending', 'enqueued', 'failed')
  ),
  CONSTRAINT chk_generation_jobs_enqueue_attempts CHECK (enqueue_attempts >= 0)
);

CREATE UNIQUE INDEX idx_generation_jobs_idempotency
  ON generation_jobs (user_id, project_id, job_type, idempotency_key);

CREATE INDEX idx_generation_jobs_enqueue_sweeper
  ON generation_jobs (created_at ASC)
  WHERE enqueue_status IN ('pending', 'failed')
    AND status IN ('PENDING', 'VALIDATING');

CREATE INDEX idx_generation_jobs_user_created
  ON generation_jobs (user_id, created_at DESC);

CREATE TRIGGER trg_generation_jobs_updated_at
  BEFORE UPDATE ON generation_jobs
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 2. Job Stages (stage-level persistence & crash/timeout auditability)
CREATE TABLE job_stages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL,
  user_id UUID NOT NULL,
  stage_code TEXT NOT NULL,
  attempt_number INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending',
  provider TEXT,
  model TEXT,
  input_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  output_payload JSONB,
  error_code TEXT,
  error_message TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_job_stages_job_owner
    FOREIGN KEY (user_id, job_id) REFERENCES generation_jobs(user_id, id) ON DELETE CASCADE,
  CONSTRAINT uq_job_stages_attempt UNIQUE (job_id, stage_code, attempt_number),
  CONSTRAINT chk_job_stages_code CHECK (
    stage_code IN ('P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P8', 'P9', 'P10', 'P11')
  ),
  CONSTRAINT chk_job_stages_attempt CHECK (attempt_number >= 1),
  CONSTRAINT chk_job_stages_status CHECK (
    status IN ('pending', 'running', 'completed', 'failed', 'unknown', 'skipped')
  )
);

CREATE INDEX idx_job_stages_job_stage
  ON job_stages (job_id, stage_code, attempt_number DESC);

CREATE TRIGGER trg_job_stages_updated_at
  BEFORE UPDATE ON job_stages
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 3. Usage Records (Asia/Kolkata daily spend ledger with reserve-max / settle-actual)
CREATE TABLE usage_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  job_id UUID REFERENCES generation_jobs(id) ON DELETE SET NULL,
  job_stage_id UUID REFERENCES job_stages(id) ON DELETE SET NULL,
  usage_date_ist DATE NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Kolkata')::date),
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  operation TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'reserved',
  reserved_cost_usd NUMERIC(12, 6) NOT NULL,
  actual_cost_usd NUMERIC(12, 6),
  effective_cost_usd NUMERIC(12, 6) GENERATED ALWAYS AS (
    CASE
      WHEN status = 'released' THEN 0::numeric(12, 6)
      WHEN status = 'settled' THEN COALESCE(actual_cost_usd, reserved_cost_usd)
      ELSE reserved_cost_usd
    END
  ) STORED,
  input_tokens INTEGER,
  output_tokens INTEGER,
  audio_chars INTEGER,
  settled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_usage_records_status CHECK (
    status IN ('reserved', 'settled', 'released', 'unknown')
  ),
  CONSTRAINT chk_usage_records_reserved_cost CHECK (reserved_cost_usd >= 0),
  CONSTRAINT chk_usage_records_actual_cost CHECK (
    actual_cost_usd IS NULL OR actual_cost_usd >= 0
  ),
  CONSTRAINT chk_usage_records_tokens CHECK (
    (input_tokens IS NULL OR input_tokens >= 0)
    AND (output_tokens IS NULL OR output_tokens >= 0)
    AND (audio_chars IS NULL OR audio_chars >= 0)
  )
);

CREATE INDEX idx_usage_records_user_day
  ON usage_records (user_id, usage_date_ist)
  WHERE user_id IS NOT NULL AND status <> 'released';

CREATE INDEX idx_usage_records_global_day
  ON usage_records (usage_date_ist)
  WHERE status <> 'released';

CREATE TRIGGER trg_usage_records_updated_at
  BEFORE UPDATE ON usage_records
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
