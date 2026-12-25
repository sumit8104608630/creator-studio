import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { v2 as cloudinary } from 'cloudinary';
import { generateCloudinaryTestFixtures } from '../lib/mediaFixtures.mjs';

const { env } = await import('../../apps/api/dist/config/env.js');
const { validateUploadedTempFile } = await import('../../apps/api/dist/lib/fileValidation.js');
const { CloudinaryStorageProvider } = await import('../../apps/api/dist/lib/storageProvider.js');

if (
  !env.CLOUDINARY_CLOUD_NAME.trim() ||
  !env.CLOUDINARY_API_KEY.trim() ||
  !env.CLOUDINARY_API_SECRET.trim()
) {
  throw new Error('Cloudinary credentials missing in .env; cannot run live SDK verification');
}

cloudinary.config({
  cloud_name: env.CLOUDINARY_CLOUD_NAME,
  api_key: env.CLOUDINARY_API_KEY,
  api_secret: env.CLOUDINARY_API_SECRET,
  secure: true,
});

const runId = crypto.randomBytes(4).toString('hex');
const fixtureDir = path.resolve(process.cwd(), `test-results/cloudinary_sdk_${runId}`);
const provider = new CloudinaryStorageProvider();
const createdAssets = [];

try {
  const fixtures = await generateCloudinaryTestFixtures(fixtureDir);

  // 1. Magic-byte & oversized validation checks
  await assert.rejects(
    validateUploadedTempFile({
      filePath: fixtures.badSigPngPath,
      declaredMimeType: 'image/png',
      byteSize: (await fs.stat(fixtures.badSigPngPath)).size,
      maxImageUploadMb: 10,
      maxVideoAudioUploadMb: 100,
    }),
    (err) => err?.code === 'INVALID_FILE_SIGNATURE',
  );

  await assert.rejects(
    validateUploadedTempFile({
      filePath: fixtures.oversizedPngPath,
      declaredMimeType: 'image/png',
      byteSize: (await fs.stat(fixtures.oversizedPngPath)).size,
      maxImageUploadMb: 10,
      maxVideoAudioUploadMb: 100,
    }),
    (err) => err?.code === 'FILE_TOO_LARGE',
  );
  console.log('[PASS] Magic-byte and size-limit validation');

  // 2. Upload image, audio (mp3), video (mp4) to creatiq/test with type='authenticated' & overwrite=false
  const specs = [
    { filePath: fixtures.pngPath, mime: 'image/png', ext: 'png', resourceType: 'image' },
    { filePath: fixtures.mp3Path, mime: 'audio/mpeg', ext: 'mp3', resourceType: 'video' },
    { filePath: fixtures.mp4Path, mime: 'video/mp4', ext: 'mp4', resourceType: 'video' },
  ];

  for (const spec of specs) {
    const fakeUserId = `00000000-0000-4000-8000-${runId.padEnd(12, '0')}`;
    const fakeAssetId = crypto.randomUUID();
    const relKey = `users/${fakeUserId}/library/${fakeAssetId}.${spec.ext}`;
    const byteSize = (await fs.stat(spec.filePath)).size;

    const stored = await provider.uploadFileStream({
      filePath: spec.filePath,
      key: relKey,
      byteSize,
      resourceType: spec.resourceType,
      folderOverride: 'creatiq/test',
    });

    createdAssets.push({ publicId: stored.publicId, resourceType: stored.resourceType });
    assert.equal(stored.deliveryType, 'authenticated');
    assert.equal(stored.resourceType, spec.resourceType);
    assert.equal(stored.publicId, `creatiq/test/users/${fakeUserId}/library/${fakeAssetId}`);

    // Retry upload with identical public_id and overwrite=false must NOT overwrite/duplicate
    const retryUpload = await provider.uploadFileStream({
      filePath: spec.filePath,
      key: relKey,
      byteSize,
      resourceType: spec.resourceType,
      folderOverride: 'creatiq/test',
    });
    assert.equal(retryUpload.publicId, stored.publicId);
    assert.equal(retryUpload.version, stored.version);
    assert.equal(retryUpload.existing, true);

    // Unsigned public URL must be refused by Cloudinary
    const unsignedPublicUrl = cloudinary.url(stored.publicId, {
      resource_type: stored.resourceType,
      type: 'upload',
      secure: true,
    });
    const unsignedFetch = await fetch(unsignedPublicUrl);
    assert.ok(unsignedFetch.status === 401 || unsignedFetch.status === 403 || unsignedFetch.status === 404);

    // Server-side authenticated full stream
    const full = await provider.fetchAuthenticatedStream({
      publicId: stored.publicId,
      resourceType: stored.resourceType,
      version: stored.version,
      format: stored.format,
    });
    assert.equal(full.status, 200);
    const fullChunks = [];
    for await (const chunk of full.bodyStream) fullChunks.push(chunk);
    const fullBytes = Buffer.concat(fullChunks);
    assert.ok(fullBytes.byteLength > 0);

    // HTTP Range seek for audio & video
    if (stored.resourceType === 'video') {
      const ranged = await provider.fetchAuthenticatedStream({
        publicId: stored.publicId,
        resourceType: stored.resourceType,
        version: stored.version,
        format: stored.format,
        rangeHeader: 'bytes=0-31',
      });
      assert.equal(ranged.status, 206);
      assert.ok(ranged.contentRange?.startsWith('bytes 0-31/'));
      const partialChunks = [];
      for await (const chunk of ranged.bodyStream) partialChunks.push(chunk);
      assert.equal(Buffer.concat(partialChunks).byteLength, 32);
    }

    // Delete with invalidate=true, then repeat delete to confirm 'not found' succeeds
    await provider.deleteAuthenticatedAsset({
      publicId: stored.publicId,
      resourceType: stored.resourceType,
    });
    await provider.deleteAuthenticatedAsset({
      publicId: stored.publicId,
      resourceType: stored.resourceType,
    });
  }
  console.log(
    '[PASS] Real Cloudinary creatiq/test upload/stream/Range-206-seek/overwrite=false/unsigned-refusal/destroy-invalidate',
  );
} finally {
  for (const item of createdAssets) {
    if (item.publicId) {
      await provider
        .deleteAuthenticatedAsset({
          publicId: item.publicId,
          resourceType: item.resourceType,
        })
        .catch(() => undefined);
    }
  }
  await fs.rm(fixtureDir, { recursive: true, force: true }).catch(() => undefined);
}
