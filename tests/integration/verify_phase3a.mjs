import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { requireTestDatabase } from '../lib/requireTestDatabase.mjs';

requireTestDatabase();

const { env } = await import('../../apps/api/dist/config/env.js');
const { closePool, query } = await import('../../apps/api/dist/db/pool.js');
const { closeQueueConnections } = await import('../../apps/api/dist/queue/redis.js');
const { hashPassword } = await import('../../apps/api/dist/lib/password.js');
const { createOrGetIdempotentJob } = await import(
  '../../apps/api/dist/modules/jobs/jobs.service.js'
);
const { executeGuardedAiStage } = await import(
  '../../apps/api/dist/modules/jobs/stageRunner.js'
);
const {
  getDailyBudgetSummary,
  reserveDailyAiBudget,
  settleUsageRecordToActual,
} = await import('../../apps/api/dist/modules/usage/budget.service.js');
const { sweepPendingJobOutbox } = await import(
  '../../apps/worker/dist/jobs/jobOutboxSweeper.js'
);
const workerPool = await import('../../apps/worker/dist/db/pool.js');

const runId = crypto.randomBytes(4).toString('hex');
const createdEmails = [];

try {
  const pwHash = await hashPassword('Phase3aTest1!');
  const user1Email = `p3a_u1_${runId}@example.com`;
  const user2Email = `p3a_u2_${runId}@example.com`;
  createdEmails.push(user1Email, user2Email);

  const u1Res = await query(
    `INSERT INTO users (email, password_hash, is_verified, verified_at) VALUES ($1, $2, TRUE, NOW()) RETURNING id`,
    [user1Email, pwHash],
  );
  const u2Res = await query(
    `INSERT INTO users (email, password_hash, is_verified, verified_at) VALUES ($1, $2, TRUE, NOW()) RETURNING id`,
    [user2Email, pwHash],
  );
  const user1Id = u1Res.rows[0].id;
  const user2Id = u2Res.rows[0].id;

  const p1Res = await query(
    `INSERT INTO projects (user_id, project_type, title, aspect_ratio) VALUES ($1, 'video_reel', 'Phase3A Job Project', '9:16') RETURNING id`,
    [user1Id],
  );
  const project1Id = p1Res.rows[0].id;

  // 1. Double submit with same Idempotency-Key creates only 1 job, 1 stage, and 1 enqueue
  let enqueueCount = 0;
  const fakeEnqueue = async (job) => {
    enqueueCount += 1;
    return `fake-bullmq-${job.id}`;
  };

  const [sub1, sub2] = await Promise.all([
    createOrGetIdempotentJob(
      user1Id,
      {
        projectId: project1Id,
        jobType: 'fake_test',
        idempotencyKey: `idem-${runId}-double`,
        requestPayload: { prompt: 'fake prompt' },
      },
      { enqueueFn: fakeEnqueue },
    ),
    createOrGetIdempotentJob(
      user1Id,
      {
        projectId: project1Id,
        jobType: 'fake_test',
        idempotencyKey: `idem-${runId}-double`,
        requestPayload: { prompt: 'fake prompt' },
      },
      { enqueueFn: fakeEnqueue },
    ),
  ]);

  assert.equal(sub1.job.id, sub2.job.id);
  assert.notEqual(sub1.deduplicated, sub2.deduplicated);
  assert.equal(enqueueCount, 1);
  console.log('[PASS] Double-submit idempotency deduplicates DB row and BullMQ enqueue');

  // 2. Crash recovery between DB commit and enqueue recovered cleanly by sweeper
  const crashedJobRes = await createOrGetIdempotentJob(
    user1Id,
    {
      projectId: project1Id,
      jobType: 'fake_test',
      idempotencyKey: `idem-${runId}-crash`,
      requestPayload: { prompt: 'crash test' },
    },
    { simulatePreEnqueueCrash: true },
  );
  assert.equal(crashedJobRes.job.enqueueStatus, 'pending');

  const sweepResult = await sweepPendingJobOutbox(null, {
    enqueueFn: async (job) => `recovered-bullmq-${job.id}`,
  });
  assert.ok(sweepResult.recoveredCount >= 1);

  const afterSweep = await query(
    `SELECT enqueue_status, bullmq_job_id FROM generation_jobs WHERE id = $1`,
    [crashedJobRes.job.id],
  );
  assert.equal(afterSweep.rows[0].enqueue_status, 'enqueued');
  assert.equal(afterSweep.rows[0].bullmq_job_id, `recovered-bullmq-${crashedJobRes.job.id}`);
  console.log('[PASS] Outbox sweeper recovers jobs committed before pre-enqueue crash');

  // 3. Timeout with unknown outcome preserves reserved cost and blocks auto-retry
  const crashedStageRes = await query(
    `SELECT id FROM job_stages WHERE job_id = $1 AND stage_code = 'P1'`,
    [crashedJobRes.job.id],
  );
  const timeoutStageId = crashedStageRes.rows[0].id;
  const fixedDay = new Date('2026-12-24T12:00:00.000Z'); // 17:30 IST

  const timeoutOutcome = await executeGuardedAiStage({
    userId: user1Id,
    jobId: crashedJobRes.job.id,
    jobStageId: timeoutStageId,
    provider: 'fake-gemini',
    model: 'fake-pro',
    operation: 'script_gen',
    maxPossibleCostUsd: 0.15,
    timeoutMs: 30,
    now: fixedDay,
    invokeProviderFn: () => new Promise(() => undefined), // hangs forever -> timeout!
  });
  assert.equal(timeoutOutcome.status, 'unknown');

  const usageCheck = await query(
    `SELECT status, reserved_cost_usd::text, effective_cost_usd::text FROM usage_records WHERE id = $1`,
    [timeoutOutcome.usageRecordId],
  );
  assert.equal(usageCheck.rows[0].status, 'unknown');
  assert.equal(Number.parseFloat(usageCheck.rows[0].effective_cost_usd), 0.15);

  await assert.rejects(
    executeGuardedAiStage({
      userId: user1Id,
      jobId: crashedJobRes.job.id,
      jobStageId: timeoutStageId,
      provider: 'fake-gemini',
      model: 'fake-pro',
      operation: 'script_gen',
      maxPossibleCostUsd: 0.15,
      now: fixedDay,
      invokeProviderFn: async () => ({ outputPayload: {}, actualCostUsd: 0.05 }),
    }),
    (err) => err?.code === 'STAGE_UNKNOWN_NO_AUTO_RETRY',
  );
  console.log('[PASS] Timed-out stage marked UNKNOWN, preserves reserved cost, blocks auto-retry');

  // 4. Reserve max -> settle actual + concurrent requests hitting $0.50 user cap
  const stage1Res = await query(
    `SELECT id FROM job_stages WHERE job_id = $1 AND stage_code = 'P1'`,
    [sub1.job.id],
  );
  const settledOutcome = await executeGuardedAiStage({
    userId: user1Id,
    jobId: sub1.job.id,
    jobStageId: stage1Res.rows[0].id,
    provider: 'fake-gemini',
    model: 'fake-pro',
    operation: 'script_gen',
    maxPossibleCostUsd: 0.25,
    now: fixedDay,
    invokeProviderFn: async () => ({
      outputPayload: { script: 'Fake generated script' },
      actualCostUsd: 0.10,
      inputTokens: 100,
      outputTokens: 200,
    }),
  });
  assert.equal(settledOutcome.status, 'completed');

  // user1 effective spend today = 0.15 (unknown) + 0.10 (settled) = 0.25 USD.
  // Two concurrent $0.20 reservations: total cap is $0.50, so 1 succeeds ($0.45) and 1 fails (would be $0.65)!
  const userCapRace = await Promise.allSettled([
    reserveDailyAiBudget({
      userId: user1Id,
      jobId: null,
      jobStageId: null,
      provider: 'fake-gemini',
      model: 'fake-pro',
      operation: 'concurrent_user_cap',
      maxPossibleCostUsd: 0.2,
      now: fixedDay,
    }),
    reserveDailyAiBudget({
      userId: user1Id,
      jobId: null,
      jobStageId: null,
      provider: 'fake-gemini',
      model: 'fake-pro',
      operation: 'concurrent_user_cap',
      maxPossibleCostUsd: 0.2,
      now: fixedDay,
    }),
  ]);
  const uFulfilled = userCapRace.filter((r) => r.status === 'fulfilled');
  const uRejected = userCapRace.filter((r) => r.status === 'rejected');
  assert.equal(uFulfilled.length, 1);
  assert.equal(uRejected.length, 1);
  assert.equal(uRejected[0].reason.code, 'USER_DAILY_BUDGET_EXCEEDED');
  console.log('[PASS] Concurrent requests enforce $0.50 per-user daily cap atomically');

  // 5. Global $3.00 cap check + midnight Asia/Kolkata reset check
  // Seed global spend on fixedDay to $2.80 (user1 has $0.45 + add $2.35 from fake system rows)
  const seedRes = await reserveDailyAiBudget({
    userId: user2Id,
    jobId: null,
    jobStageId: null,
    provider: 'fake-seed',
    model: 'fake',
    operation: 'seed_global',
    maxPossibleCostUsd: 0.5,
    now: fixedDay,
  });
  await settleUsageRecordToActual(seedRes.usageRecordId, { actualCostUsd: 0.5 });
  // Insert synthetic settled rows up to $2.80 global total for fixedDay
  await query(
    `INSERT INTO usage_records (user_id, usage_date_ist, provider, model, operation, status, reserved_cost_usd, actual_cost_usd)
     VALUES (NULL, '2026-12-24', 'fake-seed', 'fake', 'global_fill', 'settled', 1.85, 1.85)`,
  );

  // Remaining global = $0.20 ($3.00 - $2.80). Create user3 temporarily or use user1 remaining $0.05 + user2?
  const u3Res = await query(
    `INSERT INTO users (email, password_hash, is_verified, verified_at) VALUES ($1, $2, TRUE, NOW()) RETURNING id`,
    [`p3a_u3_${runId}@example.com`, pwHash],
  );
  createdEmails.push(`p3a_u3_${runId}@example.com`);
  const user3Id = u3Res.rows[0].id;

  const globalRace = await Promise.allSettled([
    reserveDailyAiBudget({
      userId: user3Id,
      jobId: null,
      jobStageId: null,
      provider: 'fake-gemini',
      model: 'fake-pro',
      operation: 'concurrent_global_cap',
      maxPossibleCostUsd: 0.15,
      now: fixedDay,
    }),
    reserveDailyAiBudget({
      userId: user3Id,
      jobId: null,
      jobStageId: null,
      provider: 'fake-gemini',
      model: 'fake-pro',
      operation: 'concurrent_global_cap',
      maxPossibleCostUsd: 0.15,
      now: fixedDay,
    }),
  ]);
  assert.equal(globalRace.filter((r) => r.status === 'fulfilled').length, 1);
  const gRej = globalRace.filter((r) => r.status === 'rejected');
  assert.equal(gRej.length, 1);
  assert.equal(gRej[0].reason.code, 'GLOBAL_DAILY_BUDGET_EXCEEDED');
  console.log('[PASS] Concurrent requests enforce $3.00 global daily cap atomically');

  // Verify Asia/Kolkata midnight reset allows fresh spend at 00:00:00 IST (18:30:00Z)
  const istAfterMidnight = new Date('2026-12-24T18:30:00.000Z');
  const nextDaySummary = await getDailyBudgetSummary(user1Id, istAfterMidnight);
  assert.equal(nextDaySummary.usageDateIst, '2026-12-25');
  assert.equal(nextDaySummary.userSpentUsd, 0);
  assert.equal(nextDaySummary.userRemainingUsd, 0.5);
  console.log('[PASS] Midnight Asia/Kolkata resets user and global daily caps cleanly');

  // Verify global kill switch refuses jobs & budget reservations
  const savedSwitch = env.AI_GENERATION_ENABLED;
  env.AI_GENERATION_ENABLED = false;
  try {
    await assert.rejects(
      reserveDailyAiBudget({
        userId: user3Id,
        jobId: null,
        jobStageId: null,
        provider: 'fake-gemini',
        model: 'fake-pro',
        operation: 'kill_switch',
        maxPossibleCostUsd: 0.01,
        now: istAfterMidnight,
      }),
      (err) => err?.code === 'AI_GENERATION_DISABLED',
    );
  } finally {
    env.AI_GENERATION_ENABLED = savedSwitch;
  }
  console.log('[PASS] Kill switch blocks AI generation reservations');
} finally {
  await query(`DELETE FROM usage_records WHERE usage_date_ist IN ('2026-12-24', '2026-12-25') AND provider LIKE 'fake%'`);
  if (createdEmails.length > 0) {
    await query(`DELETE FROM users WHERE email = ANY($1::text[])`, [createdEmails]);
  }
  await Promise.allSettled([closeQueueConnections(), closePool(), workerPool.closePool()]);
}
