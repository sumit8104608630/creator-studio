import { getBudgetDateKey, getNextAsiaKolkataMidnightIso } from '@creatiq/shared';
import { env } from '../../config/env.js';
import { query, withTransaction } from '../../db/pool.js';
import { AppError } from '../../middleware/errorHandler.js';

const MICROS_PER_USD = 1_000_000;

function toMicroUsd(usd: number): number {
  return Math.round(usd * MICROS_PER_USD);
}

function fromMicroUsd(micros: number): number {
  return Number((micros / MICROS_PER_USD).toFixed(6));
}

export function assertAiGenerationEnabled(): void {
  if (!env.AI_GENERATION_ENABLED) {
    throw new AppError(
      503,
      'AI_GENERATION_DISABLED',
      'AI generation is currently turned off by the system kill switch',
    );
  }
}

export interface ReserveBudgetInput {
  userId: string;
  jobId: string | null;
  jobStageId: string | null;
  provider: string;
  model: string;
  operation: string;
  maxPossibleCostUsd: number;
  now?: Date;
}

export interface ReservedBudgetRecord {
  usageRecordId: string;
  usageDateIst: string;
  reservedCostUsd: number;
  userSpentAfterReserveUsd: number;
  globalSpentAfterReserveUsd: number;
}

export interface BudgetSummaryDto {
  aiGenerationEnabled: boolean;
  timezone: string;
  usageDateIst: string;
  nextResetAt: string;
  userCapUsd: number;
  globalCapUsd: number;
  userSpentUsd: number;
  userRemainingUsd: number;
  globalSpentUsd: number;
  globalRemainingUsd: number;
}

/**
 * Atomically checks user + global daily USD caps (and kill switch) inside a serialized
 * per-day PostgreSQL advisory lock, refusing calls if budget check errors (fail-closed).
 */
export async function reserveDailyAiBudget(
  input: ReserveBudgetInput,
): Promise<ReservedBudgetRecord> {
  assertAiGenerationEnabled();

  if (!Number.isFinite(input.maxPossibleCostUsd) || input.maxPossibleCostUsd < 0) {
    throw new AppError(400, 'INVALID_COST_ESTIMATE', 'Invalid maximum cost estimate');
  }

  const now = input.now ?? new Date();
  const usageDateIst = getBudgetDateKey(now, env.BUDGET_TIMEZONE);
  const reserveMicros = toMicroUsd(input.maxPossibleCostUsd);
  const userCapMicros = toMicroUsd(env.MAX_DAILY_USER_COST_USD);
  const globalCapMicros = toMicroUsd(env.MAX_DAILY_GLOBAL_COST_USD);

  let reservation: ReservedBudgetRecord;
  try {
    reservation = await withTransaction(async (client) => {
      // Serialize concurrent daily budget checks for this Asia/Kolkata date bucket
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `creatiq_daily_budget:${usageDateIst}`,
      ]);

      const totalsRes = await client.query<{
        user_spent: string;
        global_spent: string;
      }>(
        `
        SELECT
          COALESCE(SUM(effective_cost_usd) FILTER (WHERE user_id = $1), 0)::text AS user_spent,
          COALESCE(SUM(effective_cost_usd), 0)::text AS global_spent
        FROM usage_records
        WHERE usage_date_ist = $2::date
          AND status <> 'released'
        `,
        [input.userId, usageDateIst],
      );

      const userSpentMicros = toMicroUsd(
        Number.parseFloat(totalsRes.rows[0]?.user_spent ?? '0'),
      );
      const globalSpentMicros = toMicroUsd(
        Number.parseFloat(totalsRes.rows[0]?.global_spent ?? '0'),
      );

      if (userSpentMicros + reserveMicros > userCapMicros) {
        throw new AppError(
          429,
          'USER_DAILY_BUDGET_EXCEEDED',
          `Daily per-user spend cap ($${env.MAX_DAILY_USER_COST_USD.toFixed(2)}) reached for ${usageDateIst}`,
        );
      }

      if (globalSpentMicros + reserveMicros > globalCapMicros) {
        throw new AppError(
          429,
          'GLOBAL_DAILY_BUDGET_EXCEEDED',
          `Daily global platform spend cap ($${env.MAX_DAILY_GLOBAL_COST_USD.toFixed(2)}) reached for ${usageDateIst}`,
        );
      }

      const insertRes = await client.query<{ id: string }>(
        `
        INSERT INTO usage_records (
          user_id, job_id, job_stage_id, usage_date_ist,
          provider, model, operation, status, reserved_cost_usd
        )
        VALUES ($1, $2, $3, $4::date, $5, $6, $7, 'reserved', $8)
        RETURNING id
        `,
        [
          input.userId,
          input.jobId,
          input.jobStageId,
          usageDateIst,
          input.provider,
          input.model,
          input.operation,
          fromMicroUsd(reserveMicros),
        ],
      );

      const insertedId = insertRes.rows[0]?.id;
      if (!insertedId) {
        throw new Error('Failed to create budget reservation record');
      }

      return {
        usageRecordId: insertedId,
        usageDateIst,
        reservedCostUsd: fromMicroUsd(reserveMicros),
        userSpentAfterReserveUsd: fromMicroUsd(userSpentMicros + reserveMicros),
        globalSpentAfterReserveUsd: fromMicroUsd(globalSpentMicros + reserveMicros),
      };
    });
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(
      503,
      'BUDGET_CHECK_UNAVAILABLE',
      'Unable to verify daily AI budget; refusing call to prevent unbudgeted spend',
    );
  }

  return reservation;
}

export async function settleUsageRecordToActual(
  usageRecordId: string,
  params: {
    actualCostUsd: number;
    inputTokens?: number;
    outputTokens?: number;
    audioChars?: number;
  },
): Promise<void> {
  await query(
    `
    UPDATE usage_records
    SET status = 'settled',
        actual_cost_usd = $2,
        input_tokens = $3,
        output_tokens = $4,
        audio_chars = $5,
        settled_at = NOW()
    WHERE id = $1
      AND status = 'reserved'
    `,
    [
      usageRecordId,
      fromMicroUsd(toMicroUsd(Math.max(0, params.actualCostUsd))),
      params.inputTokens ?? null,
      params.outputTokens ?? null,
      params.audioChars ?? null,
    ],
  );
}

/**
 * Marks a timed-out / unknown provider invocation as 'unknown', intentionally leaving
 * reserved_cost_usd counted in effective_cost_usd against daily caps.
 */
export async function markUsageRecordUnknown(usageRecordId: string): Promise<void> {
  await query(
    `
    UPDATE usage_records
    SET status = 'unknown',
        settled_at = NOW()
    WHERE id = $1
      AND status = 'reserved'
    `,
    [usageRecordId],
  );
}

export async function releaseUsageRecord(usageRecordId: string): Promise<void> {
  await query(
    `
    UPDATE usage_records
    SET status = 'released',
        actual_cost_usd = 0,
        settled_at = NOW()
    WHERE id = $1
      AND status = 'reserved'
    `,
    [usageRecordId],
  );
}

export async function getDailyBudgetSummary(
  userId: string,
  now: Date = new Date(),
): Promise<BudgetSummaryDto> {
  const usageDateIst = getBudgetDateKey(now, env.BUDGET_TIMEZONE);
  const res = await query<{ user_spent: string; global_spent: string }>(
    `
    SELECT
      COALESCE(SUM(effective_cost_usd) FILTER (WHERE user_id = $1), 0)::text AS user_spent,
      COALESCE(SUM(effective_cost_usd), 0)::text AS global_spent
    FROM usage_records
    WHERE usage_date_ist = $2::date
      AND status <> 'released'
    `,
    [userId, usageDateIst],
  );

  const userSpent = Number.parseFloat(res.rows[0]?.user_spent ?? '0');
  const globalSpent = Number.parseFloat(res.rows[0]?.global_spent ?? '0');

  return {
    aiGenerationEnabled: env.AI_GENERATION_ENABLED,
    timezone: env.BUDGET_TIMEZONE,
    usageDateIst,
    nextResetAt: getNextAsiaKolkataMidnightIso(now),
    userCapUsd: env.MAX_DAILY_USER_COST_USD,
    globalCapUsd: env.MAX_DAILY_GLOBAL_COST_USD,
    userSpentUsd: userSpent,
    userRemainingUsd: Math.max(0, fromMicroUsd(toMicroUsd(env.MAX_DAILY_USER_COST_USD - userSpent))),
    globalSpentUsd: globalSpent,
    globalRemainingUsd: Math.max(
      0,
      fromMicroUsd(toMicroUsd(env.MAX_DAILY_GLOBAL_COST_USD - globalSpent)),
    ),
  };
}
