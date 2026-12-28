import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { requireTestDatabase } from '../lib/requireTestDatabase.mjs';

if (process.env.ALLOW_LIVE_GEMINI_TEST !== 'true') {
  throw new Error(
    'Refusing live Gemini API call: set ALLOW_LIVE_GEMINI_TEST=true explicitly to run this capped verification.',
  );
}

requireTestDatabase();

// Enforce hard $0.25 cap and real gemini-3.5-flash-lite provider before loading env
process.env.AI_TEXT_PROVIDER = 'gemini';
process.env.GEMINI_TEXT_MODEL = 'gemini-3.5-flash-lite';
process.env.MAX_DAILY_USER_COST_USD = '0.25';
process.env.AI_GENERATION_ENABLED = 'true';

const { env } = await import('../../apps/api/dist/config/env.js');
assert.equal(env.GEMINI_TEXT_MODEL, 'gemini-3.5-flash-lite');
assert.equal(env.MAX_DAILY_USER_COST_USD, 0.25);

const { closePool, query } = await import('../../apps/api/dist/db/pool.js');
const { closeQueueConnections } = await import('../../apps/api/dist/queue/redis.js');
const { hashPassword } = await import('../../apps/api/dist/lib/password.js');
const {
  approveScriptVersion,
  approveStoryboardVersion,
  getProjectStudioState,
  triggerGenerateScriptJob,
  triggerGenerateStoryboardJob,
} = await import('../../apps/api/dist/modules/studio/studio.service.js');
const { GeminiTextProvider } = await import('../../apps/worker/dist/lib/textProvider.js');
const { executeStudioJob } = await import(
  '../../apps/worker/dist/jobs/studioPipelineWorker.js'
);
const workerPool = await import('../../apps/worker/dist/db/pool.js');

const runId = crypto.randomBytes(4).toString('hex');
const testEmail = `live_gemini_${runId}@example.com`;
const capturedUsage = [];

const realProvider = new GeminiTextProvider('gemini-3.5-flash-lite');
const tappedProvider = {
  providerName: realProvider.providerName,
  modelName: realProvider.modelName,
  async enhanceBrief(brief, opts) {
    const res = await realProvider.enhanceBrief(brief, opts);
    capturedUsage.push({ stage: 'P2', attempt: opts.attempt, ...res.usage });
    return res;
  },
  async generateScript(brief, enhancedBrief, opts) {
    const res = await realProvider.generateScript(brief, enhancedBrief, opts);
    capturedUsage.push({ stage: 'P3', attempt: opts.attempt, ...res.usage });
    return res;
  },
  async generateStoryboard(brief, script, opts) {
    const res = await realProvider.generateStoryboard(brief, script, opts);
    capturedUsage.push({ stage: 'P4', attempt: opts.attempt, ...res.usage });
    return res;
  },
};

const fakeEnqueue = async (job) => `live-eval-${job.id}-${job.currentStage}`;

try {
  await query(`DELETE FROM usage_records WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'live_gemini_%')`);
  await query(`DELETE FROM users WHERE email LIKE 'live_gemini_%'`);

  const pwHash = await hashPassword('LiveGeminiCap025!');
  const userRes = await query(
    `INSERT INTO users (email, password_hash, is_verified, verified_at) VALUES ($1, $2, TRUE, NOW()) RETURNING id`,
    [testEmail, pwHash],
  );
  const userId = userRes.rows[0].id;

  const projRes = await query(
    `
    INSERT INTO projects (
      user_id, project_type, title, topic, context,
      duration_preset_sec, aspect_ratio, visual_style, language
    )
    VALUES (
      $1,
      'video_reel',
      'Desk Stretches Reel',
      '30-second reel: 3 desk stretches for office workers',
      'Simple, safe desk-side posture stretches office workers can follow in 30 seconds.',
      30,
      '9:16',
      'minimalist',
      'en'
    )
    RETURNING id
    `,
    [userId],
  );
  const projectId = projRes.rows[0].id;

  // 1. brief -> enhanced brief (P2) + script (P3)
  const scriptJob = await triggerGenerateScriptJob(userId, projectId, `live-script-${runId}`, {
    enqueueFn: fakeEnqueue,
  });
  const scriptRun = await executeStudioJob(scriptJob.job.id, { provider: tappedProvider });
  assert.equal(scriptRun.status, 'AWAITING_SCRIPT_APPROVAL');

  const stateAfterScript = await getProjectStudioState(userId, projectId);
  assert.equal(stateAfterScript.scripts.length, 1);
  const scriptV1 = stateAfterScript.scripts[0];

  // 2. approve script
  const approvedScript = await approveScriptVersion(userId, projectId, scriptV1.id);
  assert.equal(approvedScript.script.isApproved, true);

  // 3. storyboard (P4)
  const boardJob = await triggerGenerateStoryboardJob(userId, projectId, `live-board-${runId}`, {
    enqueueFn: fakeEnqueue,
  });
  const boardRun = await executeStudioJob(boardJob.job.id, { provider: tappedProvider });
  assert.equal(boardRun.status, 'AWAITING_STORYBOARD_APPROVAL');

  const stateAfterBoard = await getProjectStudioState(userId, projectId);
  assert.equal(stateAfterBoard.storyboards.length, 1);
  const boardV1 = stateAfterBoard.storyboards[0];

  // 4. approve storyboard -> STOP
  const approvedBoard = await approveStoryboardVersion(userId, projectId, boardV1.id);
  assert.equal(approvedBoard.isApproved, true);

  // Query authoritative usage_records ledger from DB
  const usageRows = await query(
    `
    SELECT
      operation, status, provider, model,
      reserved_cost_usd::text, actual_cost_usd::text, effective_cost_usd::text,
      input_tokens, output_tokens
    FROM usage_records
    WHERE user_id = $1
    ORDER BY created_at ASC
    `,
    [userId],
  );

  let totalActualUsd = 0;
  let totalReservedUsd = 0;
  for (const r of usageRows.rows) {
    assert.equal(r.status, 'settled');
    totalActualUsd += Number.parseFloat(r.actual_cost_usd);
    totalReservedUsd += Number.parseFloat(r.reserved_cost_usd);
  }
  assert.ok(
    totalActualUsd <= 0.25,
    `Live test exceeded $0.25 cap: actual=${totalActualUsd}`,
  );
  assert.ok(
    totalReservedUsd <= 0.25,
    `Live test reserved cost exceeded $0.25 cap: reserved=${totalReservedUsd}`,
  );

  console.log('=== LIVE GEMINI REPORT (DATABASE_URL_TEST) ===');
  console.log(
    JSON.stringify(
      {
        model: env.GEMINI_TEXT_MODEL,
        hardCapUsd: env.MAX_DAILY_USER_COST_USD,
        totalReservedUsd: Number(totalReservedUsd.toFixed(6)),
        totalActualUsd: Number(totalActualUsd.toFixed(6)),
        enhancedBrief: stateAfterScript.latestEnhancedBrief,
        script: {
          version: scriptV1.version,
          title: scriptV1.title,
          hook: scriptV1.hook,
          body: scriptV1.body,
          cta: scriptV1.cta,
          fullNarration: scriptV1.fullNarration,
          estimatedDurationSec: scriptV1.estimatedDurationSec,
          wordCount: scriptV1.wordCount,
          isApproved: approvedScript.script.isApproved,
        },
        storyboard: {
          version: approvedBoard.version,
          totalDurationSec: approvedBoard.totalDurationSec,
          sceneCount: approvedBoard.sceneCount,
          isApproved: approvedBoard.isApproved,
          scenes: approvedBoard.scenes.map((s) => ({
            sceneOrder: s.sceneOrder,
            motionPreset: s.motionPreset,
            estimatedDurationSec: s.estimatedDurationSec,
            narrationText: s.narrationText,
            visualPrompt: s.visualPrompt,
          })),
        },
        stageTokensAndCosts: capturedUsage.map((t, i) => ({
          ...t,
          dbReservedCostUsd: Number.parseFloat(usageRows.rows[i]?.reserved_cost_usd ?? '0'),
          dbActualCostUsd: Number.parseFloat(usageRows.rows[i]?.actual_cost_usd ?? '0'),
        })),
      },
      null,
      2,
    ),
  );
  console.log('[PASS] Live Gemini flow succeeded cleanly under $0.25 cap');
} finally {
  await query(`DELETE FROM usage_records WHERE user_id IN (SELECT id FROM users WHERE email = $1)`, [
    testEmail,
  ]);
  await query(`DELETE FROM users WHERE email = $1`, [testEmail]);
  await Promise.allSettled([closeQueueConnections(), closePool(), workerPool.closePool()]);
}
