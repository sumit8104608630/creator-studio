import assert from 'node:assert/strict';
import { requireTestDatabase } from '../lib/requireTestDatabase.mjs';

const {
  parseApiEnv,
  getBudgetDateKey,
  getNextAsiaKolkataMidnightIso,
} = await import('../../packages/shared/dist/index.js');
const { R2StorageProvider, validateRelativeStorageKey } = await import(
  '../../apps/api/dist/lib/storageProvider.js'
);
const { env } = await import('../../apps/api/dist/config/env.js');
const { assertAiGenerationEnabled } = await import(
  '../../apps/api/dist/modules/usage/budget.service.js'
);

// 1. Refuse-to-run test DB guard
assert.throws(
  () => {
    const saved = process.env.DATABASE_URL_TEST;
    delete process.env.DATABASE_URL_TEST;
    try {
      requireTestDatabase();
    } finally {
      if (saved !== undefined) process.env.DATABASE_URL_TEST = saved;
    }
  },
  /DATABASE_URL_TEST is not set/,
);

assert.throws(
  () => {
    const savedTest = process.env.DATABASE_URL_TEST;
    process.env.DATABASE_URL_TEST = process.env.DATABASE_URL;
    try {
      requireTestDatabase();
    } finally {
      if (savedTest === undefined) delete process.env.DATABASE_URL_TEST;
      else process.env.DATABASE_URL_TEST = savedTest;
    }
  },
  /must not point to the same database/,
);
console.log('[PASS] Test DB guard refuses missing or main-equal DATABASE_URL_TEST');

// 2. Production EMAIL_SERVICE_URL HTTPS + non-localhost checks
const prodBase = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://u:p@db.example.com:5432/creatiq',
  SESSION_SECRET: 'production-super-strong-secret-key-98765',
  EMAIL_MOCK_MODE: 'false',
};
assert.throws(() => parseApiEnv({ ...prodBase, EMAIL_SERVICE_URL: 'http://otp.example.com' }));
assert.throws(() => parseApiEnv({ ...prodBase, EMAIL_SERVICE_URL: 'https://localhost:5001' }));
assert.throws(() => parseApiEnv({ ...prodBase, EMAIL_SERVICE_URL: 'https://127.0.0.1:5001' }));
parseApiEnv({ ...prodBase, EMAIL_SERVICE_URL: 'https://otp-microservise.vercel.app' });
console.log('[PASS] Production EMAIL_SERVICE_URL requires HTTPS and blocks localhost');

// 3. R2 StorageProvider config + short-lived signed URLs + key traversal guard (offline signing check only)
assert.throws(() =>
  parseApiEnv({
    DATABASE_URL: 'postgresql://u:p@db.example.com:5432/creatiq',
    STORAGE_DRIVER: 'r2',
  }),
);
const r2 = new R2StorageProvider({
  accountId: 'acct123',
  accessKeyId: 'akid',
  secretAccessKey: 'skey',
  bucketName: 'creatiq-private',
  defaultSignedUrlTtlSec: 3600,
});
const signed = await r2.getSignedReadUrl({
  key: 'users/u1/projects/p1/clip.mp4',
  contentType: 'video/mp4',
  disposition: 'attachment',
  filename: 'clip.mp4',
  ttlSec: 3600,
});
assert.equal(signed.expiresInSec, 900);
assert.match(signed.url, /X-Amz-Expires=900/);
assert.match(signed.url, /response-content-disposition=attachment/);
assert.throws(() => validateRelativeStorageKey('../escape.mp4'));
console.log('[PASS] R2StorageProvider enforces key validation and <=900s signed URLs (live bucket NOT VERIFIED)');

// 4. Asia/Kolkata midnight boundary & UTC+05:30 reset check
const beforeIstMidnight = new Date('2026-12-24T18:29:59.000Z'); // 2026-12-24 23:59:59 IST
const atIstMidnight = new Date('2026-12-24T18:30:00.000Z'); // 2026-12-25 00:00:00 IST
assert.equal(getBudgetDateKey(beforeIstMidnight, 'Asia/Kolkata'), '2026-12-24');
assert.equal(getBudgetDateKey(atIstMidnight, 'Asia/Kolkata'), '2026-12-25');
assert.equal(getNextAsiaKolkataMidnightIso(beforeIstMidnight), '2026-12-24T18:30:00.000Z');
console.log('[PASS] Daily budget bucket resets cleanly at midnight Asia/Kolkata');

// 5. Global AI kill switch check
const savedKillSwitch = env.AI_GENERATION_ENABLED;
try {
  env.AI_GENERATION_ENABLED = false;
  assert.throws(() => assertAiGenerationEnabled(), /kill switch/i);
} finally {
  env.AI_GENERATION_ENABLED = savedKillSwitch;
}
console.log('[PASS] AI_GENERATION_ENABLED=false kill switch blocks generation');
