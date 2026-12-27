import type { Redis } from 'ioredis';
import { Worker } from 'bullmq';
import {
  countWords,
  enhancedBriefSchema,
  estimateMaxTextStageCostUsd,
  SYSTEM_QUEUES,
  type DurationPresetSec,
  type EnhancedBriefDto,
  type GeneratedScriptOutput,
  type GeneratedStoryboardOutput,
  type JobStatus,
  type PipelineStageCode,
  type VisualStylePreset,
} from '@creatiq/shared';
import { env } from '../config/env.js';
import { query, withTransaction } from '../db/pool.js';
import {
  markWorkerUsageUnknown,
  releaseWorkerUsage,
  reserveWorkerAiBudget,
  settleWorkerUsageToActual,
  WorkerBudgetError,
} from '../lib/budgetGuard.js';
import { logger } from '../lib/logger.js';
import {
  createTextProvider,
  ProviderContentBlockedError,
  ProviderInvalidOutputError,
  ProviderTimeoutUnknownError,
  ProviderUnavailableError,
  type FakeScenario,
  type StudioProjectBriefInput,
  type TextGenerationProvider,
  type TextGenerationResult,
} from '../lib/textProvider.js';

interface LoadedJobContext {
  id: string;
  user_id: string;
  project_id: string;
  job_type: string;
  status: JobStatus;
  current_stage: PipelineStageCode;
  request_payload: Record<string, unknown> | null;
  project_type: string;
  title: string;
  topic: string;
  context: string;
  duration_preset_sec: DurationPresetSec;
  aspect_ratio: string;
  visual_style: VisualStylePreset;
  language: string;
}

interface StageAttemptRow {
  id: string;
  attempt_number: number;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'unknown' | 'skipped';
  output_payload: Record<string, unknown> | null;
}

interface ApprovedScriptRow {
  id: string;
  title: string;
  hook: string;
  body: string;
  cta: string;
  full_narration: string;
  estimated_duration_sec: number;
}

export interface ExecuteStudioJobOptions {
  provider?: TextGenerationProvider;
  timeoutMs?: number;
  now?: Date;
}

export interface ExecuteStudioJobResult {
  jobId: string;
  status: JobStatus;
  stageExecuted: PipelineStageCode | null;
  skippedStages: PipelineStageCode[];
}

const VALID_FAKE_SCENARIOS = new Set<FakeScenario>([
  'normal',
  'invalid_json_once',
  'invalid_json_always',
  'duration_mismatch_once',
  'safety_blocked',
  'timeout_unknown',
]);

function extractFakeScenario(payload: Record<string, unknown> | null): FakeScenario | undefined {
  if (env.NODE_ENV === 'production' || env.AI_TEXT_PROVIDER !== 'fake') {
    return undefined;
  }
  const raw = payload?.__testScenario;
  if (typeof raw === 'string' && VALID_FAKE_SCENARIOS.has(raw as FakeScenario)) {
    return raw as FakeScenario;
  }
  return undefined;
}

async function getLatestOrCreatePendingStage(
  jobId: string,
  userId: string,
  stageCode: PipelineStageCode,
  inputPayload: Record<string, unknown>,
): Promise<{ stage: StageAttemptRow; alreadyCompleted: boolean }> {
  const existingRes = await query<StageAttemptRow>(
    `
    SELECT id, attempt_number, status, output_payload
    FROM job_stages
    WHERE job_id = $1 AND stage_code = $2
    ORDER BY attempt_number DESC
    LIMIT 1
    `,
    [jobId, stageCode],
  );
  const latest = existingRes.rows[0];
  if (latest) {
    if (latest.status === 'completed') {
      return { stage: latest, alreadyCompleted: true };
    }
    if (latest.status === 'unknown') {
      throw Object.assign(
        new Error(`Stage ${stageCode} is UNKNOWN; explicit user confirmation required before retry`),
        { code: 'STAGE_UNKNOWN_NO_AUTO_RETRY' },
      );
    }
    if (latest.status === 'pending' || latest.status === 'running') {
      return { stage: latest, alreadyCompleted: false };
    }
  }

  const nextAttempt = (latest?.attempt_number ?? 0) + 1;
  const insertRes = await query<StageAttemptRow>(
    `
    INSERT INTO job_stages (
      job_id, user_id, stage_code, attempt_number, status, input_payload
    )
    VALUES ($1, $2, $3, $4, 'pending', $5::jsonb)
    RETURNING id, attempt_number, status, output_payload
    `,
    [jobId, userId, stageCode, nextAttempt, JSON.stringify(inputPayload)],
  );
  return { stage: insertRes.rows[0]!, alreadyCompleted: false };
}

async function invokeWithTimeout<T>(
  timeoutMs: number,
  fn: (abortSignal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new ProviderTimeoutUnknownError()), timeoutMs);
  try {
    return await Promise.race([
      fn(controller.signal),
      new Promise<never>((_resolve, reject) => {
        controller.signal.addEventListener(
          'abort',
          () => {
            reject(
              controller.signal.reason instanceof Error
                ? controller.signal.reason
                : new ProviderTimeoutUnknownError(),
            );
          },
          { once: true },
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function runTextStageWithOneRepair<T>(params: {
  userId: string;
  jobId: string;
  jobStageId: string;
  stageCode: PipelineStageCode;
  operation: string;
  provider: TextGenerationProvider;
  timeoutMs: number;
  now?: Date;
  invokeFn: (ctx: {
    abortSignal: AbortSignal;
    attempt: number;
    repairInvalidRaw?: string;
  }) => Promise<TextGenerationResult<T>>;
}): Promise<{ ok: true; result: TextGenerationResult<T> } | { ok: false; jobStatus: 'FAILED' | 'UNKNOWN'; code: string; message: string }> {
  const maxStageCost = estimateMaxTextStageCostUsd(params.provider.modelName);

  await query(
    `
    UPDATE job_stages
    SET status = 'running',
        provider = $2,
        model = $3,
        error_code = NULL,
        error_message = NULL,
        started_at = COALESCE(started_at, NOW())
    WHERE id = $1
    `,
    [params.jobStageId, params.provider.providerName, params.provider.modelName],
  );

  const runSingleAttempt = async (
    attemptNum: number,
    opName: string,
    repairInvalidRaw?: string,
  ): Promise<
    | { kind: 'ok'; result: TextGenerationResult<T> }
    | { kind: 'invalid'; err: ProviderInvalidOutputError }
    | { kind: 'terminal'; jobStatus: 'FAILED' | 'UNKNOWN'; code: string; message: string }
  > => {
    let reservationId: string;
    let reservedCostUsd = maxStageCost;
    try {
      const reservation = await reserveWorkerAiBudget({
        userId: params.userId,
        jobId: params.jobId,
        jobStageId: params.jobStageId,
        provider: params.provider.providerName,
        model: params.provider.modelName,
        operation: opName,
        maxPossibleCostUsd: maxStageCost,
        now: params.now,
      });
      reservationId = reservation.usageRecordId;
      reservedCostUsd = reservation.reservedCostUsd;
    } catch (err) {
      const code = err instanceof WorkerBudgetError ? err.code : 'BUDGET_CHECK_UNAVAILABLE';
      const msg = err instanceof Error ? err.message : 'Budget check failed';
      return { kind: 'terminal', jobStatus: 'FAILED', code, message: msg };
    }

    try {
      const result = await invokeWithTimeout(params.timeoutMs, (abortSignal) =>
        params.invokeFn({ abortSignal, attempt: attemptNum, repairInvalidRaw }),
      );
      await settleWorkerUsageToActual(reservationId, {
        actualCostUsd: result.usage.actualCostUsd,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
      });
      logger.info('Settled AI text stage usage', {
        jobId: params.jobId,
        stageCode: params.stageCode,
        operation: opName,
        model: params.provider.modelName,
        inputTokens: result.usage.inputTokens,
        candidateTokens: result.usage.candidateTokens,
        thinkingTokens: result.usage.thinkingTokens,
        billedOutputTokens: result.usage.outputTokens,
        reservedCostUsd,
        actualCostUsd: result.usage.actualCostUsd,
      });
      return { kind: 'ok', result };
    } catch (err) {
      if (
        err instanceof ProviderTimeoutUnknownError ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        await markWorkerUsageUnknown(reservationId);
        return {
          kind: 'terminal',
          jobStatus: 'UNKNOWN',
          code: 'PROVIDER_TIMEOUT_UNKNOWN',
          message: err.message || 'AI request timed out; outcome is unknown.',
        };
      }

      if (err instanceof ProviderContentBlockedError) {
        await settleWorkerUsageToActual(reservationId, {
          actualCostUsd: err.usage.actualCostUsd,
          inputTokens: err.usage.inputTokens,
          outputTokens: err.usage.outputTokens,
        });
        return {
          kind: 'terminal',
          jobStatus: 'FAILED',
          code: 'CONTENT_BLOCKED',
          message: err.message,
        };
      }

      if (err instanceof ProviderInvalidOutputError) {
        await settleWorkerUsageToActual(reservationId, {
          actualCostUsd: err.usage.actualCostUsd,
          inputTokens: err.usage.inputTokens,
          outputTokens: err.usage.outputTokens,
        });
        return { kind: 'invalid', err };
      }

      if (err instanceof ProviderUnavailableError) {
        await releaseWorkerUsage(reservationId);
        return {
          kind: 'terminal',
          jobStatus: 'FAILED',
          code: err.code,
          message: err.message,
        };
      }

      await markWorkerUsageUnknown(reservationId);
      return {
        kind: 'terminal',
        jobStatus: 'UNKNOWN',
        code: 'PROVIDER_UNKNOWN_ERROR',
        message: err instanceof Error ? err.message : 'Unexpected provider error',
      };
    }
  };

  const firstAttempt = await runSingleAttempt(1, params.operation);
  if (firstAttempt.kind === 'ok') {
    return { ok: true, result: firstAttempt.result };
  }
  if (firstAttempt.kind === 'terminal') {
    await markStageAndJobFailure(
      params.jobId,
      params.jobStageId,
      firstAttempt.jobStatus,
      firstAttempt.code,
      firstAttempt.message,
    );
    return {
      ok: false,
      jobStatus: firstAttempt.jobStatus,
      code: firstAttempt.code,
      message: firstAttempt.message,
    };
  }

  // Maximum ONE automatic JSON/schema repair invocation, independently budgeted & billed
  const repairAttempt = await runSingleAttempt(
    2,
    `${params.operation}_repair`,
    firstAttempt.err.rawText || firstAttempt.err.message,
  );
  if (repairAttempt.kind === 'ok') {
    return { ok: true, result: repairAttempt.result };
  }

  const finalStatus = repairAttempt.kind === 'terminal' ? repairAttempt.jobStatus : 'FAILED';
  const finalCode =
    repairAttempt.kind === 'terminal' ? repairAttempt.code : 'AI_OUTPUT_INVALID';
  const finalMessage =
    repairAttempt.kind === 'terminal'
      ? repairAttempt.message
      : `AI response remained invalid after 1 repair attempt: ${repairAttempt.err.message}`;

  await markStageAndJobFailure(
    params.jobId,
    params.jobStageId,
    finalStatus,
    finalCode,
    finalMessage,
  );
  return { ok: false, jobStatus: finalStatus, code: finalCode, message: finalMessage };
}

async function markStageAndJobFailure(
  jobId: string,
  jobStageId: string,
  jobStatus: 'FAILED' | 'UNKNOWN',
  code: string,
  message: string,
): Promise<void> {
  const stageStatus = jobStatus === 'UNKNOWN' ? 'unknown' : 'failed';
  await query(
    `
    UPDATE job_stages
    SET status = $2,
        error_code = $3,
        error_message = $4,
        completed_at = NOW()
    WHERE id = $1
    `,
    [jobStageId, stageStatus, code.slice(0, 64), message.slice(0, 500)],
  );
  await query(
    `
    UPDATE generation_jobs
    SET status = $2,
        error_code = $3,
        error_message = $4
    WHERE id = $1
    `,
    [jobId, jobStatus, code.slice(0, 64), message.slice(0, 500)],
  );
}

export async function executeStudioJob(
  jobId: string,
  options: ExecuteStudioJobOptions = {},
): Promise<ExecuteStudioJobResult> {
  const res = await query<LoadedJobContext>(
    `
    SELECT
      j.id, j.user_id, j.project_id, j.job_type, j.status, j.current_stage, j.request_payload,
      p.project_type, p.title, p.topic, p.context, p.duration_preset_sec,
      p.aspect_ratio, p.visual_style, p.language
    FROM generation_jobs j
    JOIN projects p ON p.user_id = j.user_id AND p.id = j.project_id
    WHERE j.id = $1
    LIMIT 1
    `,
    [jobId],
  );

  const job = res.rows[0];
  if (!job) {
    throw new Error(`Generation job ${jobId} not found`);
  }

  const skippedStages: PipelineStageCode[] = [];
  if (
    job.status === 'COMPLETED' ||
    job.status === 'FAILED' ||
    job.status === 'CANCELLED' ||
    job.status === 'UNKNOWN' ||
    job.status === 'AWAITING_SCRIPT_APPROVAL' ||
    job.status === 'AWAITING_STORYBOARD_APPROVAL'
  ) {
    return {
      jobId,
      status: job.status,
      stageExecuted: null,
      skippedStages,
    };
  }

  const provider =
    options.provider ?? createTextProvider(env.AI_TEXT_PROVIDER, env.GEMINI_TEXT_MODEL);
  const timeoutMs = options.timeoutMs ?? env.GEMINI_REQUEST_TIMEOUT_MS;
  const brief: StudioProjectBriefInput = {
    projectId: job.project_id,
    title: job.title,
    topic: job.topic,
    context: job.context,
    durationPresetSec: job.duration_preset_sec,
    aspectRatio: job.aspect_ratio,
    visualStyle: job.visual_style,
    language: job.language,
    testScenario: extractFakeScenario(job.request_payload),
  };

  // Phase A: Brief Enhancement (P2) + Script Generation (P3) -> AWAITING_SCRIPT_APPROVAL
  if (job.status === 'PENDING' || job.status === 'VALIDATING' || job.status === 'PROMPTING') {
    await query(
      `
      UPDATE generation_jobs
      SET status = 'PROMPTING',
          current_stage = 'P2',
          started_at = COALESCE(started_at, NOW())
      WHERE id = $1 AND status IN ('PENDING', 'VALIDATING', 'PROMPTING')
      `,
      [job.id],
    );

    // P2: Brief Enhancement
    const p2Check = await getLatestOrCreatePendingStage(job.id, job.user_id, 'P2', {
      title: brief.title,
      topic: brief.topic,
      durationPresetSec: brief.durationPresetSec,
    });

    let enhancedBrief: EnhancedBriefDto;
    if (p2Check.alreadyCompleted && p2Check.stage.output_payload) {
      skippedStages.push('P2');
      enhancedBrief = enhancedBriefSchema.parse(p2Check.stage.output_payload);
    } else {
      const p2Outcome = await runTextStageWithOneRepair({
        userId: job.user_id,
        jobId: job.id,
        jobStageId: p2Check.stage.id,
        stageCode: 'P2',
        operation: 'brief_enhance',
        provider,
        timeoutMs,
        now: options.now,
        invokeFn: (ctx) => provider.enhanceBrief(brief, ctx),
      });
      if (!p2Outcome.ok) {
        return {
          jobId: job.id,
          status: p2Outcome.jobStatus,
          stageExecuted: 'P2',
          skippedStages,
        };
      }
      enhancedBrief = p2Outcome.result.data;
      await query(
        `UPDATE job_stages SET status = 'completed', output_payload = $2::jsonb, completed_at = NOW() WHERE id = $1`,
        [p2Check.stage.id, JSON.stringify(enhancedBrief)],
      );
    }

    // P3: Script Generation
    await query(
      `UPDATE generation_jobs SET current_stage = 'P3', status = 'PROMPTING' WHERE id = $1`,
      [job.id],
    );
    const p3Check = await getLatestOrCreatePendingStage(job.id, job.user_id, 'P3', {
      enhancedBrief,
      durationPresetSec: brief.durationPresetSec,
    });

    if (p3Check.alreadyCompleted) {
      skippedStages.push('P3');
      await query(
        `UPDATE generation_jobs SET status = 'AWAITING_SCRIPT_APPROVAL', current_stage = 'P3' WHERE id = $1`,
        [job.id],
      );
      return {
        jobId: job.id,
        status: 'AWAITING_SCRIPT_APPROVAL',
        stageExecuted: null,
        skippedStages,
      };
    }

    const p3Outcome = await runTextStageWithOneRepair<GeneratedScriptOutput>({
      userId: job.user_id,
      jobId: job.id,
      jobStageId: p3Check.stage.id,
      stageCode: 'P3',
      operation: 'script_gen',
      provider,
      timeoutMs,
      now: options.now,
      invokeFn: (ctx) => provider.generateScript(brief, enhancedBrief, ctx),
    });
    if (!p3Outcome.ok) {
      return {
        jobId: job.id,
        status: p3Outcome.jobStatus,
        stageExecuted: 'P3',
        skippedStages,
      };
    }

    const scriptOutput = p3Outcome.result.data;
    const savedScript = await withTransaction(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `creatiq_project_scripts:${job.project_id}`,
      ]);

      const existingForJob = await client.query<{ id: string; version: number }>(
        `SELECT id, version FROM scripts WHERE job_id = $1 LIMIT 1`,
        [job.id],
      );
      if (existingForJob.rows[0]) {
        return existingForJob.rows[0];
      }

      const maxVerRes = await client.query<{ max_ver: number }>(
        `SELECT COALESCE(MAX(version), 0)::int AS max_ver FROM scripts WHERE project_id = $1`,
        [job.project_id],
      );
      const nextVersion = (maxVerRes.rows[0]?.max_ver ?? 0) + 1;
      const wordCount = Math.max(1, countWords(scriptOutput.fullNarration));

      const insRes = await client.query<{ id: string; version: number }>(
        `
        INSERT INTO scripts (
          user_id, project_id, job_id, version, title, hook, body, cta,
          full_narration, estimated_duration_sec, word_count, enhanced_brief, source
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, 'ai')
        RETURNING id, version
        `,
        [
          job.user_id,
          job.project_id,
          job.id,
          nextVersion,
          scriptOutput.title,
          scriptOutput.hook,
          scriptOutput.body,
          scriptOutput.cta,
          scriptOutput.fullNarration,
          scriptOutput.estimatedDurationSec,
          wordCount,
          JSON.stringify(enhancedBrief),
        ],
      );

      // Any previously generated/approved storyboard for this project becomes outdated
      await client.query(
        `
        UPDATE storyboards
        SET is_approved = FALSE,
            is_outdated = TRUE,
            outdated_reason = 'New script version generated'
        WHERE project_id = $1
          AND (is_outdated = FALSE OR is_approved = TRUE)
        `,
        [job.project_id],
      );

      await client.query(
        `
        UPDATE job_stages
        SET status = 'completed',
            output_payload = $2::jsonb,
            completed_at = NOW()
        WHERE id = $1
        `,
        [
          p3Check.stage.id,
          JSON.stringify({ scriptId: insRes.rows[0]!.id, version: nextVersion }),
        ],
      );

      await client.query(
        `
        UPDATE generation_jobs
        SET status = 'AWAITING_SCRIPT_APPROVAL',
            current_stage = 'P3',
            error_code = NULL,
            error_message = NULL
        WHERE id = $1
        `,
        [job.id],
      );

      return insRes.rows[0]!;
    });

    logger.info('Completed Phase 3B script generation; awaiting approval', {
      jobId: job.id,
      projectId: job.project_id,
      scriptId: savedScript.id,
      version: savedScript.version,
    });

    return {
      jobId: job.id,
      status: 'AWAITING_SCRIPT_APPROVAL',
      stageExecuted: 'P3',
      skippedStages,
    };
  }

  // Phase B: Storyboard Generation (P4) -> AWAITING_STORYBOARD_APPROVAL (Phase 3B STOP)
  if (job.status === 'STORYBOARDING') {
    const approvedScriptRes = await query<ApprovedScriptRow>(
      `
      SELECT id, title, hook, body, cta, full_narration, estimated_duration_sec
      FROM scripts
      WHERE user_id = $1 AND project_id = $2 AND is_approved = TRUE
      LIMIT 1
      `,
      [job.user_id, job.project_id],
    );
    const approvedScript = approvedScriptRes.rows[0];

    const p4Check = await getLatestOrCreatePendingStage(job.id, job.user_id, 'P4', {
      approvedScriptId: approvedScript?.id ?? null,
      durationPresetSec: brief.durationPresetSec,
    });

    if (p4Check.alreadyCompleted) {
      skippedStages.push('P4');
      await query(
        `UPDATE generation_jobs SET status = 'AWAITING_STORYBOARD_APPROVAL', current_stage = 'P4' WHERE id = $1`,
        [job.id],
      );
      return {
        jobId: job.id,
        status: 'AWAITING_STORYBOARD_APPROVAL',
        stageExecuted: null,
        skippedStages,
      };
    }

    if (!approvedScript) {
      await markStageAndJobFailure(
        job.id,
        p4Check.stage.id,
        'FAILED',
        'APPROVED_SCRIPT_REQUIRED',
        'An approved script is required before generating a storyboard.',
      );
      return {
        jobId: job.id,
        status: 'FAILED',
        stageExecuted: 'P4',
        skippedStages,
      };
    }

    await query(
      `UPDATE generation_jobs SET current_stage = 'P4', started_at = COALESCE(started_at, NOW()) WHERE id = $1`,
      [job.id],
    );

    const p4Outcome = await runTextStageWithOneRepair<GeneratedStoryboardOutput>({
      userId: job.user_id,
      jobId: job.id,
      jobStageId: p4Check.stage.id,
      stageCode: 'P4',
      operation: 'storyboard_gen',
      provider,
      timeoutMs,
      now: options.now,
      invokeFn: (ctx) =>
        provider.generateStoryboard(
          brief,
          {
            title: approvedScript.title,
            hook: approvedScript.hook,
            body: approvedScript.body,
            cta: approvedScript.cta,
            fullNarration: approvedScript.full_narration,
            estimatedDurationSec: approvedScript.estimated_duration_sec,
          },
          ctx,
        ),
    });

    if (!p4Outcome.ok) {
      return {
        jobId: job.id,
        status: p4Outcome.jobStatus,
        stageExecuted: 'P4',
        skippedStages,
      };
    }

    const storyboardOutput = p4Outcome.result.data;
    const savedStoryboard = await withTransaction(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `creatiq_project_storyboards:${job.project_id}`,
      ]);

      const existingForJob = await client.query<{ id: string; version: number }>(
        `SELECT id, version FROM storyboards WHERE job_id = $1 AND script_id = $2 LIMIT 1`,
        [job.id, approvedScript.id],
      );
      if (existingForJob.rows[0]) {
        return existingForJob.rows[0];
      }

      const maxVerRes = await client.query<{ max_ver: number }>(
        `SELECT COALESCE(MAX(version), 0)::int AS max_ver FROM storyboards WHERE project_id = $1`,
        [job.project_id],
      );
      const nextVersion = (maxVerRes.rows[0]?.max_ver ?? 0) + 1;
      const totalDurationSec = storyboardOutput.scenes.reduce(
        (sum, s) => sum + s.estimatedDurationSec,
        0,
      );

      const boardRes = await client.query<{ id: string; version: number }>(
        `
        INSERT INTO storyboards (
          user_id, project_id, script_id, job_id, version,
          total_duration_sec, scene_count, source, is_approved, is_outdated
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'ai', FALSE, FALSE)
        RETURNING id, version
        `,
        [
          job.user_id,
          job.project_id,
          approvedScript.id,
          job.id,
          nextVersion,
          totalDurationSec,
          storyboardOutput.scenes.length,
        ],
      );
      const storyboardId = boardRes.rows[0]!.id;

      for (let i = 0; i < storyboardOutput.scenes.length; i++) {
        const scene = storyboardOutput.scenes[i]!;
        await client.query(
          `
          INSERT INTO storyboard_scenes (
            user_id, project_id, storyboard_id, scene_order,
            narration_text, visual_prompt, motion_preset, estimated_duration_sec
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          `,
          [
            job.user_id,
            job.project_id,
            storyboardId,
            i + 1,
            scene.narrationText,
            scene.visualPrompt,
            scene.motionPreset,
            scene.estimatedDurationSec,
          ],
        );
      }

      await client.query(
        `
        UPDATE job_stages
        SET status = 'completed',
            output_payload = $2::jsonb,
            completed_at = NOW()
        WHERE id = $1
        `,
        [
          p4Check.stage.id,
          JSON.stringify({ storyboardId, version: nextVersion, sceneCount: storyboardOutput.scenes.length }),
        ],
      );

      await client.query(
        `
        UPDATE generation_jobs
        SET status = 'AWAITING_STORYBOARD_APPROVAL',
            current_stage = 'P4',
            error_code = NULL,
            error_message = NULL
        WHERE id = $1
        `,
        [job.id],
      );

      return boardRes.rows[0]!;
    });

    logger.info('Completed Phase 3B storyboard generation; awaiting approval', {
      jobId: job.id,
      projectId: job.project_id,
      storyboardId: savedStoryboard.id,
      version: savedStoryboard.version,
    });

    return {
      jobId: job.id,
      status: 'AWAITING_STORYBOARD_APPROVAL',
      stageExecuted: 'P4',
      skippedStages,
    };
  }

  return {
    jobId: job.id,
    status: job.status,
    stageExecuted: null,
    skippedStages,
  };
}

export function startVideoPipelineWorker(connection: Redis): Worker {
  const worker = new Worker(
    SYSTEM_QUEUES.VIDEO_PIPELINE,
    async (bullJob) => {
      const data = bullJob.data as { jobId?: string } | undefined;
      if (!data?.jobId) {
        throw new Error('Missing jobId in video-pipeline payload');
      }
      return await executeStudioJob(data.jobId);
    },
    {
      connection,
      prefix: env.QUEUE_PREFIX,
      concurrency: env.WORKER_RENDER_CONCURRENCY,
    },
  );

  worker.on('failed', (job, err) => {
    logger.error('Video pipeline worker error', {
      jobId: job?.id,
      error: err.message,
    });
  });

  return worker;
}
