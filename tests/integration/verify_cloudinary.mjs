import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { v2 as cloudinary } from 'cloudinary';
import { generateCloudinaryTestFixtures } from '../lib/mediaFixtures.mjs';
import { requireTestDatabase } from '../lib/requireTestDatabase.mjs';

requireTestDatabase();

const runId = crypto.randomBytes(4).toString('hex');
process.env.STORAGE_DRIVER = 'cloudinary';
process.env.CLOUDINARY_FOLDER = 'creatiq/test';

const { env } = await import('../../apps/api/dist/config/env.js');
const { createApp } = await import('../../apps/api/dist/app.js');
const { closePool, query } = await import('../../apps/api/dist/db/pool.js');
const { hashPassword } = await import('../../apps/api/dist/lib/password.js');
const { closeQueueConnections } = await import('../../apps/api/dist/queue/redis.js');
const {
  CloudinaryStorageProvider,
} = await import('../../apps/api/dist/lib/storageProvider.js');
const { createUploadedMediaAsset } = await import(
  '../../apps/api/dist/modules/media/media.service.js'
);
const workerCleanup = await import('../../apps/worker/dist/jobs/storageCleanupWorker.js');
const workerPool = await import('../../apps/worker/dist/db/pool.js');

const ORIGIN = new URL(env.WEB_URL).origin;
const fixtureDir = path.resolve(process.cwd(), `test-results/cloudinary_suite_${runId}`);
const createdUserIds = [];
const createdCloudinaryAssets = [];

cloudinary.config({
  cloud_name: env.CLOUDINARY_CLOUD_NAME,
  api_key: env.CLOUDINARY_API_KEY,
  api_secret: env.CLOUDINARY_API_SECRET,
  secure: true,
});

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

async function createAuthedTestUser(baseUrl, label) {
  const email = `cld-${label}-${runId}@example.com`;
  const password = 'TestPassword#123';
  const passwordHash = await hashPassword(password);
  const res = await query(
    `
    INSERT INTO users (email, password_hash, is_verified, verified_at)
    VALUES ($1, $2, TRUE, NOW())
    RETURNING id
    `,
    [email, passwordHash],
  );
  const userId = res.rows[0].id;
  createdUserIds.push(userId);

  const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(loginRes.status, 200);
  const jar = parseCookies(loginRes.headers.getSetCookie());
  return { userId, email, jar };
}

async function uploadMultipartAsset({ baseUrl, jar, filePath, mimeType, filename, projectId }) {
  const bytes = await fs.readFile(filePath);
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: mimeType }), filename);
  if (projectId) form.append('projectId', projectId);
  form.append('assetType', 'user_upload');

  const res = await fetch(`${baseUrl}/api/v1/media/upload`, {
    method: 'POST',
    headers: {
      Origin: ORIGIN,
      Cookie: serializeCookies(jar),
      'X-CSRF-Token': jar.creatiq_csrf,
    },
    body: form,
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, headers: res.headers, body };
}

const fixtures = await generateCloudinaryTestFixtures(fixtureDir);
const app = createApp();
const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

try {
  const owner = await createAuthedTestUser(baseUrl, 'owner');
  const other = await createAuthedTestUser(baseUrl, 'other');

  const projRes = await fetch(`${baseUrl}/api/v1/projects`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: ORIGIN,
      Cookie: serializeCookies(owner.jar),
      'X-CSRF-Token': owner.jar.creatiq_csrf,
    },
    body: JSON.stringify({
      projectType: 'video_reel',
      title: `Cloudinary Test ${runId}`,
      topic: 'Testing authenticated Cloudinary uploads',
      durationPresetSec: 30,
      aspectRatio: '9:16',
    }),
  });
  assert.equal(projRes.status, 201);
  const projectId = (await projRes.json()).data.id;

  // 1. Upload image, audio (mp3), video (mp4), stream, seek Range 206, download, verify no Cloudinary URLs leak
  const uploads = [
    { path: fixtures.pngPath, mime: 'image/png', name: 'sample.png', expectedRt: 'image' },
    { path: fixtures.mp3Path, mime: 'audio/mpeg', name: 'sample.mp3', expectedRt: 'video' },
    { path: fixtures.mp4Path, mime: 'video/mp4', name: 'sample.mp4', expectedRt: 'video' },
  ];

  const uploadedAssets = [];
  for (const spec of uploads) {
    const up = await uploadMultipartAsset({
      baseUrl,
      jar: owner.jar,
      filePath: spec.path,
      mimeType: spec.mime,
      filename: spec.name,
      projectId,
    });
    assert.equal(up.status, 201, `Upload failed for ${spec.name}: ${JSON.stringify(up.body)}`);
    assert.equal(up.body.data.resourceType, spec.expectedRt);
    assert.equal(up.body.data.deliveryType, 'authenticated');
    assert.equal(up.body.data.provider, 'cloudinary');

    const rawJson = JSON.stringify(up.body);
    assert.equal(rawJson.includes('cloudinary.com'), false, 'Browser response must not expose Cloudinary URLs');

    const dbRow = await query(
      `SELECT public_id, resource_type, delivery_type FROM media_assets WHERE id = $1`,
      [up.body.data.id],
    );
    const row = dbRow.rows[0];
    assert.equal(row.resource_type, spec.expectedRt);
    assert.equal(row.delivery_type, 'authenticated');
    assert.equal(
      row.public_id,
      `creatiq/test/users/${owner.userId}/projects/${projectId}/${up.body.data.id}`,
    );
    createdCloudinaryAssets.push({ publicId: row.public_id, resourceType: row.resource_type });
    uploadedAssets.push({ dto: up.body.data, ...row });

    // Retry same public_id with overwrite=false must NOT create a duplicate or change version
    const cldProvider = new CloudinaryStorageProvider();
    const retryResult = await cldProvider.uploadFileStream({
      filePath: spec.path,
      key: `users/${owner.userId}/projects/${projectId}/${up.body.data.id}`,
      byteSize: up.body.data.byteSize,
      resourceType: row.resource_type,
      folderOverride: 'creatiq/test',
    });
    assert.equal(retryResult.publicId, row.public_id);
    assert.equal(retryResult.existing, true);

    // Unsigned delivery URL refusal check directly against Cloudinary
    const unsignedUrl = cloudinary.url(row.public_id, {
      resource_type: row.resource_type,
      type: 'upload',
      secure: true,
    });
    const unsignedRes = await fetch(unsignedUrl);
    assert.ok(unsignedRes.status === 401 || unsignedRes.status === 403 || unsignedRes.status === 404);

    // Full stream via Express proxy
    const streamRes = await fetch(`${baseUrl}${up.body.data.streamUrl}`, {
      headers: { Cookie: serializeCookies(owner.jar) },
    });
    assert.equal(streamRes.status, 200);
    const streamBuf = Buffer.from(await streamRes.arrayBuffer());
    assert.ok(streamBuf.byteLength > 0);

    // Seek via HTTP Range for audio and video
    if (spec.expectedRt === 'video') {
      const rangeRes = await fetch(`${baseUrl}${up.body.data.streamUrl}`, {
        headers: {
          Cookie: serializeCookies(owner.jar),
          Range: 'bytes=0-63',
        },
      });
      assert.equal(rangeRes.status, 206);
      assert.ok(rangeRes.headers.get('content-range')?.startsWith('bytes 0-63/'));
      const partialBuf = Buffer.from(await rangeRes.arrayBuffer());
      assert.equal(partialBuf.byteLength, 64);
    }

    // Download via Express proxy
    const dlRes = await fetch(`${baseUrl}${up.body.data.downloadUrl}`, {
      headers: { Cookie: serializeCookies(owner.jar) },
    });
    assert.equal(dlRes.status, 200);
    assert.ok(dlRes.headers.get('content-disposition')?.includes('attachment'));

    // Cross-user isolation 404 on stream, download, delete
    const otherStream = await fetch(`${baseUrl}${up.body.data.streamUrl}`, {
      headers: { Cookie: serializeCookies(other.jar) },
    });
    assert.equal(otherStream.status, 404);
    const otherDel = await fetch(`${baseUrl}/api/v1/media/${up.body.data.id}`, {
      method: 'DELETE',
      headers: {
        Origin: ORIGIN,
        Cookie: serializeCookies(other.jar),
        'X-CSRF-Token': other.jar.creatiq_csrf,
      },
    });
    assert.equal(otherDel.status, 404);
  }
  console.log('[PASS] Cloudinary image, audio, video upload/stream/Range-seek/download & cross-user 404');

  // 2. Wrong file type (magic-byte mismatch) & Oversized file (> 10 MB image)
  const wrongType = await uploadMultipartAsset({
    baseUrl,
    jar: owner.jar,
    filePath: fixtures.badSigPngPath,
    mimeType: 'image/png',
    filename: 'fake.png',
    projectId,
  });
  assert.equal(wrongType.status, 400);
  assert.equal(wrongType.body?.error?.code, 'INVALID_FILE_SIGNATURE');

  const tooBig = await uploadMultipartAsset({
    baseUrl,
    jar: owner.jar,
    filePath: fixtures.oversizedPngPath,
    mimeType: 'image/png',
    filename: 'huge.png',
    projectId,
  });
  assert.equal(tooBig.status, 413);
  console.log('[PASS] Magic-byte verification and oversized upload limits enforced');

  // 2b. Verify 004 schema constraints: no duplicate bytes column, provider strictly 'local'|'cloudinary', outbox cloudinary check
  const bytesColCheck = await query(
    `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'media_assets' AND column_name = 'bytes'`,
  );
  assert.equal(bytesColCheck.rowCount, 0, 'Duplicate media_assets.bytes column must not exist');
  await assert.rejects(
    query(
      `INSERT INTO media_assets (user_id, project_id, asset_type, mime_type, storage_path, byte_size, provider) VALUES ($1, $2, 'user_upload', 'image/png', $3, 10, 'user_upload')`,
      [owner.userId, projectId, `users/${owner.userId}/projects/${projectId}/bad_provider.png`],
    ),
    /chk_media_assets_provider/,
  );
  await assert.rejects(
    query(
      `INSERT INTO storage_cleanup_outbox (cleanup_scope, target_user_id, relative_path, storage_driver) VALUES ('asset', $1, 'users/test/file.png', 'cloudinary')`,
      [owner.userId],
    ),
    /chk_cleanup_cloudinary_integrity/,
  );
  console.log('[PASS] 004 schema constraints enforced (no duplicate bytes, strict provider, strict outbox cloudinary check)');

  // 3. Failed DB write queues & cleans up Cloudinary asset (zero orphans)
  const tempCopy = path.join(fixtureDir, 'orphan_check.png');
  await fs.copyFile(fixtures.pngPath, tempCopy);
  let capturedPublicId = null;
  await assert.rejects(
    createUploadedMediaAsset(owner.userId, {
      projectId,
      assetType: 'user_upload',
      originalFilename: 'orphan_check.png',
      mimeType: 'image/png',
      filePath: tempCopy,
      byteSize: (await fs.stat(tempCopy)).size,
      beforeDbInsertHook: async () => {
        throw new Error('Simulated DB failure after Cloudinary upload');
      },
    }),
    /Simulated DB failure/,
  );
  const outboxOrphanRes = await query(
    `SELECT id, status, cloudinary_public_id FROM storage_cleanup_outbox WHERE target_user_id = $1`,
    [owner.userId],
  );
  assert.ok(outboxOrphanRes.rows.length >= 1);
  capturedPublicId = outboxOrphanRes.rows[0].cloudinary_public_id;
  assert.ok(capturedPublicId?.startsWith('creatiq/test/'));
  await workerCleanup.processCleanupSweep({ workerId: `cld-test-${runId}` });
  const verifyRemoteMissing = await cloudinary.uploader.destroy(capturedPublicId, {
    resource_type: 'image',
    type: 'authenticated',
    invalidate: true,
  });
  assert.equal(verifyRemoteMissing.result, 'not found');
  console.log('[PASS] Failed DB write queued and cleaned up orphan Cloudinary file');

  // 4. Delete uploaded assets via API and confirm Cloudinary + DB removal
  for (const asset of uploadedAssets) {
    const delRes = await fetch(`${baseUrl}/api/v1/media/${asset.dto.id}`, {
      method: 'DELETE',
      headers: {
        Origin: ORIGIN,
        Cookie: serializeCookies(owner.jar),
        'X-CSRF-Token': owner.jar.creatiq_csrf,
      },
    });
    assert.equal(delRes.status, 200);
    const destroyCheck = await cloudinary.uploader.destroy(asset.public_id, {
      resource_type: asset.resource_type,
      type: 'authenticated',
      invalidate: true,
    });
    assert.equal(destroyCheck.result, 'not found');
  }
  console.log('[PASS] Asset deletion removed both DB rows and Cloudinary authenticated assets');
} finally {
  for (const item of createdCloudinaryAssets) {
    await cloudinary.uploader
      .destroy(item.publicId, {
        resource_type: item.resourceType,
        type: 'authenticated',
        invalidate: true,
      })
      .catch(() => undefined);
  }
  for (const uid of createdUserIds) {
    await query(`DELETE FROM storage_cleanup_outbox WHERE target_user_id = $1`, [uid]).catch(
      () => undefined,
    );
    await query(`DELETE FROM users WHERE id = $1`, [uid]).catch(() => undefined);
  }
  await fs.rm(fixtureDir, { recursive: true, force: true }).catch(() => undefined);
  await new Promise((resolve) => server.close(resolve));
  await closeQueueConnections();
  await closePool();
  await workerPool.closePool();
}
