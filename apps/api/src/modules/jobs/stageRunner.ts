import { query } from '../../db/pool.js';
import { AppError } from '../../middleware/errorHandler.js';
import {
  markUsageRecordUnknown,
  releaseUsageRecord,
  reserveDailyAiBudget,
  settleUsageRecordToActual,
} from '../usage/budget.service.js';

export class ProviderTimeoutUnknownError extends Error {
  public readonly code = 'PROVIDER_TIMEOUT_UNKNOWN';

  constructor(message = 'Provider request timed out with unknown completion status') {
    super(message);
    this.name = 'ProviderTimeoutUnknownError';
  }
}

export class ProviderPreChargeRejectedError extends Error {
  public readonly code = 'PROVIDER_REJECTED';

  constructor(message = 'Provider rejected request before charging') {
    super(message);
    this.name = 'ProviderPreChargeRejectedError';
  }
}

export interface AiStageInvocationResult {
  outputPayload: Record<string, unknown>;
  actualCostUsd: number;
  inputTokens?: number;
  outputTokens?: number;
  audioChars?: number;
}

export interface GuardedStageExecutionInput {
  userId: string;
  jobId: string;
  jobStageId: string;
  provider: string;
  model: string;
  operation: string;
  maxPossibleCostUsd: number;
  timeoutMs?: number;
  now?: Date;
  invokeProviderFn: (signal: AbortSignal) => Promise<AiStageInvocationResult>;
}

export interface GuardedStageExecutionOutcome {
  status: 'completed' | 'unknown' | 'failed';
  usageRecordId: string;
  outputPayload: Record<string, unknown> | null;
}

/**
 * Executes a single AI stage with:
 * 1) Kill switch & non-retryable UNKNOWN guard
 * 2) Atomic max-possible-cost reservation BEFORE provider call
 * 3) Timeout / unknown outcome -> marks stage, job, and usage record as 'unknown'
 *    preserving reserved cost and refusing automatic retries.
 * 4) Success -> settles usage record to actual cost.
 */
export async function executeGuardedAiStage(
  input: GuardedStageExecutionInput,
): Promise<GuardedStageExecutionOutcome> {
  const stageCheck = await query<{ status: string }>(
    `SELECT status FROM job_stages WHERE id = $1 AND job_id = $2 AND user_id = $3 LIMIT 1`,
    [input.jobStageId, input.jobId, input.userId],
  );
  const currentStageStatus = stageCheck.rows[0]?.status;
  if (!currentStageStatus) {
    throw new AppError(404, 'JOB_STAGE_NOT_FOUND', 'Job stage not found');
  }
  if (currentStageStatus === 'unknown') {
    throw new AppError(
      409,
      'STAGE_UNKNOWN_NO_AUTO_RETRY',
      'Stage timed out with unknown outcome and must not be retried automatically',
    );
  }

  const reservation = await reserveDailyAiBudget({
    userId: input.userId,
    jobId: input.jobId,
    jobStageId: input.jobStageId,
    provider: input.provider,
    model: input.model,
    operation: input.operation,
    maxPossibleCostUsd: input.maxPossibleCostUsd,
    now: input.now,
  });

  await query(
    `
    UPDATE job_stages
    SET status = 'running',
        provider = $2,
        model = $3,
        started_at = COALESCE(started_at, NOW())
    WHERE id = $1
    `,
    [input.jobStageId, input.provider, input.model],
  );

  await query(
    `
    UPDATE generation_jobs
    SET status = 'PROMPTING',
        started_at = COALESCE(started_at, NOW())
    WHERE id = $1 AND status IN ('PENDING', 'VALIDATING')
    `,
    [input.jobId],
  );

  const controller = new AbortController();
  const timeoutMs = input.timeoutMs ?? 15_000;
  const timer = setTimeout(() => controller.abort(new ProviderTimeoutUnknownError()), timeoutMs);

  try {
    const providerResult = await Promise.race([
      input.invokeProviderFn(controller.signal),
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

    await settleUsageRecordToActual(reservation.usageRecordId, {
      actualCostUsd: providerResult.actualCostUsd,
      inputTokens: providerResult.inputTokens,
      outputTokens: providerResult.outputTokens,
      audioChars: providerResult.audioChars,
    });

    await query(
      `
      UPDATE job_stages
      SET status = 'completed',
          output_payload = $2::jsonb,
          completed_at = NOW()
      WHERE id = $1
      `,
      [input.jobStageId, JSON.stringify(providerResult.outputPayload ?? {})],
    );

    await query(
      `
      UPDATE generation_jobs
      SET status = 'COMPLETED',
          completed_at = NOW()
      WHERE id = $1
      `,
      [input.jobId],
    );

    return {
      status: 'completed',
      usageRecordId: reservation.usageRecordId,
      outputPayload: providerResult.outputPayload,
    };
  } catch (err) {
    const isUnknownTimeout =
      err instanceof ProviderTimeoutUnknownError ||
      (err instanceof Error && err.name === 'AbortError');

    if (isUnknownTimeout) {
      const msg = err instanceof Error ? err.message : 'Provider timeout with unknown outcome';
      await markUsageRecordUnknown(reservation.usageRecordId);
      await query(
        `
        UPDATE job_stages
        SET status = 'unknown',
            error_code = 'PROVIDER_TIMEOUT_UNKNOWN',
            error_message = $2,
            completed_at = NOW()
        WHERE id = $1
        `,
        [input.jobStageId, msg.slice(0, 500)],
      );
      await query(
        `
        UPDATE generation_jobs
        SET status = 'UNKNOWN',
            error_code = 'PROVIDER_TIMEOUT_UNKNOWN',
            error_message = $2
        WHERE id = $1
        `,
        [input.jobId, msg.slice(0, 500)],
      );

      return {
        status: 'unknown',
        usageRecordId: reservation.usageRecordId,
        outputPayload: null,
      };
    }

    const errMsg = err instanceof Error ? err.message : String(err);
    if (err instanceof ProviderPreChargeRejectedError) {
      await releaseUsageRecord(reservation.usageRecordId);
    } else {
      await markUsageRecordUnknown(reservation.usageRecordId);
    }

    await query(
      `
      UPDATE job_stages
      SET status = 'failed',
          error_code = 'PROVIDER_CALL_FAILED',
          error_message = $2,
          completed_at = NOW()
      WHERE id = $1
      `,
      [input.jobStageId, errMsg.slice(0, 500)],
    );
    await query(
      `
      UPDATE generation_jobs
      SET status = 'FAILED',
          error_code = 'PROVIDER_CALL_FAILED',
          error_message = $2
      WHERE id = $1
      `,
      [input.jobId, errMsg.slice(0, 500)],
    );

    return {
      status: 'failed',
      usageRecordId: reservation.usageRecordId,
      outputPayload: null,
    };
  } finally {
    clearTimeout(timer);
  }
}
