import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { requireTestDatabase } from '../lib/requireTestDatabase.mjs';

requireTestDatabase();

// Point storage to an isolated verification subdirectory before importing compiled modules
const testStorageRoot = path.resolve(process.cwd(), 'test-results/verify_phase2_storage');
process.env.STORAGE_ROOT = testStorageRoot;
process.env.STORAGE_DRIVER = 'local';

const shared = await import('../../packages/shared/dist/index.js');
const { env } = await import('../../apps/api/dist/config/env.js');
const { checkPostgresHealth, closePool, query } = await import(
  '../../apps/api/dist/db/pool.js'
);
const { closeQueueConnections } = await import('../../apps/api/dist/queue/redis.js');
const { hashPassword, verifyPassword } = await import('../../apps/api/dist/lib/password.js');
const { resolveSafeStoragePath } = await import('../../apps/api/dist/lib/storage.js');
const { createApp } = await import('../../apps/api/dist/app.js');
const workerCleanup = await import('../../apps/worker/dist/jobs/storageCleanupWorker.js');
const workerPool = await import('../../apps/worker/dist/db/pool.js');

const runId = crypto.randomBytes(4).toString('hex');
const createdEmails = [];
const createdOutboxIds = [];
const ORIGIN = new URL(env.WEB_URL).origin;

function parseCookies(setCookieHeaders) {
  const jar = {};
  for (const header of setCookieHeaders || []) {
    const first = header.split(';')[0];
    const eq = first.indexOf('=');
    if (eq > 0) {
      jar[first.slice(0, eq)] = decodeURIComponent(first.slice(eq + 1));
    }
  }
  return jar;
}

function serializeCookies(jar) {
  return Object.entries(jar)
    .filter(([, v]) => Boolean(v))
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('; ');
}

async function reqJson(baseUrl, route, options = {}) {
  const res = await fetch(`${baseUrl}${route}`, options);
  const body = await res.json().catch(() => null);
  const setCookies =
    typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return { status: res.status, headers: res.headers, body, cookies: parseCookies(setCookies) };
}

const results = [];
async function runTest(name, fn) {
  try {
    await fn();
    results.push({ name, status: 'PASS' });
    console.log(`[PASS] ${name}`);
  } catch (err) {
    results.push({ name, status: 'FAIL', error: err instanceof Error ? err.message : String(err) });
    console.error(`[FAIL] ${name}:`, err);
  }
}

await fs.rm(testStorageRoot, { recursive: true, force: true });
await fs.mkdir(testStorageRoot, { recursive: true });

// 1. Production safety env checks
await runTest('Env validation blocks EMAIL_MOCK_MODE=true and non-HTTPS/localhost EMAIL_SERVICE_URL in production', async () => {
  assert.throws(() =>
    shared.parseApiEnv({
      NODE_ENV: 'production',
      DATABASE_URL: process.env.DATABASE_URL,
      SESSION_SECRET: 'production-super-strong-secret-key-98765',
      EMAIL_MOCK_MODE: 'true',
      EMAIL_SERVICE_URL: 'https://otp-microservise.vercel.app',
    }),
  );
  assert.throws(() =>
    shared.parseApiEnv({
      NODE_ENV: 'production',
      DATABASE_URL: process.env.DATABASE_URL,
      SESSION_SECRET: 'production-super-strong-secret-key-98765',
      EMAIL_MOCK_MODE: 'false',
      EMAIL_SERVICE_URL: '',
    }),
  );
  assert.throws(() =>
    shared.parseApiEnv({
      NODE_ENV: 'production',
      DATABASE_URL: process.env.DATABASE_URL,
      SESSION_SECRET: 'production-super-strong-secret-key-98765',
      EMAIL_MOCK_MODE: 'false',
      EMAIL_SERVICE_URL: 'http://otp-microservise.vercel.app',
    }),
  );
  assert.throws(() =>
    shared.parseApiEnv({
      NODE_ENV: 'production',
      DATABASE_URL: process.env.DATABASE_URL,
      SESSION_SECRET: 'production-super-strong-secret-key-98765',
      EMAIL_MOCK_MODE: 'false',
      EMAIL_SERVICE_URL: 'https://localhost:5001',
    }),
  );
  assert.throws(() =>
    shared.parseApiEnv({
      NODE_ENV: 'production',
      DATABASE_URL: process.env.DATABASE_URL,
      SESSION_SECRET: 'production-super-strong-secret-key-98765',
      EMAIL_MOCK_MODE: 'false',
      EMAIL_SERVICE_URL: 'https://127.0.0.1:5001',
    }),
  );
});

// 2. Argon2id hashing check
await runTest('Argon2id PHC hashing and timing-safe verification', async () => {
  const hash = await hashPassword('CreatorPass99!');
  assert.match(hash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.equal(await verifyPassword('CreatorPass99!', hash), true);
  assert.equal(await verifyPassword('WrongPass99!', hash), false);
});

// 3. Path traversal rejection
await runTest('Storage containment guard blocks path traversal', async () => {
  for (const unsafe of ['../secret.txt', '/etc/passwd', 'C:\\Windows\\win.ini', 'a/../../b', '']) {
    assert.throws(() => resolveSafeStoragePath(unsafe));
  }
  const safe = resolveSafeStoragePath('users/u1/projects/p1/asset.png');
  assert.ok(safe.startsWith(testStorageRoot));
});

// 4. DB constraints (composite ownership FK, project_type/aspect_ratio, normalized email, storage safe CHECK)
await runTest('PostgreSQL constraints enforce ownership FK, project aspect ratios, and email normalization', async () => {
  assert.equal(await checkPostgresHealth(), 'up');
  const hash = await hashPassword('ConstraintPass1');
  const u1Email = `db_u1_${runId}@example.com`;
  const u2Email = `db_u2_${runId}@example.com`;
  createdEmails.push(u1Email, u2Email);

  // Unnormalized email rejected
  await assert.rejects(
    query(`INSERT INTO users (email, password_hash) VALUES ($1, $2)`, ['Upper@Example.com', hash]),
  );

  // Non-argon2id hash rejected
  await assert.rejects(
    query(`INSERT INTO users (email, password_hash) VALUES ($1, $2)`, [u1Email, '$2b$10$invalid']),
  );

  const u1 = await query(
    `INSERT INTO users (email, password_hash, is_verified, verified_at) VALUES ($1, $2, TRUE, NOW()) RETURNING id`,
    [u1Email, hash],
  );
  const u2 = await query(
    `INSERT INTO users (email, password_hash, is_verified, verified_at) VALUES ($1, $2, TRUE, NOW()) RETURNING id`,
    [u2Email, hash],
  );
  const u1Id = u1.rows[0].id;
  const u2Id = u2.rows[0].id;

  // Case-insensitive duplicate rejected
  await assert.rejects(
    query(`INSERT INTO users (email, password_hash) VALUES ($1, $2)`, [u1Email.toUpperCase(), hash]),
  );

  // Incompatible project_type & aspect_ratio rejected
  await assert.rejects(
    query(
      `INSERT INTO projects (user_id, project_type, title, aspect_ratio) VALUES ($1, 'instagram_image_post', 'Bad Ratio', '16:9')`,
      [u1Id],
    ),
  );
  await assert.rejects(
    query(
      `INSERT INTO projects (user_id, project_type, title, aspect_ratio) VALUES ($1, 'video_reel', 'Bad Ratio', '4:5')`,
      [u1Id],
    ),
  );

  const p1 = await query(
    `INSERT INTO projects (user_id, project_type, title, aspect_ratio) VALUES ($1, 'video_reel', 'U1 Project', '9:16') RETURNING id`,
    [u1Id],
  );
  const p1Id = p1.rows[0].id;

  // Composite FK prevents User 2 inserting a media asset referencing User 1's project
  await assert.rejects(
    query(
      `INSERT INTO media_assets (user_id, project_id, asset_type, original_filename, mime_type, storage_path, byte_size)
       VALUES ($1, $2, 'user_upload', 'x.png', 'image/png', $3, 128)`,
      [u2Id, p1Id, `users/${u2Id}/projects/${p1Id}/x.png`],
    ),
    (err) => err?.code === '23503',
  );

  // Path traversal CHECK on media_assets
  await assert.rejects(
    query(
      `INSERT INTO media_assets (user_id, project_id, asset_type, original_filename, mime_type, storage_path, byte_size)
       VALUES ($1, $2, 'user_upload', 'x.png', 'image/png', '../escape.png', 128)`,
      [u1Id, p1Id],
    ),
  );
});

// 5. Live Email OTP Microservice reachability + no OTP bypass against real Vercel endpoint
const liveApiServer = createApp().listen(0, '127.0.0.1');
await new Promise((r) => liveApiServer.once('listening', r));
const liveApiUrl = `http://127.0.0.1:${liveApiServer.address().port}`;

await runTest('Live Email OTP Microservice health & non-bypass verification', async () => {
  assert.equal(env.EMAIL_MOCK_MODE, false);
  const healthRes = await fetch('https://otp-microservise.vercel.app/api/health');
  assert.equal(healthRes.status, 200);

  const liveEmail = `creatiq.phase2.test+${runId}@gmail.com`;
  createdEmails.push(liveEmail);

  const reg = await reqJson(liveApiUrl, '/api/v1/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ email: `  ${liveEmail.toUpperCase()}  `, password: 'LiveOtpPass1!' }),
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.data.email, liveEmail);

  const wrongVerify = await reqJson(liveApiUrl, '/api/v1/auth/verify-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ email: liveEmail, otp: '000000' }),
  });
  assert.equal(wrongVerify.status, 400);
  assert.equal(wrongVerify.body.error.code, 'OTP_INVALID');

  const userCheck = await query(`SELECT is_verified FROM users WHERE email = $1`, [liveEmail]);
  assert.equal(userCheck.rows[0].is_verified, false);
});

await new Promise((r) => liveApiServer.close(r));

// 6. Start ephemeral local OTP test server (with same API server handlers pointed at local HTTP OTP responder)
// Note: env.EMAIL_SERVICE_URL was parsed once at startup, so we temporarily mutate env.EMAIL_SERVICE_URL ONLY inside test harness for concurrent/expiry tests!
const issuedOtpByEmail = new Map();
const mockOtpHttp = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  res.setHeader('Content-Type', 'application/json');

  if (req.url === '/api/send-otp') {
    const code = '482913';
    issuedOtpByEmail.set(body.email, code);
    res.end(JSON.stringify({ success: true, message: 'OTP sent', expiresIn: '15m' }));
    return;
  }
  if (req.url === '/api/verify-otp') {
    const expected = issuedOtpByEmail.get(body.email);
    if (expected && body.otp === expected) {
      // Intentionally stateless valid response during TTL window to stress-test our DB concurrency lock!
      res.end(JSON.stringify({ success: true, message: 'OTP verified' }));
    } else {
      res.statusCode = 400;
      res.end(JSON.stringify({ success: false, message: 'Invalid OTP' }));
    }
    return;
  }
  if (req.url === '/api/send-email') {
    res.end(JSON.stringify({ success: true, message: 'Sent' }));
    return;
  }
  res.statusCode = 404;
  res.end(JSON.stringify({ success: false }));
});
await new Promise((r) => mockOtpHttp.listen(0, '127.0.0.1', r));
const savedEmailServiceUrl = env.EMAIL_SERVICE_URL;
env.EMAIL_SERVICE_URL = `http://127.0.0.1:${mockOtpHttp.address().port}`;

const testServer = createApp().listen(0, '127.0.0.1');
await new Promise((r) => testServer.once('listening', r));
const apiUrl = `http://127.0.0.1:${testServer.address().port}`;

try {
  // 6a. Concurrent 2-request OTP consumption race test + email normalization
  let userACookies = {};
  let userBEmail = `userb_${runId}@example.com`;
  let userBCookies = {};

  await runTest('Concurrent dual OTP verification allows strictly 1 winner (409 for second)', async () => {
    const userAEmail = `usera_${runId}@example.com`;
    createdEmails.push(userAEmail);

    const regRes = await reqJson(apiUrl, '/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
      body: JSON.stringify({ email: ` ${userAEmail.toUpperCase()} `, password: 'StrongPass1!' }),
    });
    assert.equal(regRes.status, 201);

    const [v1, v2] = await Promise.all([
      reqJson(apiUrl, '/api/v1/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
        body: JSON.stringify({ email: userAEmail, otp: '482913' }),
      }),
      reqJson(apiUrl, '/api/v1/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
        body: JSON.stringify({ email: userAEmail, otp: '482913' }),
      }),
    ]);

    const statuses = [v1.status, v2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);
    const winner = v1.status === 200 ? v1 : v2;
    const loser = v1.status === 409 ? v1 : v2;
    assert.equal(loser.body.error.code, 'OTP_ALREADY_CONSUMED');
    assert.ok(winner.cookies.creatiq_session);
    assert.ok(winner.cookies.creatiq_csrf);
    userACookies = winner.cookies;

    const sessions = await query(
      `SELECT COUNT(*)::int AS cnt FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE u.email = $1`,
      [userAEmail],
    );
    assert.equal(sessions.rows[0].cnt, 1);
  });

  // 6b. Expired OTP challenge retirement & clean re-issue
  await runTest('Expired OTP is rejected, retired, and allows clean resend re-issue', async () => {
    const expEmail = `expired_${runId}@example.com`;
    createdEmails.push(expEmail);

    await reqJson(apiUrl, '/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
      body: JSON.stringify({ email: expEmail, password: 'ExpirePass1!' }),
    });

    await query(
      `UPDATE auth_otp_challenges SET expires_at = NOW() - INTERVAL '2 minutes' WHERE email = $1 AND purpose = 'register'`,
      [expEmail],
    );

    const expiredVerify = await reqJson(apiUrl, '/api/v1/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
      body: JSON.stringify({ email: expEmail, otp: '482913' }),
    });
    assert.equal(expiredVerify.status, 400);
    assert.equal(expiredVerify.body.error.code, 'OTP_EXPIRED_OR_NOT_FOUND');

    const retiredCheck = await query(
      `SELECT retired_at FROM auth_otp_challenges WHERE email = $1 AND purpose = 'register'`,
      [expEmail],
    );
    assert.ok(retiredCheck.rows[0].retired_at);

    // Resend should now create a fresh active challenge cleanly without partial-index conflict
    const resend = await reqJson(apiUrl, '/api/v1/auth/resend-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
      body: JSON.stringify({ email: expEmail, purpose: 'register' }),
    });
    assert.equal(resend.status, 200);

    const activeCheck = await query(
      `SELECT COUNT(*)::int AS cnt FROM auth_otp_challenges WHERE email = $1 AND purpose = 'register' AND retired_at IS NULL AND consumed_at IS NULL`,
      [expEmail],
    );
    assert.equal(activeCheck.rows[0].cnt, 1);
  });

  // 6c. Origin & CSRF & Session Revocation
  await runTest('Origin check, CSRF check, and password reset session revocation', async () => {
    const badOrigin = await reqJson(apiUrl, '/api/v1/projects', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://malicious.example',
        Cookie: serializeCookies(userACookies),
        'X-CSRF-Token': userACookies.creatiq_csrf,
      },
      body: JSON.stringify({ projectType: 'video_reel', title: 'Evil' }),
    });
    assert.equal(badOrigin.status, 403);
    assert.equal(badOrigin.body.error.code, 'INVALID_ORIGIN');

    const badCsrf = await reqJson(apiUrl, '/api/v1/projects', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: ORIGIN,
        Cookie: serializeCookies(userACookies),
        'X-CSRF-Token': 'wrong-csrf-token-value-123456',
      },
      body: JSON.stringify({ projectType: 'video_reel', title: 'NoCsrf' }),
    });
    assert.equal(badCsrf.status, 403);
    assert.equal(badCsrf.body.error.code, 'CSRF_TOKEN_INVALID');

    // Forgot & reset password for User A revokes userACookies session
    const userAEmail = `usera_${runId}@example.com`;
    await reqJson(apiUrl, '/api/v1/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
      body: JSON.stringify({ email: userAEmail }),
    });
    const resetRes = await reqJson(apiUrl, '/api/v1/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
      body: JSON.stringify({
        email: userAEmail,
        otp: '482913',
        newPassword: 'UpdatedPass2!',
      }),
    });
    assert.equal(resetRes.status, 200);

    const oldMe = await reqJson(apiUrl, '/api/v1/auth/me', {
      headers: { Cookie: serializeCookies(userACookies) },
    });
    assert.equal(oldMe.status, 401);

    const relogin = await reqJson(apiUrl, '/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
      body: JSON.stringify({ email: userAEmail, password: 'UpdatedPass2!' }),
    });
    assert.equal(relogin.status, 200);
    userACookies = relogin.cookies;
  });

  // 6d. Register/verify User B + Workspace CRUD + Cross-User Isolation + Media Stream/Download + Project Delete Pre-Cascade Cleanup
  await runTest('Workspace CRUD, cross-user ownership isolation, media upload/stream/download, and project deletion cleanup', async () => {
    createdEmails.push(userBEmail);
    await reqJson(apiUrl, '/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
      body: JSON.stringify({ email: userBEmail, password: 'UserBPass1!' }),
    });
    const vB = await reqJson(apiUrl, '/api/v1/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
      body: JSON.stringify({ email: userBEmail, otp: '482913' }),
    });
    assert.equal(vB.status, 200);
    userBCookies = vB.cookies;

    // User A creates instagram_image_post with 4:5 aspect ratio
    const createPost = await reqJson(apiUrl, '/api/v1/projects', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: ORIGIN,
        Cookie: serializeCookies(userACookies),
        'X-CSRF-Token': userACookies.creatiq_csrf,
      },
      body: JSON.stringify({
        projectType: 'instagram_image_post',
        title: 'Launch Carousel Cover',
        aspectRatio: '4:5',
        visualStyle: 'editorial',
      }),
    });
    assert.equal(createPost.status, 201);
    const projectAId = createPost.body.data.id;

    // Invalid projectType + aspectRatio rejected
    const badCombo = await reqJson(apiUrl, '/api/v1/projects', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: ORIGIN,
        Cookie: serializeCookies(userACookies),
        'X-CSRF-Token': userACookies.creatiq_csrf,
      },
      body: JSON.stringify({
        projectType: 'instagram_image_post',
        title: 'Bad Combo',
        aspectRatio: '16:9',
      }),
    });
    assert.equal(badCombo.status, 400);

    // User A uploads a PNG buffer to projectA
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    const form = new FormData();
    form.append('file', new Blob([pngBytes], { type: 'image/png' }), 'cover.png');
    form.append('projectId', projectAId);
    form.append('assetType', 'user_upload');

    const uploadRes = await fetch(`${apiUrl}/api/v1/media/upload`, {
      method: 'POST',
      headers: {
        Origin: ORIGIN,
        Cookie: serializeCookies(userACookies),
        'X-CSRF-Token': userACookies.creatiq_csrf,
      },
      body: form,
    });
    assert.equal(uploadRes.status, 201);
    const uploadJson = await uploadRes.json();
    const assetAId = uploadJson.data.id;

    // Stream & download for User A
    const streamRes = await fetch(`${apiUrl}${uploadJson.data.streamUrl}`, {
      headers: { Cookie: serializeCookies(userACookies) },
    });
    assert.equal(streamRes.status, 200);
    assert.equal(streamRes.headers.get('x-content-type-options'), 'nosniff');

    const dlRes = await fetch(`${apiUrl}${uploadJson.data.downloadUrl}`, {
      headers: { Cookie: serializeCookies(userACookies) },
    });
    assert.equal(dlRes.status, 200);
    assert.match(dlRes.headers.get('content-disposition') || '', /^attachment;/);

    // Dashboard, project list, PATCH project, project history, and media list
    const dashRes = await reqJson(apiUrl, '/api/v1/dashboard', {
      headers: { Cookie: serializeCookies(userACookies) },
    });
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.body.data.counts.instagramImageProjects, 1);
    assert.equal(dashRes.body.data.counts.totalMediaAssets, 1);

    const listProjRes = await reqJson(apiUrl, '/api/v1/projects', {
      headers: { Cookie: serializeCookies(userACookies) },
    });
    assert.equal(listProjRes.status, 200);
    assert.equal(listProjRes.body.data.length, 1);

    const patchProjRes = await reqJson(apiUrl, `/api/v1/projects/${projectAId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Origin: ORIGIN,
        Cookie: serializeCookies(userACookies),
        'X-CSRF-Token': userACookies.creatiq_csrf,
      },
      body: JSON.stringify({ title: 'Updated Cover Title', status: 'active' }),
    });
    assert.equal(patchProjRes.status, 200);
    assert.equal(patchProjRes.body.data.title, 'Updated Cover Title');

    const histRes = await reqJson(apiUrl, `/api/v1/projects/${projectAId}/history`, {
      headers: { Cookie: serializeCookies(userACookies) },
    });
    assert.equal(histRes.status, 200);
    assert.ok(histRes.body.data.length >= 2);

    const mediaListRes = await reqJson(apiUrl, `/api/v1/media?projectId=${projectAId}`, {
      headers: { Cookie: serializeCookies(userACookies) },
    });
    assert.equal(mediaListRes.status, 200);
    assert.equal(mediaListRes.body.data.length, 1);

    // Upload and individually delete a standalone library asset
    const soloForm = new FormData();
    soloForm.append('file', new Blob([pngBytes], { type: 'image/png' }), 'solo.png');
    soloForm.append('assetType', 'user_upload');
    const soloUp = await fetch(`${apiUrl}/api/v1/media/upload`, {
      method: 'POST',
      headers: {
        Origin: ORIGIN,
        Cookie: serializeCookies(userACookies),
        'X-CSRF-Token': userACookies.creatiq_csrf,
      },
      body: soloForm,
    });
    assert.equal(soloUp.status, 201);
    const soloJson = await soloUp.json();
    const delAssetRes = await reqJson(apiUrl, `/api/v1/media/${soloJson.data.id}`, {
      method: 'DELETE',
      headers: {
        Origin: ORIGIN,
        Cookie: serializeCookies(userACookies),
        'X-CSRF-Token': userACookies.creatiq_csrf,
      },
    });
    assert.equal(delAssetRes.status, 200);
    assert.equal(delAssetRes.body.data.deleted, true);
    createdOutboxIds.push(...delAssetRes.body.data.cleanupOutboxIds);

    // Cross-user isolation: User B gets 404 on projectA and assetA
    const bGetProj = await reqJson(apiUrl, `/api/v1/projects/${projectAId}`, {
      headers: { Cookie: serializeCookies(userBCookies) },
    });
    assert.equal(bGetProj.status, 404);

    const bDelProj = await reqJson(apiUrl, `/api/v1/projects/${projectAId}`, {
      method: 'DELETE',
      headers: {
        Origin: ORIGIN,
        Cookie: serializeCookies(userBCookies),
        'X-CSRF-Token': userBCookies.creatiq_csrf,
      },
    });
    assert.equal(bDelProj.status, 404);

    const bStream = await fetch(`${apiUrl}/api/v1/media/${assetAId}/stream`, {
      headers: { Cookie: serializeCookies(userBCookies) },
    });
    assert.equal(bStream.status, 404);

    // User A deletes projectA -> pre-cascade outbox captures asset & project, files deleted!
    const delProjA = await reqJson(apiUrl, `/api/v1/projects/${projectAId}`, {
      method: 'DELETE',
      headers: {
        Origin: ORIGIN,
        Cookie: serializeCookies(userACookies),
        'X-CSRF-Token': userACookies.creatiq_csrf,
      },
    });
    assert.equal(delProjA.status, 200);
    assert.equal(delProjA.body.data.cleanupOutboxIds.length, 2);
    createdOutboxIds.push(...delProjA.body.data.cleanupOutboxIds);

    const outboxStates = await query(
      `SELECT status FROM storage_cleanup_outbox WHERE id = ANY($1::uuid[])`,
      [delProjA.body.data.cleanupOutboxIds],
    );
    assert.deepEqual(
      outboxStates.rows.map((r) => r.status),
      ['completed', 'completed'],
    );

    // Explicit logout revokes User A session
    const logoutRes = await reqJson(apiUrl, '/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        Origin: ORIGIN,
        Cookie: serializeCookies(userACookies),
        'X-CSRF-Token': userACookies.creatiq_csrf,
      },
    });
    assert.equal(logoutRes.status, 200);
    const afterLogoutMe = await reqJson(apiUrl, '/api/v1/auth/me', {
      headers: { Cookie: serializeCookies(userACookies) },
    });
    assert.equal(afterLogoutMe.status, 401);
  });

  // 6e. Account deletion & session clearance
  await runTest('Account deletion rejects bad password, deletes account, revokes session, cleans files', async () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x02]);
    const form = new FormData();
    form.append('file', new Blob([pngBytes], { type: 'image/png' }), 'acct.png');
    await fetch(`${apiUrl}/api/v1/media/upload`, {
      method: 'POST',
      headers: {
        Origin: ORIGIN,
        Cookie: serializeCookies(userBCookies),
        'X-CSRF-Token': userBCookies.creatiq_csrf,
      },
      body: form,
    });

    const badPassDel = await reqJson(apiUrl, '/api/v1/account', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Origin: ORIGIN,
        Cookie: serializeCookies(userBCookies),
        'X-CSRF-Token': userBCookies.creatiq_csrf,
      },
      body: JSON.stringify({ password: 'WrongPassword9!' }),
    });
    assert.equal(badPassDel.status, 401);

    const goodDel = await reqJson(apiUrl, '/api/v1/account', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Origin: ORIGIN,
        Cookie: serializeCookies(userBCookies),
        'X-CSRF-Token': userBCookies.creatiq_csrf,
      },
      body: JSON.stringify({ password: 'UserBPass1!' }),
    });
    assert.equal(goodDel.status, 200);
    assert.equal(goodDel.body.data.deleted, true);
    createdOutboxIds.push(...goodDel.body.data.cleanupOutboxIds);

    const postDelMe = await reqJson(apiUrl, '/api/v1/auth/me', {
      headers: { Cookie: serializeCookies(userBCookies) },
    });
    assert.equal(postDelMe.status, 401);
  });

  // 7. Worker cleanup outbox retry + lease recovery + final-attempt reaper
  await runTest('Worker storage cleanup outbox retries EPERM, recovers expired lease, and reaps final attempt to terminal failed', async () => {
    const fakeUserId = crypto.randomUUID();

    // 7a. Transient EPERM failure -> backoff retry -> recovery success
    const retryRel = `users/${fakeUserId}/retry.bin`;
    const retryAbs = resolveSafeStoragePath(retryRel);
    await fs.mkdir(path.dirname(retryAbs), { recursive: true });
    await fs.writeFile(retryAbs, Buffer.from('retry-me'));

    const rowA = await query(
      `INSERT INTO storage_cleanup_outbox (cleanup_scope, target_user_id, relative_path, max_attempts)
       VALUES ('asset', $1, $2, 3) RETURNING id`,
      [fakeUserId, retryRel],
    );
    const idA = rowA.rows[0].id;
    createdOutboxIds.push(idA);

    const sweepFail = await workerCleanup.processCleanupSweep({
      workerId: 'test-worker-1',
      retryDelayOverrideSec: 60,
      removeTargetFn: async () => {
        throw new Error('EPERM: resource busy');
      },
    });
    assert.equal(sweepFail.failedCount, 1);

    const afterFail = await query(
      `SELECT status, attempts, locked_by, last_error FROM storage_cleanup_outbox WHERE id = $1`,
      [idA],
    );
    assert.equal(afterFail.rows[0].status, 'failed');
    assert.equal(afterFail.rows[0].attempts, 1);
    assert.equal(afterFail.rows[0].locked_by, null);
    assert.match(afterFail.rows[0].last_error, /EPERM/);

    // Make retry due now
    await query(
      `UPDATE storage_cleanup_outbox SET next_retry_at = NOW() - INTERVAL '1 second' WHERE id = $1`,
      [idA],
    );
    const sweepRecover = await workerCleanup.processCleanupSweep({ workerId: 'test-worker-2' });
    assert.equal(sweepRecover.completedCount, 1);
    await assert.rejects(fs.stat(retryAbs));

    // 7b. Crashed non-final processing lease is reclaimed and completed
    const leaseRel = `users/${fakeUserId}/lease.bin`;
    const leaseAbs = resolveSafeStoragePath(leaseRel);
    await fs.writeFile(leaseAbs, Buffer.from('lease-me'));

    const rowB = await query(
      `INSERT INTO storage_cleanup_outbox (cleanup_scope, target_user_id, relative_path, status, locked_by, lease_expires_at, attempts, max_attempts)
       VALUES ('asset', $1, $2, 'processing', 'crashed-worker', NOW() - INTERVAL '30 seconds', 1, 3) RETURNING id`,
      [fakeUserId, leaseRel],
    );
    const idB = rowB.rows[0].id;
    createdOutboxIds.push(idB);

    const sweepLease = await workerCleanup.processCleanupSweep({ workerId: 'test-worker-3' });
    assert.equal(sweepLease.completedCount, 1);
    await assert.rejects(fs.stat(leaseAbs));

    // 7c. Crashed FINAL-attempt processing lease transitions to terminal 'failed' (not stuck in 'processing')
    const finalRel = `users/${fakeUserId}/final.bin`;
    const rowC = await query(
      `INSERT INTO storage_cleanup_outbox (cleanup_scope, target_user_id, relative_path, status, locked_by, lease_expires_at, attempts, max_attempts)
       VALUES ('asset', $1, $2, 'processing', 'crashed-final', NOW() - INTERVAL '30 seconds', 3, 3) RETURNING id`,
      [fakeUserId, finalRel],
    );
    const idC = rowC.rows[0].id;
    createdOutboxIds.push(idC);

    const sweepReap = await workerCleanup.processCleanupSweep({ workerId: 'test-worker-4' });
    assert.equal(sweepReap.reapedFinalAttemptCount, 1);
    assert.equal(sweepReap.claimedCount, 0);

    const finalState = await query(
      `SELECT status, locked_by, lease_expires_at, attempts, max_attempts FROM storage_cleanup_outbox WHERE id = $1`,
      [idC],
    );
    assert.equal(finalState.rows[0].status, 'failed');
    assert.equal(finalState.rows[0].locked_by, null);
    assert.equal(finalState.rows[0].lease_expires_at, null);
    assert.equal(finalState.rows[0].attempts, 3);
  });
} finally {
  env.EMAIL_SERVICE_URL = savedEmailServiceUrl;
  await new Promise((r) => testServer.close(r));
  await new Promise((r) => mockOtpHttp.close(r));

  // Cleanup test fixtures from Render DB & test storage directory
  if (createdEmails.length > 0) {
    await query(
      `DELETE FROM storage_cleanup_outbox WHERE target_user_id IN (SELECT id FROM users WHERE email = ANY($1::text[]))`,
      [createdEmails],
    );
    await query(`DELETE FROM auth_otp_challenges WHERE email = ANY($1::text[])`, [createdEmails]);
    await query(`DELETE FROM users WHERE email = ANY($1::text[])`, [createdEmails]);
  }
  if (createdOutboxIds.length > 0) {
    await query(`DELETE FROM storage_cleanup_outbox WHERE id = ANY($1::uuid[])`, [createdOutboxIds]);
  }
  await fs.rm(testStorageRoot, { recursive: true, force: true });

  await Promise.allSettled([closeQueueConnections(), closePool(), workerPool.closePool()]);
}

const failed = results.filter((r) => r.status === 'FAIL');
console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed`);
if (failed.length > 0) {
  process.exit(1);
}
