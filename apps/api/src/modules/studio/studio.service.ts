import crypto from 'node:crypto';
import {
  countWords,
  enhancedBriefSchema,
  estimateMaxTextStageCostUsd,
  getDurationToleranceBounds,
  validateScriptFitsDuration,
  validateStoryboardFitsDuration,
  type DurationPresetSec,
  type EditScriptInput,
  type EditStoryboardInput,
  type EnhancedBriefDto,
  type GenerationJobDto,
  type MotionPreset,
  type ProjectStudioStateDto,
  type ScriptDto,
  type StoryboardDto,
  type StoryboardSceneDto,
  type StudioBudgetStatusDto,
  type StudioJobSummaryDto,
  type VersionSource,
} from '@creatiq/shared';
import { env } from '../../config/env.js';
import { query, withTransaction } from '../../db/pool.js';
import { logger } from '../../lib/logger.js';
import { AppError } from '../../middleware/errorHandler.js';
import { getQueueForJobType } from '../../queue/redis.js';
import { mapJobRowToDto, type GenerationJobRow } from '../jobs/jobs.service.js';
import {
  assertAiGenerationEnabled,
  getDailyBudgetSummary,
} from '../usage/budget.service.js';

interface ProjectBriefRow {
  id: string;
  user_id: string;
  project_type: string;
  title: string;
  topic: string;
  context: string;
  duration_preset_sec: DurationPresetSec;
}

interface ScriptRow {
  id: string;
  user_id: string;
  project_id: string;
  job_id: string | null;
  parent_script_id: string | null;
  version: number;
  title: string;
  hook: string;
  body: string;
  cta: string;
  full_narration: string;
  estimated_duration_sec: number;
  word_count: number;
  enhanced_brief: Record<string, unknown> | null;
  source: VersionSource;
  is_approved: boolean;
  approved_at: Date | string | null;
  superseded_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface StoryboardRow {
  id: string;
  user_id: string;
  project_id: string;
  script_id: string;
  job_id: string | null;
  parent_storyboard_id: string | null;
  version: number;
  total_duration_sec: number;
  scene_count: number;
  source: VersionSource;
  is_approved: boolean;
  is_outdated: boolean;
  outdated_reason: string | null;
  approved_at: Date | string | null;
  superseded_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface StoryboardSceneRow {
  id: string;
  user_id: string;
  project_id: string;
  storyboard_id: string;
  scene_order: number;
  narration_text: string;
  visual_prompt: string;
  motion_preset: MotionPreset;
  estimated_duration_sec: number;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(val: Date | string): string {
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function toNullableIso(val: Date | string | null): string | null {
  if (!val) return null;
  return toIso(val);
}

function mapScriptRow(row: ScriptRow): ScriptDto {
  const parsedBrief = enhancedBriefSchema.safeParse(row.enhanced_brief);
  return {
    id: row.id,
    userId: row.user_id,
    projectId: row.project_id,
    jobId: row.job_id,
    parentScriptId: row.parent_script_id,
    version: row.version,
    title: row.title,
    hook: row.hook,
    body: row.body,
    cta: row.cta,
    fullNarration: row.full_narration,
    estimatedDurationSec: row.estimated_duration_sec,
    wordCount: row.word_count,
    enhancedBrief: parsedBrief.success ? parsedBrief.data : null,
    source: row.source,
    isApproved: row.is_approved,
    approvedAt: toNullableIso(row.approved_at),
    supersededAt: toNullableIso(row.superseded_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapSceneRow(row: StoryboardSceneRow): StoryboardSceneDto {
  return {
    id: row.id,
    userId: row.user_id,
    projectId: row.project_id,
    storyboardId: row.storyboard_id,
    sceneOrder: row.scene_order,
    narrationText: row.narration_text,
    visualPrompt: row.visual_prompt,
    motionPreset: row.motion_preset,
    estimatedDurationSec: row.estimated_duration_sec,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapStoryboardRow(row: StoryboardRow, scenes: StoryboardSceneDto[]): StoryboardDto {
  return {
    id: row.id,
    userId: row.user_id,
    projectId: row.project_id,
    scriptId: row.script_id,
    jobId: row.job_id,
    parentStoryboardId: row.parent_storyboard_id,
    version: row.version,
    totalDurationSec: row.total_duration_sec,
    sceneCount: row.scene_count,
    source: row.source,
    isApproved: row.is_approved,
    isOutdated: row.is_outdated,
    outdatedReason: row.outdated_reason,
    approvedAt: toNullableIso(row.approved_at),
    supersededAt: toNullableIso(row.superseded_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    scenes,
  };
}

function mapJobSummary(row: GenerationJobRow): StudioJobSummaryDto {
  return {
    id: row.id,
    jobType: row.job_type,
    currentStage: row.current_stage,
    status: row.status,
    enqueueStatus: row.enqueue_status,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

const SCRIPT_COLUMNS = `
  id, user_id, project_id, job_id, parent_script_id, version, title, hook, body, cta,
  full_narration, estimated_duration_sec, word_count, enhanced_brief, source,
  is_approved, approved_at, superseded_at, created_at, updated_at
`;

const STORYBOARD_COLUMNS = `
  id, user_id, project_id, script_id, job_id, parent_storyboard_id, version,
  total_duration_sec, scene_count, source, is_approved, is_outdated, outdated_reason,
  approved_at, superseded_at, created_at, updated_at
`;

const JOB_COLUMNS = `
  id, user_id, project_id, job_type, idempotency_key, request_payload,
  current_stage, status, enqueue_status, enqueue_attempts, enqueued_at,
  bullmq_job_id, error_code, error_message, started_at, completed_at,
  created_at, updated_at
`;

async function loadOwnedProjectOrThrow(userId: string, projectId: string): Promise<ProjectBriefRow> {
  const res = await query<ProjectBriefRow>(
    `
    SELECT id, user_id, project_type, title, topic, context, duration_preset_sec
    FROM projects
    WHERE id = $1 AND user_id = $2
    LIMIT 1
    `,
    [projectId, userId],
  );
  const project = res.rows[0];
  if (!project) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }
  return project;
}

async function assertDailyBudgetPreflight(userId: string, minStageCount = 1): Promise<void> {
  assertAiGenerationEnabled();
  const minNeeded = estimateMaxTextStageCostUsd(env.GEMINI_TEXT_MODEL) * minStageCount;
  const summary = await getDailyBudgetSummary(userId);
  if (summary.userRemainingUsd < minNeeded) {
    throw new AppError(
      429,
      'USER_DAILY_BUDGET_EXCEEDED',
      `Daily per-user spend cap ($${summary.userCapUsd.toFixed(2)}) reached for ${summary.usageDateIst}`,
    );
  }
  if (summary.globalRemainingUsd < minNeeded) {
    throw new AppError(
      429,
      'GLOBAL_DAILY_BUDGET_EXCEEDED',
      `Daily global spend cap ($${summary.globalCapUsd.toFixed(2)}) reached for ${summary.usageDateIst}`,
    );
  }
}

async function enqueueStudioJobWithRecovery(
  jobRow: GenerationJobRow,
  stageAttempt = 1,
  options?: {
    simulatePreEnqueueCrash?: boolean;
    enqueueFn?: (job: GenerationJobDto) => Promise<string>;
  },
): Promise<GenerationJobDto> {
  let jobDto = mapJobRowToDto(jobRow);

  if (options?.simulatePreEnqueueCrash) {
    return jobDto;
  }

  if (jobDto.enqueueStatus !== 'enqueued') {
    const bullId = `${jobDto.id}__${jobDto.currentStage}__a${stageAttempt}`;
    try {
      const resolvedBullId = options?.enqueueFn
        ? await options.enqueueFn(jobDto)
        : String(
            (
              await getQueueForJobType(jobDto.jobType).add(
                jobDto.jobType,
                {
                  jobId: jobDto.id,
                  userId: jobDto.userId,
                  projectId: jobDto.projectId,
                  resumeStage: jobDto.currentStage,
                },
                {
                  jobId: bullId,
                  attempts: 1,
                  removeOnComplete: 100,
                  removeOnFail: 200,
                },
              )
            ).id ?? bullId,
          );

      const updated = await query<GenerationJobRow>(
        `
        UPDATE generation_jobs
        SET enqueue_status = 'enqueued',
            enqueue_attempts = enqueue_attempts + 1,
            enqueued_at = COALESCE(enqueued_at, NOW()),
            bullmq_job_id = $2
        WHERE id = $1
        RETURNING ${JOB_COLUMNS}
        `,
        [jobDto.id, resolvedBullId],
      );
      if (updated.rows[0]) {
        jobDto = mapJobRowToDto(updated.rows[0]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn('Failed to enqueue studio job after DB commit; sweeper will recover', {
        jobId: jobDto.id,
        error: msg,
      });
      const marked = await query<GenerationJobRow>(
        `
        UPDATE generation_jobs
        SET enqueue_status = 'failed',
            enqueue_attempts = enqueue_attempts + 1,
            error_code = 'ENQUEUE_PENDING_RECOVERY',
            error_message = $2
        WHERE id = $1
        RETURNING ${JOB_COLUMNS}
        `,
        [jobDto.id, msg.slice(0, 500)],
      );
      if (marked.rows[0]) {
        jobDto = mapJobRowToDto(marked.rows[0]);
      }
    }
  }

  return jobDto;
}

export async function getProjectStudioState(
  userId: string,
  projectId: string,
): Promise<ProjectStudioStateDto> {
  const project = await loadOwnedProjectOrThrow(userId, projectId);

  const [scriptsRes, boardsRes, scenesRes, jobsRes, p2StageRes, budgetRaw] = await Promise.all([
    query<ScriptRow>(
      `SELECT ${SCRIPT_COLUMNS} FROM scripts WHERE user_id = $1 AND project_id = $2 ORDER BY version DESC`,
      [userId, projectId],
    ),
    query<StoryboardRow>(
      `SELECT ${STORYBOARD_COLUMNS} FROM storyboards WHERE user_id = $1 AND project_id = $2 ORDER BY version DESC`,
      [userId, projectId],
    ),
    query<StoryboardSceneRow>(
      `
      SELECT id, user_id, project_id, storyboard_id, scene_order, narration_text,
             visual_prompt, motion_preset, estimated_duration_sec, created_at, updated_at
      FROM storyboard_scenes
      WHERE user_id = $1 AND project_id = $2
      ORDER BY storyboard_id, scene_order ASC
      `,
      [userId, projectId],
    ),
    query<GenerationJobRow>(
      `
      SELECT ${JOB_COLUMNS}
      FROM generation_jobs
      WHERE user_id = $1 AND project_id = $2 AND job_type = 'video_generation'
      ORDER BY updated_at DESC, created_at DESC
      LIMIT 1
      `,
      [userId, projectId],
    ),
    query<{ output_payload: Record<string, unknown> | null }>(
      `
      SELECT s.output_payload
      FROM job_stages s
      JOIN generation_jobs j ON j.id = s.job_id AND j.user_id = s.user_id
      WHERE s.user_id = $1
        AND j.project_id = $2
        AND s.stage_code = 'P2'
        AND s.status = 'completed'
        AND s.output_payload IS NOT NULL
      ORDER BY s.completed_at DESC
      LIMIT 1
      `,
      [userId, projectId],
    ),
    getDailyBudgetSummary(userId),
  ]);

  const scenesByBoard = new Map<string, StoryboardSceneDto[]>();
  for (const row of scenesRes.rows) {
    const list = scenesByBoard.get(row.storyboard_id) ?? [];
    list.push(mapSceneRow(row));
    scenesByBoard.set(row.storyboard_id, list);
  }

  const scripts = scriptsRes.rows.map(mapScriptRow);
  const storyboards = boardsRes.rows.map((b) =>
    mapStoryboardRow(b, scenesByBoard.get(b.id) ?? []),
  );

  const stageBriefParsed = enhancedBriefSchema.safeParse(p2StageRes.rows[0]?.output_payload);
  const latestEnhancedBrief: EnhancedBriefDto | null =
    stageBriefParsed.success
      ? stageBriefParsed.data
      : (scripts[0]?.enhancedBrief ?? null);

  const scriptAiCount = scriptsRes.rows.filter((s) => s.source === 'ai').length;
  const storyboardAiCount = boardsRes.rows.filter((b) => b.source === 'ai').length;

  const budget: StudioBudgetStatusDto = {
    aiGenerationEnabled: budgetRaw.aiGenerationEnabled,
    textProvider: env.AI_TEXT_PROVIDER,
    textModel: env.GEMINI_TEXT_MODEL,
    timezone: budgetRaw.timezone,
    usageDateIst: budgetRaw.usageDateIst,
    nextResetAt: budgetRaw.nextResetAt,
    userCapUsd: budgetRaw.userCapUsd,
    userSpentUsd: budgetRaw.userSpentUsd,
    userRemainingUsd: budgetRaw.userRemainingUsd,
    globalCapUsd: budgetRaw.globalCapUsd,
    globalSpentUsd: budgetRaw.globalSpentUsd,
    globalRemainingUsd: budgetRaw.globalRemainingUsd,
  };

  return {
    projectId: project.id,
    scripts,
    storyboards,
    latestEnhancedBrief,
    latestJob: jobsRes.rows[0] ? mapJobSummary(jobsRes.rows[0]) : null,
    regenerationLimits: {
      scriptGenerationsUsed: scriptAiCount,
      scriptGenerationsMax: env.MAX_SCRIPT_REGENS,
      storyboardGenerationsUsed: storyboardAiCount,
      storyboardGenerationsMax: env.MAX_STORYBOARD_REGENS,
    },
    budget,
    durationBounds: getDurationToleranceBounds(project.duration_preset_sec),
  };
}

export async function triggerGenerateScriptJob(
  userId: string,
  projectId: string,
  idempotencyKey: string,
  options?: {
    testScenario?: string;
    simulatePreEnqueueCrash?: boolean;
    enqueueFn?: (job: GenerationJobDto) => Promise<string>;
  },
): Promise<{ job: GenerationJobDto; deduplicated: boolean }> {
  await assertDailyBudgetPreflight(userId, 1);

  const requestPayload: Record<string, unknown> = {
    phase: 'script',
    ...(options?.testScenario && env.AI_TEXT_PROVIDER === 'fake' && env.NODE_ENV !== 'production'
      ? { __testScenario: options.testScenario }
      : {}),
  };

  const committed = await withTransaction(async (client) => {
    const projRes = await client.query<ProjectBriefRow>(
      `SELECT id, user_id, project_type, title, topic, context, duration_preset_sec FROM projects WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [projectId, userId],
    );
    const project = projRes.rows[0];
    if (!project) {
      throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
    }
    if (project.project_type !== 'video_reel') {
      throw new AppError(
        400,
        'PROJECT_TYPE_UNSUPPORTED',
        'Script & storyboard generation is only supported on video_reel projects',
      );
    }

    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `creatiq_studio_script_req:${projectId}`,
    ]);

    const existingRes = await client.query<GenerationJobRow>(
      `
      SELECT ${JOB_COLUMNS}
      FROM generation_jobs
      WHERE user_id = $1 AND project_id = $2 AND job_type = 'video_generation' AND idempotency_key = $3
      LIMIT 1
      `,
      [userId, projectId, idempotencyKey],
    );
    if (existingRes.rows[0]) {
      return { row: existingRes.rows[0], deduplicated: true };
    }

    const aiCountRes = await client.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM scripts WHERE project_id = $1 AND source = 'ai'`,
      [projectId],
    );
    const inFlightRes = await client.query<{ total: number }>(
      `
      SELECT COUNT(*)::int AS total
      FROM generation_jobs
      WHERE project_id = $1
        AND job_type = 'video_generation'
        AND status IN ('PENDING', 'VALIDATING', 'PROMPTING')
      `,
      [projectId],
    );
    const usedCount = (aiCountRes.rows[0]?.total ?? 0) + (inFlightRes.rows[0]?.total ?? 0);
    if (usedCount >= env.MAX_SCRIPT_REGENS) {
      throw new AppError(
        429,
        'SCRIPT_REGEN_LIMIT_REACHED',
        `Project script generation limit (${env.MAX_SCRIPT_REGENS}) reached.`,
      );
    }

    const insertedRes = await client.query<GenerationJobRow>(
      `
      INSERT INTO generation_jobs (
        user_id, project_id, job_type, idempotency_key, request_payload,
        current_stage, status, enqueue_status
      )
      VALUES ($1, $2, 'video_generation', $3, $4::jsonb, 'P2', 'PENDING', 'pending')
      RETURNING ${JOB_COLUMNS}
      `,
      [userId, projectId, idempotencyKey, JSON.stringify(requestPayload)],
    );

    const createdRow = insertedRes.rows[0]!;
    await client.query(
      `
      INSERT INTO job_stages (job_id, user_id, stage_code, attempt_number, status, input_payload)
      VALUES ($1, $2, 'P2', 1, 'pending', $3::jsonb)
      `,
      [createdRow.id, userId, JSON.stringify({ title: project.title, durationPresetSec: project.duration_preset_sec })],
    );

    return { row: createdRow, deduplicated: false };
  });

  const jobDto = await enqueueStudioJobWithRecovery(committed.row, 1, options);
  return { job: jobDto, deduplicated: committed.deduplicated };
}

export async function createEditedScriptVersion(
  userId: string,
  projectId: string,
  sourceScriptId: string,
  input: EditScriptInput,
): Promise<ScriptDto> {
  return withTransaction(async (client) => {
    const projRes = await client.query<ProjectBriefRow>(
      `SELECT id, user_id, project_type, title, topic, context, duration_preset_sec FROM projects WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [projectId, userId],
    );
    const project = projRes.rows[0];
    if (!project) {
      throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
    }

    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `creatiq_project_scripts:${projectId}`,
    ]);

    const sourceRes = await client.query<ScriptRow>(
      `SELECT ${SCRIPT_COLUMNS} FROM scripts WHERE id = $1 AND user_id = $2 AND project_id = $3 LIMIT 1`,
      [sourceScriptId, userId, projectId],
    );
    const parent = sourceRes.rows[0];
    if (!parent) {
      throw new AppError(404, 'SCRIPT_NOT_FOUND', 'Script not found');
    }

    const fit = validateScriptFitsDuration(
      input.estimatedDurationSec,
      input.fullNarration,
      project.duration_preset_sec,
    );
    if (!fit.ok) {
      throw new AppError(400, 'SCRIPT_DURATION_MISMATCH', fit.message);
    }

    const maxVerRes = await client.query<{ max_ver: number }>(
      `SELECT COALESCE(MAX(version), 0)::int AS max_ver FROM scripts WHERE project_id = $1`,
      [projectId],
    );
    const nextVersion = (maxVerRes.rows[0]?.max_ver ?? 0) + 1;

    const inserted = await client.query<ScriptRow>(
      `
      INSERT INTO scripts (
        user_id, project_id, job_id, parent_script_id, version,
        title, hook, body, cta, full_narration, estimated_duration_sec, word_count,
        enhanced_brief, source, is_approved
      )
      VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, 'user_edit', FALSE)
      RETURNING ${SCRIPT_COLUMNS}
      `,
      [
        userId,
        projectId,
        parent.id,
        nextVersion,
        input.title,
        input.hook,
        input.body,
        input.cta,
        input.fullNarration,
        input.estimatedDurationSec,
        Math.max(1, countWords(input.fullNarration)),
        JSON.stringify(parent.enhanced_brief ?? {}),
      ],
    );

    // Editing a script makes existing storyboards outdated
    await client.query(
      `
      UPDATE storyboards
      SET is_approved = FALSE,
          is_outdated = TRUE,
          outdated_reason = 'Script edited (new script version created)'
      WHERE project_id = $1
        AND (is_outdated = FALSE OR is_approved = TRUE)
      `,
      [projectId],
    );

    return mapScriptRow(inserted.rows[0]!);
  });
}

export async function approveScriptVersion(
  userId: string,
  projectId: string,
  scriptId: string,
  options: {
    generateStoryboardNow?: boolean;
    idempotencyKey?: string;
    simulatePreEnqueueCrash?: boolean;
    enqueueFn?: (job: GenerationJobDto) => Promise<string>;
    testScenario?: string;
  } = {},
): Promise<{ script: ScriptDto; job: GenerationJobDto | null }> {
  if (options.generateStoryboardNow) {
    await assertDailyBudgetPreflight(userId, 1);
  }

  const txResult = await withTransaction(async (client) => {
    const projRes = await client.query<ProjectBriefRow>(
      `SELECT id, user_id, project_type, title, topic, context, duration_preset_sec FROM projects WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [projectId, userId],
    );
    const project = projRes.rows[0];
    if (!project) {
      throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
    }

    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `creatiq_project_scripts:${projectId}`,
    ]);

    const targetRes = await client.query<ScriptRow>(
      `SELECT ${SCRIPT_COLUMNS} FROM scripts WHERE id = $1 AND user_id = $2 AND project_id = $3 FOR UPDATE`,
      [scriptId, userId, projectId],
    );
    const target = targetRes.rows[0];
    if (!target) {
      throw new AppError(404, 'SCRIPT_NOT_FOUND', 'Script not found');
    }
    if (target.superseded_at) {
      throw new AppError(
        409,
        'SCRIPT_SUPERSEDED',
        'This script version has been superseded by a newer approved script.',
      );
    }

    if (!target.is_approved) {
      // Supersede any previously approved script
      await client.query(
        `
        UPDATE scripts
        SET is_approved = FALSE,
            superseded_at = NOW()
        WHERE project_id = $1 AND is_approved = TRUE AND id <> $2
        `,
        [projectId, target.id],
      );

      const approvedRes = await client.query<ScriptRow>(
        `
        UPDATE scripts
        SET is_approved = TRUE,
            approved_at = NOW()
        WHERE id = $1
        RETURNING ${SCRIPT_COLUMNS}
        `,
        [target.id],
      );
      target.is_approved = true;
      target.approved_at = approvedRes.rows[0]!.approved_at;
      target.updated_at = approvedRes.rows[0]!.updated_at;
    }

    // Any storyboard linked to another script is outdated
    await client.query(
      `
      UPDATE storyboards
      SET is_approved = FALSE,
          is_outdated = TRUE,
          outdated_reason = 'Approved script changed'
      WHERE project_id = $1
        AND script_id <> $2
        AND (is_outdated = FALSE OR is_approved = TRUE)
      `,
      [projectId, target.id],
    );

    let pendingJobRow: GenerationJobRow | null = null;
    if (options.generateStoryboardNow) {
      const boardAiCountRes = await client.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM storyboards WHERE project_id = $1 AND source = 'ai'`,
        [projectId],
      );
      if ((boardAiCountRes.rows[0]?.total ?? 0) >= env.MAX_STORYBOARD_REGENS) {
        throw new AppError(
          429,
          'STORYBOARD_REGEN_LIMIT_REACHED',
          `Project storyboard generation limit (${env.MAX_STORYBOARD_REGENS}) reached.`,
        );
      }

      const key =
        options.idempotencyKey?.trim() ||
        `sb-${target.id.slice(0, 8)}-${crypto.randomBytes(6).toString('hex')}`;

      const scenarioPatch =
        options.testScenario && env.AI_TEXT_PROVIDER === 'fake' && env.NODE_ENV !== 'production'
          ? { __testScenario: options.testScenario }
          : {};

      if (target.job_id) {
        const jobRes = await client.query<GenerationJobRow>(
          `
          UPDATE generation_jobs
          SET status = 'STORYBOARDING',
              current_stage = 'P4',
              enqueue_status = 'pending',
              error_code = NULL,
              error_message = NULL,
              request_payload = request_payload || $2::jsonb
          WHERE id = $1 AND user_id = $3
          RETURNING ${JOB_COLUMNS}
          `,
          [
            target.job_id,
            JSON.stringify({ phase: 'storyboard', approvedScriptId: target.id, ...scenarioPatch }),
            userId,
          ],
        );
        pendingJobRow = jobRes.rows[0] ?? null;
      }

      if (!pendingJobRow) {
        const createdJobRes = await client.query<GenerationJobRow>(
          `
          INSERT INTO generation_jobs (
            user_id, project_id, job_type, idempotency_key, request_payload,
            current_stage, status, enqueue_status
          )
          VALUES ($1, $2, 'video_generation', $3, $4::jsonb, 'P4', 'STORYBOARDING', 'pending')
          RETURNING ${JOB_COLUMNS}
          `,
          [
            userId,
            projectId,
            key,
            JSON.stringify({ phase: 'storyboard', approvedScriptId: target.id, ...scenarioPatch }),
          ],
        );
        pendingJobRow = createdJobRes.rows[0]!;
      }

      await client.query(
        `
        INSERT INTO job_stages (job_id, user_id, stage_code, attempt_number, status, input_payload)
        VALUES ($1, $2, 'P4', COALESCE((SELECT MAX(attempt_number) FROM job_stages WHERE job_id = $1 AND stage_code = 'P4'), 0) + 1, 'pending', $3::jsonb)
        ON CONFLICT DO NOTHING
        `,
        [
          pendingJobRow.id,
          userId,
          JSON.stringify({ approvedScriptId: target.id, durationPresetSec: project.duration_preset_sec }),
        ],
      );
    }

    return {
      script: mapScriptRow(target),
      pendingJobRow,
    };
  });

  if (!txResult.pendingJobRow) {
    return { script: txResult.script, job: null };
  }

  const jobDto = await enqueueStudioJobWithRecovery(txResult.pendingJobRow, 1, options);
  return { script: txResult.script, job: jobDto };
}

export async function triggerGenerateStoryboardJob(
  userId: string,
  projectId: string,
  idempotencyKey: string,
  options?: {
    testScenario?: string;
    simulatePreEnqueueCrash?: boolean;
    enqueueFn?: (job: GenerationJobDto) => Promise<string>;
  },
): Promise<{ job: GenerationJobDto; deduplicated: boolean }> {
  await assertDailyBudgetPreflight(userId, 1);

  const committed = await withTransaction(async (client) => {
    const projRes = await client.query<ProjectBriefRow>(
      `SELECT id, user_id, project_type, title, topic, context, duration_preset_sec FROM projects WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [projectId, userId],
    );
    const project = projRes.rows[0];
    if (!project) {
      throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
    }

    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `creatiq_studio_board_req:${projectId}`,
    ]);

    const existingRes = await client.query<GenerationJobRow>(
      `
      SELECT ${JOB_COLUMNS}
      FROM generation_jobs
      WHERE user_id = $1 AND project_id = $2 AND job_type = 'video_generation' AND idempotency_key = $3
      LIMIT 1
      `,
      [userId, projectId, idempotencyKey],
    );
    if (existingRes.rows[0]) {
      return { row: existingRes.rows[0], deduplicated: true };
    }

    const approvedScriptRes = await client.query<{ id: string }>(
      `SELECT id FROM scripts WHERE user_id = $1 AND project_id = $2 AND is_approved = TRUE LIMIT 1`,
      [userId, projectId],
    );
    const approvedScript = approvedScriptRes.rows[0];
    if (!approvedScript) {
      throw new AppError(
        409,
        'APPROVED_SCRIPT_REQUIRED',
        'You must approve a script version before generating a storyboard.',
      );
    }

    const aiCountRes = await client.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM storyboards WHERE project_id = $1 AND source = 'ai'`,
      [projectId],
    );
    const inFlightRes = await client.query<{ total: number }>(
      `
      SELECT COUNT(*)::int AS total
      FROM generation_jobs
      WHERE project_id = $1
        AND job_type = 'video_generation'
        AND status = 'STORYBOARDING'
      `,
      [projectId],
    );
    if ((aiCountRes.rows[0]?.total ?? 0) + (inFlightRes.rows[0]?.total ?? 0) >= env.MAX_STORYBOARD_REGENS) {
      throw new AppError(
        429,
        'STORYBOARD_REGEN_LIMIT_REACHED',
        `Project storyboard generation limit (${env.MAX_STORYBOARD_REGENS}) reached.`,
      );
    }

    const payload: Record<string, unknown> = {
      phase: 'storyboard',
      approvedScriptId: approvedScript.id,
      ...(options?.testScenario && env.AI_TEXT_PROVIDER === 'fake' && env.NODE_ENV !== 'production'
        ? { __testScenario: options.testScenario }
        : {}),
    };

    const insertedRes = await client.query<GenerationJobRow>(
      `
      INSERT INTO generation_jobs (
        user_id, project_id, job_type, idempotency_key, request_payload,
        current_stage, status, enqueue_status
      )
      VALUES ($1, $2, 'video_generation', $3, $4::jsonb, 'P4', 'STORYBOARDING', 'pending')
      RETURNING ${JOB_COLUMNS}
      `,
      [userId, projectId, idempotencyKey, JSON.stringify(payload)],
    );
    const createdRow = insertedRes.rows[0]!;
    await client.query(
      `
      INSERT INTO job_stages (job_id, user_id, stage_code, attempt_number, status, input_payload)
      VALUES ($1, $2, 'P4', 1, 'pending', $3::jsonb)
      `,
      [createdRow.id, userId, JSON.stringify(payload)],
    );

    return { row: createdRow, deduplicated: false };
  });

  const jobDto = await enqueueStudioJobWithRecovery(committed.row, 1, options);
  return { job: jobDto, deduplicated: committed.deduplicated };
}

export async function createEditedStoryboardVersion(
  userId: string,
  projectId: string,
  sourceStoryboardId: string,
  input: EditStoryboardInput,
): Promise<StoryboardDto> {
  return withTransaction(async (client) => {
    const projRes = await client.query<ProjectBriefRow>(
      `SELECT id, user_id, project_type, title, topic, context, duration_preset_sec FROM projects WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [projectId, userId],
    );
    const project = projRes.rows[0];
    if (!project) {
      throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
    }

    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `creatiq_project_storyboards:${projectId}`,
    ]);

    const sourceRes = await client.query<StoryboardRow>(
      `SELECT ${STORYBOARD_COLUMNS} FROM storyboards WHERE id = $1 AND user_id = $2 AND project_id = $3 LIMIT 1`,
      [sourceStoryboardId, userId, projectId],
    );
    const parent = sourceRes.rows[0];
    if (!parent) {
      throw new AppError(404, 'STORYBOARD_NOT_FOUND', 'Storyboard not found');
    }
    if (parent.is_outdated) {
      throw new AppError(
        409,
        'STORYBOARD_OUTDATED',
        'Cannot edit an outdated storyboard; approve the current script and regenerate the storyboard.',
      );
    }

    const activeScriptRes = await client.query<{ id: string }>(
      `SELECT id FROM scripts WHERE id = $1 AND user_id = $2 AND project_id = $3 AND is_approved = TRUE LIMIT 1`,
      [parent.script_id, userId, projectId],
    );
    if ((activeScriptRes.rowCount ?? 0) === 0) {
      throw new AppError(
        409,
        'APPROVED_SCRIPT_REQUIRED',
        'Cannot edit a storyboard whose script is no longer approved.',
      );
    }

    if (input.scenes.length > env.MAX_SCENES_PER_VIDEO) {
      throw new AppError(
        400,
        'TOO_MANY_SCENES',
        `Storyboard cannot exceed ${env.MAX_SCENES_PER_VIDEO} scenes.`,
      );
    }

    const fit = validateStoryboardFitsDuration(input.scenes, project.duration_preset_sec);
    if (!fit.ok) {
      throw new AppError(400, 'STORYBOARD_DURATION_MISMATCH', fit.message);
    }

    const maxVerRes = await client.query<{ max_ver: number }>(
      `SELECT COALESCE(MAX(version), 0)::int AS max_ver FROM storyboards WHERE project_id = $1`,
      [projectId],
    );
    const nextVersion = (maxVerRes.rows[0]?.max_ver ?? 0) + 1;

    const boardRes = await client.query<StoryboardRow>(
      `
      INSERT INTO storyboards (
        user_id, project_id, script_id, job_id, parent_storyboard_id,
        version, total_duration_sec, scene_count, source, is_approved, is_outdated
      )
      VALUES ($1, $2, $3, NULL, $4, $5, $6, $7, 'user_edit', FALSE, FALSE)
      RETURNING ${STORYBOARD_COLUMNS}
      `,
      [
        userId,
        projectId,
        parent.script_id,
        parent.id,
        nextVersion,
        fit.totalDurationSec,
        input.scenes.length,
      ],
    );
    const newBoard = boardRes.rows[0]!;

    const sceneDtos: StoryboardSceneDto[] = [];
    const sortedScenes = [...input.scenes].sort((a, b) => a.sceneOrder - b.sceneOrder);
    for (let i = 0; i < sortedScenes.length; i++) {
      const s = sortedScenes[i]!;
      const sceneRes = await client.query<StoryboardSceneRow>(
        `
        INSERT INTO storyboard_scenes (
          user_id, project_id, storyboard_id, scene_order,
          narration_text, visual_prompt, motion_preset, estimated_duration_sec
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING id, user_id, project_id, storyboard_id, scene_order, narration_text,
                  visual_prompt, motion_preset, estimated_duration_sec, created_at, updated_at
        `,
        [
          userId,
          projectId,
          newBoard.id,
          i + 1,
          s.narrationText,
          s.visualPrompt,
          s.motionPreset,
          s.estimatedDurationSec,
        ],
      );
      sceneDtos.push(mapSceneRow(sceneRes.rows[0]!));
    }

    return mapStoryboardRow(newBoard, sceneDtos);
  });
}

export async function approveStoryboardVersion(
  userId: string,
  projectId: string,
  storyboardId: string,
): Promise<StoryboardDto> {
  return withTransaction(async (client) => {
    const projRes = await client.query<ProjectBriefRow>(
      `SELECT id, user_id, project_type, title, topic, context, duration_preset_sec FROM projects WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [projectId, userId],
    );
    if ((projRes.rowCount ?? 0) === 0) {
      throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
    }

    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `creatiq_project_storyboards:${projectId}`,
    ]);

    const targetRes = await client.query<StoryboardRow>(
      `SELECT ${STORYBOARD_COLUMNS} FROM storyboards WHERE id = $1 AND user_id = $2 AND project_id = $3 FOR UPDATE`,
      [storyboardId, userId, projectId],
    );
    const target = targetRes.rows[0];
    if (!target) {
      throw new AppError(404, 'STORYBOARD_NOT_FOUND', 'Storyboard not found');
    }
    if (target.is_outdated) {
      throw new AppError(
        409,
        'STORYBOARD_OUTDATED',
        'This storyboard is outdated because the script changed. Generate a new storyboard first.',
      );
    }
    if (target.superseded_at) {
      throw new AppError(
        409,
        'STORYBOARD_SUPERSEDED',
        'This storyboard version has been superseded by a newer approved storyboard.',
      );
    }

    const scriptRes = await client.query<{ is_approved: boolean }>(
      `SELECT is_approved FROM scripts WHERE id = $1 AND user_id = $2 AND project_id = $3 LIMIT 1`,
      [target.script_id, userId, projectId],
    );
    if (!scriptRes.rows[0]?.is_approved) {
      throw new AppError(
        409,
        'APPROVED_SCRIPT_REQUIRED',
        'The referenced script is not currently approved.',
      );
    }

    if (!target.is_approved) {
      await client.query(
        `
        UPDATE storyboards
        SET is_approved = FALSE,
            superseded_at = NOW()
        WHERE project_id = $1 AND is_approved = TRUE AND id <> $2
        `,
        [projectId, target.id],
      );

      const approvedRes = await client.query<StoryboardRow>(
        `
        UPDATE storyboards
        SET is_approved = TRUE,
            approved_at = NOW()
        WHERE id = $1
        RETURNING ${STORYBOARD_COLUMNS}
        `,
        [target.id],
      );
      Object.assign(target, approvedRes.rows[0]!);
    }

    // Phase 3B STOP point: complete active storyboard job cleanly; no visuals/voice/render yet
    await client.query(
      `
      UPDATE generation_jobs
      SET status = 'COMPLETED',
          completed_at = COALESCE(completed_at, NOW()),
          error_code = NULL,
          error_message = NULL
      WHERE project_id = $1
        AND user_id = $2
        AND job_type = 'video_generation'
        AND status IN ('AWAITING_STORYBOARD_APPROVAL', 'STORYBOARDING')
      `,
      [projectId, userId],
    );

    await client.query(
      `UPDATE projects SET status = 'active' WHERE id = $1 AND user_id = $2 AND status = 'draft'`,
      [projectId, userId],
    );

    const scenesRes = await client.query<StoryboardSceneRow>(
      `
      SELECT id, user_id, project_id, storyboard_id, scene_order, narration_text,
             visual_prompt, motion_preset, estimated_duration_sec, created_at, updated_at
      FROM storyboard_scenes
      WHERE storyboard_id = $1
      ORDER BY scene_order ASC
      `,
      [target.id],
    );

    return mapStoryboardRow(target, scenesRes.rows.map(mapSceneRow));
  });
}

export async function retryUnknownGenerationJob(
  userId: string,
  jobId: string,
  options?: {
    simulatePreEnqueueCrash?: boolean;
    enqueueFn?: (job: GenerationJobDto) => Promise<string>;
  },
): Promise<GenerationJobDto> {
  await assertDailyBudgetPreflight(userId, 1);

  const txResult = await withTransaction(async (client) => {
    const jobRes = await client.query<GenerationJobRow>(
      `SELECT ${JOB_COLUMNS} FROM generation_jobs WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [jobId, userId],
    );
    const job = jobRes.rows[0];
    if (!job) {
      throw new AppError(404, 'JOB_NOT_FOUND', 'Generation job not found');
    }
    if (job.status !== 'UNKNOWN') {
      throw new AppError(
        409,
        'JOB_NOT_UNKNOWN',
        'Only jobs in UNKNOWN state require explicit charge-warning confirmation to retry.',
      );
    }

    const stageRes = await client.query<{ attempt_number: number }>(
      `
      SELECT COALESCE(MAX(attempt_number), 0)::int AS attempt_number
      FROM job_stages
      WHERE job_id = $1 AND stage_code = $2
      `,
      [job.id, job.current_stage],
    );
    const nextAttempt = (stageRes.rows[0]?.attempt_number ?? 1) + 1;

    await client.query(
      `
      INSERT INTO job_stages (
        job_id, user_id, stage_code, attempt_number, status, input_payload
      )
      VALUES ($1, $2, $3, $4, 'pending', $5::jsonb)
      `,
      [
        job.id,
        userId,
        job.current_stage,
        nextAttempt,
        JSON.stringify({ retryFromUnknown: true, previousAttempt: nextAttempt - 1 }),
      ],
    );

    const nextStatus = job.current_stage === 'P4' ? 'STORYBOARDING' : 'PROMPTING';
    const updatedJobRes = await client.query<GenerationJobRow>(
      `
      UPDATE generation_jobs
      SET status = $2,
          enqueue_status = 'pending',
          error_code = NULL,
          error_message = NULL,
          request_payload = (request_payload - '__testScenario')
      WHERE id = $1
      RETURNING ${JOB_COLUMNS}
      `,
      [job.id, nextStatus],
    );

    return {
      row: updatedJobRes.rows[0]!,
      nextAttempt,
    };
  });

  return enqueueStudioJobWithRecovery(txResult.row, txResult.nextAttempt, options);
}
