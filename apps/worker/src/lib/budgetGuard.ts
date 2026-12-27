import { getBudgetDateKey } from '@creatiq/shared';
import { env } from '../config/env.js';
import { query, withTransaction } from '../db/pool.js';

export class WorkerBudgetError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.name = 'WorkerBudgetError';
  }
}

function toMicroUsd(usd: number): number {
  if (!Number.isFinite(usd) || usd < 0) return 0;
  return Math.round(usd * 1_000_000);
}

function fromMicroUsd(micros: number): number {
  return Math.round(micros) / 1_000_000;
}

export function assertWorkerAiEnabled(): void {
  if (!env.AI_GENERATION_ENABLED) {
    throw new WorkerBudgetError(
      503,
      'AI_GENERATION_DISABLED',
      'AI generation is currently disabled by operator kill switch',
    );
  }
}

export interface WorkerBudgetReservation {
  usageRecordId: string;
  usageDateIst: string;
  reservedCostUsd: number;
}

export async function reserveWorkerAiBudget(input: {
  userId: string;
  jobId: string;
  jobStageId: string;
  provider: string;
  model: string;
  operation: string;
  maxPossibleCostUsd: number;
  now?: Date;
}): Promise<WorkerBudgetReservation> {
  assertWorkerAiEnabled();

  const reserveMicros = toMicroUsd(input.maxPossibleCostUsd);
  const userCapMicros = toMicroUsd(env.MAX_DAILY_USER_COST_USD);
  const globalCapMicros = toMicroUsd(env.MAX_DAILY_GLOBAL_COST_USD);
  const usageDateIst = getBudgetDateKey(input.now ?? new Date(), env.BUDGET_TIMEZONE);

  try {
    return await withTransaction(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `creatiq_daily_budget:${usageDateIst}`,
      ]);

      const totalsRes = await client.query<{ user_spent: string; global_spent: string }>(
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

      const userSpentMicros = toMicroUsd(Number.parseFloat(totalsRes.rows[0]?.user_spent ?? '0'));
      const globalSpentMicros = toMicroUsd(
        Number.parseFloat(totalsRes.rows[0]?.global_spent ?? '0'),
      );

      if (userSpentMicros + reserveMicros > userCapMicros) {
        throw new WorkerBudgetError(
          429,
          'USER_DAILY_BUDGET_EXCEEDED',
          `Daily per-user spend cap ($${env.MAX_DAILY_USER_COST_USD.toFixed(2)}) reached for ${usageDateIst}`,
        );
      }

      if (globalSpentMicros + reserveMicros > globalCapMicros) {
        throw new WorkerBudgetError(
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

      const usageRecordId = insertRes.rows[0]?.id;
      if (!usageRecordId) {
        throw new Error('Failed to create worker usage reservation');
      }

      return {
        usageRecordId,
        usageDateIst,
        reservedCostUsd: fromMicroUsd(reserveMicros),
      };
    });
  } catch (err) {
    if (err instanceof WorkerBudgetError) throw err;
    throw new WorkerBudgetError(
      503,
      'BUDGET_CHECK_UNAVAILABLE',
      'Unable to verify daily AI budget; refusing call to prevent unbudgeted spend',
    );
  }
}

export async function settleWorkerUsageToActual(
  usageRecordId: string,
  params: { actualCostUsd: number; inputTokens?: number; outputTokens?: number },
): Promise<void> {
  await query(
    `
    UPDATE usage_records
    SET status = 'settled',
        actual_cost_usd = $2,
        input_tokens = $3,
        output_tokens = $4,
        settled_at = NOW()
    WHERE id = $1 AND status = 'reserved'
    `,
    [
      usageRecordId,
      fromMicroUsd(toMicroUsd(Math.max(0, params.actualCostUsd))),
      params.inputTokens ?? null,
      params.outputTokens ?? null,
    ],
  );
}

export async function markWorkerUsageUnknown(usageRecordId: string): Promise<void> {
  await query(
    `
    UPDATE usage_records
    SET status = 'unknown',
        settled_at = NOW()
    WHERE id = $1 AND status = 'reserved'
    `,
    [usageRecordId],
  );
}

export async function releaseWorkerUsage(usageRecordId: string): Promise<void> {
  await query(
    `
    UPDATE usage_records
    SET status = 'released',
        actual_cost_usd = 0,
        settled_at = NOW()
    WHERE id = $1 AND status = 'reserved'
    `,
    [usageRecordId],
  );
}
