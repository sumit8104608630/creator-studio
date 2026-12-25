import { test, expect, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { requireTestDatabase } from '../lib/requireTestDatabase.mjs';

const TEST_DATABASE_URL = requireTestDatabase();

const ISOLATED_API_PORT = 4101;
const ISOLATED_WEB_PORT = 3101;
const ISOLATED_WEB_URL = `http://127.0.0.1:${ISOLATED_WEB_PORT}`;

const LIVE_OTP_API_PORT = 4102;
const LIVE_OTP_WEB_PORT = 3102;
const LIVE_WEB_URL = `http://127.0.0.1:${LIVE_OTP_WEB_PORT}`;

const SCREENSHOT_DIR =
  'C:/Users/User/.gemini/antigravity/brain/43b9c75f-06bf-41bc-9942-c262d2b60c0e/playwright_screenshots';
const TEMP_UPLOAD_PATH =
  'C:/Users/User/.gemini/antigravity/brain/43b9c75f-06bf-41bc-9942-c262d2b60c0e/scratch/pw_sample_cover.png';
const TEMP_BAD_SIG_UPLOAD_PATH =
  'C:/Users/User/.gemini/antigravity/brain/43b9c75f-06bf-41bc-9942-c262d2b60c0e/scratch/pw_fake_sig.png';
const TEMP_TXT_UPLOAD_PATH =
  'C:/Users/User/.gemini/antigravity/brain/43b9c75f-06bf-41bc-9942-c262d2b60c0e/scratch/pw_wrong_type.txt';
const TEMP_STORAGE_ROOT =
  'C:/Users/User/.gemini/antigravity/brain/43b9c75f-06bf-41bc-9942-c262d2b60c0e/scratch/pw_test_storage';

const DESKTOP_VIEWPORT = { width: 1440, height: 900 };
const MOBILE_VIEWPORT = { width: 390, height: 844 };

const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

interface GuardTracker {
  pageErrors: string[];
  consoleErrors: string[];
  failedRequests: string[];
  unexpectedHttpErrors: string[];
  allowedStatusPatterns: Array<{ urlPart: string; status: number }>;
  expectedHttpConsoleStatuses: number[];
  allowNextHttpError: (urlPart: string, status: number) => void;
  assertClean: () => void;
}

function attachPageGuards(page: Page): GuardTracker {
  const tracker: GuardTracker = {
    pageErrors: [],
    consoleErrors: [],
    failedRequests: [],
    unexpectedHttpErrors: [],
    allowedStatusPatterns: [],
    expectedHttpConsoleStatuses: [],
    allowNextHttpError(urlPart: string, status: number) {
      this.allowedStatusPatterns.push({ urlPart, status });
      this.expectedHttpConsoleStatuses.push(status);
    },
    assertClean() {
      expect(this.pageErrors, `Page errors: ${this.pageErrors.join('; ')}`).toEqual([]);
      expect(
        this.consoleErrors,
        `Console errors: ${this.consoleErrors.join('; ')}`,
      ).toEqual([]);
      expect(
        this.failedRequests,
        `Failed network requests: ${this.failedRequests.join('; ')}`,
      ).toEqual([]);
      expect(
        this.unexpectedHttpErrors,
        `Unexpected HTTP >=400 responses: ${this.unexpectedHttpErrors.join('; ')}`,
      ).toEqual([]);
    },
  };

  page.on('pageerror', (err) => {
    tracker.pageErrors.push(err.message);
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      const idx = tracker.expectedHttpConsoleStatuses.findIndex((status) =>
        text.includes(`the server responded with a status of ${status}`),
      );
      if (idx >= 0) {
        tracker.expectedHttpConsoleStatuses.splice(idx, 1);
      } else {
        tracker.consoleErrors.push(text);
      }
    }
  });

  page.on('requestfailed', (req) => {
    tracker.failedRequests.push(
      `${req.method()} ${req.url()} (${req.failure()?.errorText ?? 'failed'})`,
    );
  });

  page.on('response', (res) => {
    if (res.status() >= 400) {
      const url = res.url();
      const idx = tracker.allowedStatusPatterns.findIndex(
        (entry) => url.includes(entry.urlPart) && entry.status === res.status(),
      );
      if (idx >= 0) {
        tracker.allowedStatusPatterns.splice(idx, 1);
      } else {
        tracker.unexpectedHttpErrors.push(`${res.status()} ${res.request().method()} ${url}`);
      }
    }
  });

  return tracker;
}

async function assertNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected on ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

async function checkResponsiveAndScreenshot(
  page: Page,
  routeName: string,
): Promise<void> {
  await page.setViewportSize(DESKTOP_VIEWPORT);
  await page.waitForTimeout(150);
  await assertNoHorizontalOverflow(page, `${routeName} (desktop 1440x900)`);
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${routeName}-desktop.png`),
    fullPage: true,
  });

  await page.setViewportSize(MOBILE_VIEWPORT);
  await page.waitForTimeout(150);
  await assertNoHorizontalOverflow(page, `${routeName} (mobile 390x844)`);
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${routeName}-mobile.png`),
    fullPage: true,
  });

  await page.setViewportSize(DESKTOP_VIEWPORT);
}

async function waitForHttpReady(url: string, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until deadline
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const runId = crypto.randomBytes(4).toString('hex');
const liveRegEmail = `pw.live.${runId}@gmail.com`;
const e2eEmail = `pw.e2e.${runId}@creatiq.studio`;
const e2eUser2Email = `pw.e2e.u2.${runId}@creatiq.studio`;
const createdEmails = [liveRegEmail, e2eEmail, e2eUser2Email];

function startUiApiProxy(webPort: number, apiPort: number): Promise<http.Server> {
  const server = http.createServer((clientReq, clientRes) => {
    const targetPort = clientReq.url?.startsWith('/api/') ? apiPort : 3000;
    const upstreamReq = http.request(
      {
        hostname: '127.0.0.1',
        port: targetPort,
        path: clientReq.url,
        method: clientReq.method,
        headers: {
          ...clientReq.headers,
          host: `127.0.0.1:${targetPort}`,
        },
      },
      (upstreamRes) => {
        clientRes.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
        upstreamRes.pipe(clientRes);
      },
    );
    upstreamReq.on('error', (err) => {
      clientRes.statusCode = 502;
      clientRes.end(err.message);
    });
    clientReq.pipe(upstreamReq);
  });

  return new Promise<http.Server>((resolve) => {
    server.listen(webPort, '127.0.0.1', () => resolve(server));
  });
}

test.describe('Phase 2 Full Browser & Responsive E2E Audit', () => {
  let otpServer: http.Server | null = null;
  let proxyServer: http.Server | null = null;
  let liveOtpProxyServer: http.Server | null = null;
  let apiProc: ChildProcess | null = null;
  let liveOtpApiProc: ChildProcess | null = null;
  const issuedOtps = new Map<string, string>();

  test.beforeAll(async () => {
    await fs.mkdir(SCREENSHOT_DIR, { recursive: true });
    await fs.mkdir(TEMP_STORAGE_ROOT, { recursive: true });
    await fs.writeFile(TEMP_UPLOAD_PATH, Buffer.from(VALID_PNG_BASE64, 'base64'));
    await fs.writeFile(TEMP_BAD_SIG_UPLOAD_PATH, Buffer.from('not-actually-a-png-file', 'utf8'));
    await fs.writeFile(TEMP_TXT_UPLOAD_PATH, Buffer.from('plain text file', 'utf8'));

    // In-test HTTP OTP responder (only for isolated E2E stack; EMAIL_MOCK_MODE remains false)
    otpServer = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as {
        email?: string;
        otp?: string;
      };
      res.setHeader('Content-Type', 'application/json');

      if (req.url === '/api/send-otp' && body.email) {
        const otp = '739204';
        issuedOtps.set(body.email.toLowerCase(), otp);
        res.end(JSON.stringify({ success: true, message: 'OTP sent', expiresIn: '15m' }));
        return;
      }
      if (req.url === '/api/verify-otp' && body.email && body.otp) {
        const expected = issuedOtps.get(body.email.toLowerCase());
        if (expected && body.otp === expected) {
          res.end(JSON.stringify({ success: true, message: 'OTP verified' }));
        } else {
          res.statusCode = 400;
          res.end(JSON.stringify({ success: false, message: 'Invalid or expired OTP code' }));
        }
        return;
      }
      if (req.url === '/api/send-email') {
        res.end(JSON.stringify({ success: true, message: 'Notification sent' }));
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ success: false, message: 'Not found' }));
    });

    await new Promise<void>((resolve) => {
      otpServer!.listen(0, '127.0.0.1', () => resolve());
    });
    const otpAddress = otpServer.address();
    if (!otpAddress || typeof otpAddress === 'string') {
      throw new Error('Failed to bind local test OTP HTTP server');
    }

    const isolatedEnv: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: TEST_DATABASE_URL,
      API_PORT: String(ISOLATED_API_PORT),
      WEB_URL: ISOLATED_WEB_URL,
      STORAGE_DRIVER: 'cloudinary',
      CLOUDINARY_FOLDER: 'creatiq/test',
      STORAGE_ROOT: TEMP_STORAGE_ROOT,
      EMAIL_MOCK_MODE: 'false',
      EMAIL_SERVICE_URL: `http://127.0.0.1:${otpAddress.port}`,
    };

    const liveOtpEnv: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: TEST_DATABASE_URL,
      API_PORT: String(LIVE_OTP_API_PORT),
      WEB_URL: LIVE_WEB_URL,
      STORAGE_ROOT: TEMP_STORAGE_ROOT,
      EMAIL_MOCK_MODE: 'false',
    };

    apiProc = spawn(process.execPath, ['apps/api/dist/index.js'], {
      cwd: process.cwd(),
      env: isolatedEnv,
      stdio: 'pipe',
    });
    liveOtpApiProc = spawn(process.execPath, ['apps/api/dist/index.js'], {
      cwd: process.cwd(),
      env: liveOtpEnv,
      stdio: 'pipe',
    });

    await Promise.all([
      waitForHttpReady(`http://127.0.0.1:${ISOLATED_API_PORT}/health`),
      waitForHttpReady(`http://127.0.0.1:${LIVE_OTP_API_PORT}/health`),
    ]);

    proxyServer = await startUiApiProxy(ISOLATED_WEB_PORT, ISOLATED_API_PORT);
    liveOtpProxyServer = await startUiApiProxy(LIVE_OTP_WEB_PORT, LIVE_OTP_API_PORT);
    await Promise.all([
      waitForHttpReady(`${ISOLATED_WEB_URL}/login`),
      waitForHttpReady(`${LIVE_WEB_URL}/login`),
    ]);
  });

  test.afterAll(async () => {
    if (proxyServer) {
      await new Promise<void>((resolve) => proxyServer!.close(() => resolve()));
    }
    if (liveOtpProxyServer) {
      await new Promise<void>((resolve) => liveOtpProxyServer!.close(() => resolve()));
    }
    if (apiProc) apiProc.kill('SIGTERM');
    if (liveOtpApiProc) liveOtpApiProc.kill('SIGTERM');
    if (otpServer) {
      await new Promise<void>((resolve) => otpServer!.close(() => resolve()));
    }

    const { query, closePool } = await import('../../apps/api/dist/db/pool.js');
    const leftoverMedia = await query<{ public_id: string | null; resource_type: string | null }>(
      `SELECT public_id, resource_type FROM media_assets WHERE user_id IN (SELECT id FROM users WHERE email = ANY($1::text[]))`,
      [createdEmails],
    );
    if (leftoverMedia.rows.some((r) => Boolean(r.public_id))) {
      const { v2: cloudinary } = await import('cloudinary');
      cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET,
        secure: true,
      });
      for (const row of leftoverMedia.rows) {
        if (row.public_id) {
          await cloudinary.uploader
            .destroy(row.public_id, {
              resource_type: row.resource_type === 'image' ? 'image' : 'video',
              type: 'authenticated',
              invalidate: true,
            })
            .catch(() => undefined);
        }
      }
    }
    await query(
      `DELETE FROM storage_cleanup_outbox WHERE target_user_id IN (SELECT id FROM users WHERE email = ANY($1::text[]))`,
      [createdEmails],
    );
    await query(`DELETE FROM auth_otp_challenges WHERE email = ANY($1::text[])`, [createdEmails]);
    await query(`DELETE FROM users WHERE email = ANY($1::text[])`, [createdEmails]);
    await closePool();

    await fs.rm(TEMP_STORAGE_ROOT, { recursive: true, force: true });
    await fs.rm(TEMP_UPLOAD_PATH, { force: true });
    await fs.rm(TEMP_BAD_SIG_UPLOAD_PATH, { force: true });
    await fs.rm(TEMP_TXT_UPLOAD_PATH, { force: true });
  });

  test('Suite A: Live http://localhost:3000 auth routes, real OTP send + error/loading states & responsive checks', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);

    // 1. Home page health cards + loading/refresh state
    await page.goto(`${LIVE_WEB_URL}/`, { waitUntil: 'networkidle' });
    await expect(page.getByText('API Server')).toBeVisible();
    await expect(page.getByText('OK', { exact: true })).toBeVisible();
    await expect(page.getByText('PostgreSQL 18.3')).toBeVisible();
    await expect(page.getByText('UP', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Redis (BullMQ)')).toBeVisible();
    await page.getByRole('button', { name: /Refresh Health/i }).click();
    await checkResponsiveAndScreenshot(page, 'home-health');

    // 2. Register client password mismatch error + real live OTP dispatch
    await page.goto(`${LIVE_WEB_URL}/register`, { waitUntil: 'networkidle' });
    await page.locator('#email').fill(liveRegEmail);
    await page.locator('#password').fill('LivePhase2Pass1!');
    await page.locator('#confirmPassword').fill('MismatchPass1!');
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.getByText('Passwords do not match')).toBeVisible();

    await page.locator('#confirmPassword').fill('LivePhase2Pass1!');
    await checkResponsiveAndScreenshot(page, 'register');
    await page.getByRole('button', { name: 'Create Account' }).click();

    await expect(page).toHaveURL(/\/verify-otp/);
    await expect(page.locator('#email')).toHaveValue(liveRegEmail);

    // Verify wrong OTP against LIVE production microservice (400 OTP_INVALID)
    guards.allowNextHttpError('/api/v1/auth/verify-otp', 400);
    await page.locator('#otp').fill('000000');
    await page.getByRole('button', { name: 'Verify & Open Workspace' }).click();
    await expect(page.locator('p.text-red-300')).toBeVisible();
    await checkResponsiveAndScreenshot(page, 'verify-otp');

    // 3. Forgot Password & Reset Password routes responsive check
    await page.goto(`${LIVE_WEB_URL}/forgot-password`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Forgot password.' })).toBeVisible();
    await checkResponsiveAndScreenshot(page, 'forgot-password');

    await page.goto(`${LIVE_WEB_URL}/reset-password`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Reset password.' })).toBeVisible();
    await checkResponsiveAndScreenshot(page, 'reset-password');

    // 4. Login wrong credentials error state + responsive check
    await page.goto(`${LIVE_WEB_URL}/login`, { waitUntil: 'networkidle' });
    guards.allowNextHttpError('/api/v1/auth/login', 401);
    await page.locator('#email').fill(liveRegEmail);
    await page.locator('#password').fill('WrongPassword99!');
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText('Invalid email or password')).toBeVisible();
    await checkResponsiveAndScreenshot(page, 'login');

    guards.assertClean();
  });

  test('Suite B: Full end-to-end journey (register > OTP > login > create project > upload > download > delete > reset password > logout) at desktop & 390x844', async ({
    page,
  }) => {
    const guards = attachPageGuards(page);
    const initialPassword = 'E2ePassword1!';
    const resetPassword = 'E2eNewPassword2!';

    // 1. Register -> Verify OTP (wrong OTP error first, then real issued OTP) -> Dashboard empty state
    await page.goto(`${ISOLATED_WEB_URL}/register`, { waitUntil: 'networkidle' });
    await page.locator('#email').fill(e2eEmail);
    await page.locator('#password').fill(initialPassword);
    await page.locator('#confirmPassword').fill(initialPassword);

    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page).toHaveURL(/\/verify-otp/);
    await expect(page.locator('#email')).toHaveValue(e2eEmail);

    guards.allowNextHttpError('/api/v1/auth/verify-otp', 400);
    await page.locator('#otp').fill('999999');
    await page.getByRole('button', { name: 'Verify & Open Workspace' }).click();
    await expect(page.getByText(/Invalid or expired OTP code/i)).toBeVisible();

    await page.locator('#otp').fill('739204');
    await page.getByRole('button', { name: 'Verify & Open Workspace' }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    // 2. Dashboard empty state + Refresh loading + responsive
    await expect(page.getByText(/No projects yet\./i)).toBeVisible();
    await expect(page.getByText(/No recent workspace events\./i)).toBeVisible();
    await page.getByRole('button', { name: 'Refresh' }).click();
    await checkResponsiveAndScreenshot(page, 'dashboard-empty');

    // 3. Logout -> Wrong Login Error -> Real Login
    await page.getByRole('button', { name: /Sign out/i }).click();
    await expect(page).toHaveURL(/\/login/);

    guards.allowNextHttpError('/api/v1/auth/login', 401);
    await page.locator('#email').fill(e2eEmail);
    await page.locator('#password').fill('WrongPassword1!');
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText('Invalid email or password')).toBeVisible();

    await page.locator('#password').fill(initialPassword);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    // 4. Create project -> /projects/[id] empty media state -> save changes -> upload -> preview -> download
    await page.locator('#projectType').selectOption('instagram_image_post');
    await page.locator('#title').fill('Phase 2 Audit Post');
    await page.locator('#topic').fill('Dark studio lighting tips');
    await page.locator('#aspectRatio').selectOption('4:5');
    await page.locator('#visualStyle').selectOption('editorial');
    await page.getByRole('button', { name: 'Create Project' }).click();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+/);

    await expect(page.getByText('No media files attached to this project yet.')).toBeVisible();
    await page.locator('#title').fill('Phase 2 Audit Post Updated');
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByText('Project settings saved.')).toBeVisible();

    // Verify clear UI error on wrong file type & magic-byte mismatch before valid upload
    await page.locator('input[type="file"]').setInputFiles(TEMP_TXT_UPLOAD_PATH);
    await page.getByRole('button', { name: 'Upload to Project' }).click();
    await expect(page.getByText(/Unsupported file type/i)).toBeVisible();

    guards.allowNextHttpError('/api/v1/media/upload', 400);
    await page.locator('input[type="file"]').setInputFiles(TEMP_BAD_SIG_UPLOAD_PATH);
    await page.getByRole('button', { name: 'Upload to Project' }).click();
    await expect(page.getByText(/File signature is invalid or unsupported/i)).toBeVisible();

    await page.locator('input[type="file"]').setInputFiles(TEMP_UPLOAD_PATH);
    await page.getByRole('button', { name: 'Upload to Project' }).click();
    await expect(page.getByText('Media file uploaded to project workspace.')).toBeVisible();
    await expect(page.getByText('pw_sample_cover.png', { exact: true })).toBeVisible();
    await expect(page.getByText('Attached user_upload: pw_sample_cover.png')).toBeVisible();

    // Test Preview popup + Download event from /projects/[id]
    const [previewPage] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('link', { name: 'Preview' }).first().click(),
    ]);
    await previewPage.waitForLoadState('load');
    await previewPage.close();

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: 'Download' }).first().click(),
    ]);
    expect(download.suggestedFilename()).toContain('pw_sample_cover.png');
    const downloadedPath = await download.path();
    expect(downloadedPath).toBeTruthy();
    const dlStat = await fs.stat(downloadedPath!);
    expect(dlStat.size).toBeGreaterThan(0);
    await checkResponsiveAndScreenshot(page, 'project-detail');

    const projectAUrlMatch = page.url().match(/\/projects\/([0-9a-f-]+)/);
    expect(projectAUrlMatch).toBeTruthy();
    const projectAId = projectAUrlMatch![1];

    // Extract User 1 asset ID from media stream URL on page for cross-user 404 test
    const previewHref = await page.getByRole('link', { name: 'Preview' }).first().getAttribute('href');
    expect(previewHref).toMatch(/^\/api\/v1\/media\/[0-9a-f-]+\/stream$/);

    // 4b. Cross-user 404 isolation + Account deletion via real UI in separate browser context (User 2)
    const browserInstance = page.context().browser()!;
    const user2Context = await browserInstance.newContext();
    const user2Page = await user2Context.newPage();
    const user2Guards = attachPageGuards(user2Page);

    await user2Page.goto(`${ISOLATED_WEB_URL}/register`, { waitUntil: 'networkidle' });
    await user2Page.locator('#email').fill(e2eUser2Email);
    await user2Page.locator('#password').fill(initialPassword);
    await user2Page.locator('#confirmPassword').fill(initialPassword);
    await user2Page.getByRole('button', { name: 'Create Account' }).click();
    await expect(user2Page).toHaveURL(/\/verify-otp/);
    await user2Page.locator('#otp').fill('739204');
    const user2DashResponse = user2Page.waitForResponse(
      (res) => res.url().includes('/api/v1/dashboard') && res.status() === 200,
    );
    await user2Page.getByRole('button', { name: 'Verify & Open Workspace' }).click();
    await expect(user2Page).toHaveURL(/\/dashboard/);
    await user2DashResponse;
    await user2Page.waitForLoadState('networkidle');
    await expect(user2Page.getByText(/No projects yet\./i)).toBeVisible();

    // User 2 tries opening User 1's project URL & streaming User 1's media asset -> strictly 404
    // Register /history first so substring matching cannot consume the parent project URL's allowance.
    user2Guards.allowNextHttpError(`/api/v1/projects/${projectAId}/history`, 404);
    user2Guards.allowNextHttpError(`/api/v1/projects/${projectAId}`, 404);
    await user2Page.goto(`${ISOLATED_WEB_URL}/projects/${projectAId}`, { waitUntil: 'networkidle' });
    await expect(user2Page.getByText('Project not found').first()).toBeVisible();

    const crossMediaRes = await user2Page.request.get(`${ISOLATED_WEB_URL}${previewHref}`);
    expect(crossMediaRes.status()).toBe(404);

    // User 2 permanently deletes their own account via /settings UI -> redirects to /login & login fails 401
    await user2Page.getByRole('link', { name: 'Settings' }).click();
    await expect(user2Page).toHaveURL(/\/settings/);
    await user2Page.locator('#password').fill(initialPassword);
    await user2Page.locator('#confirmText').fill('DELETE');
    await user2Page.getByRole('button', { name: 'Permanently Delete Account' }).click();
    await expect(user2Page).toHaveURL(/\/login/);
    await user2Page.waitForLoadState('networkidle');

    user2Guards.allowNextHttpError('/api/v1/auth/login', 401);
    await user2Page.locator('#email').fill(e2eUser2Email);
    await user2Page.locator('#password').fill(initialPassword);
    await user2Page.getByRole('button', { name: 'Sign In' }).click();
    await expect(user2Page.getByText('Invalid email or password')).toBeVisible();

    user2Guards.assertClean();
    await user2Context.close();

    // 4c. Create & verify video_reel project (9:16, 60s, adam) via /dashboard
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await page.locator('#projectType').selectOption('video_reel');
    await page.locator('#title').fill('Phase 2 Video Reel Check');
    await page.locator('#topic').fill('AI Studio 60s vertical reel');
    await page.locator('#aspectRatio').selectOption('9:16');
    await page.locator('#duration').selectOption('60');
    await page.locator('#voiceId').selectOption('adam');
    await page.getByRole('button', { name: 'Create Project' }).click();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+/);
    await expect(page.getByText('Video Reel · 9:16 · draft')).toBeVisible();
    await page.getByRole('button', { name: 'Delete Project' }).click();
    await page.getByRole('button', { name: 'Confirm Delete' }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    // Re-open original User 1 project so /library and deletion steps continue cleanly
    await page.getByRole('link', { name: /Phase 2 Audit Post Updated/ }).first().click();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+/);

    // 5. Navigate to /library -> verify image preview + filter + dashboard counts + delete asset -> empty state
    await page.getByRole('link', { name: 'Media Library' }).click();
    await expect(page).toHaveURL(/\/library/);
    await expect(page.getByText('Your Assets (1)')).toBeVisible();
    await expect
      .poll(async () =>
        page
          .locator('img[alt="pw_sample_cover.png"]')
          .evaluate(
            (img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0,
          ),
      )
      .toBe(true);
    await checkResponsiveAndScreenshot(page, 'library-populated');

    // Verify dashboard populated metrics
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText('Phase 2 Audit Post Updated').first()).toBeVisible();
    await checkResponsiveAndScreenshot(page, 'dashboard-populated');

    // Delete asset from /library -> empty state
    await page.getByRole('link', { name: 'Media Library' }).click();
    await expect(page).toHaveURL(/\/library/);
    await page.getByRole('button', { name: 'Delete' }).first().click();
    await expect(page.getByText('No media assets stored yet.')).toBeVisible();

    // Delete project from /projects/[id]
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await page.getByRole('link', { name: /Phase 2 Audit Post Updated/ }).first().click();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+/);
    await page.getByRole('button', { name: 'Delete Project' }).click();
    await page.getByRole('button', { name: 'Confirm Delete' }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText(/No projects yet\./i)).toBeVisible();

    // 6. Visit /settings -> validate error state -> responsive screenshot -> logout -> reset password -> login with new password -> logout
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/\/settings/);
    await expect(page.getByText(e2eEmail).last()).toBeVisible();
    await page.locator('#password').fill(initialPassword);
    await page.locator('#confirmText').fill('NOPE');
    await page.getByRole('button', { name: 'Permanently Delete Account' }).click();
    await expect(page.getByText('Type DELETE to confirm permanent account removal.')).toBeVisible();
    await checkResponsiveAndScreenshot(page, 'settings');

    // Logout
    await page.getByRole('button', { name: /Sign out/i }).click();
    await expect(page).toHaveURL(/\/login/);

    // Unauthenticated guard check on /dashboard redirects back to /login
    guards.allowNextHttpError('/api/v1/auth/me', 401);
    await page.goto(`${ISOLATED_WEB_URL}/dashboard`, { waitUntil: 'networkidle' });
    await expect(page).toHaveURL(/\/login/);

    // Forgot password -> Reset password -> Login with new password -> Logout
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await expect(page).toHaveURL(/\/forgot-password/);
    await page.locator('#email').fill(e2eEmail);
    await page.getByRole('button', { name: 'Send Reset OTP' }).click();
    await expect(page).toHaveURL(/\/reset-password/);

    await page.locator('#otp').fill('739204');
    await page.locator('#newPassword').fill(resetPassword);
    await page.getByRole('button', { name: 'Reset Password' }).click();
    await expect(page.getByText(/Password updated and previous sessions revoked/i)).toBeVisible();
    await expect(page).toHaveURL(/\/login/);

    // Confirm old password rejected & new password works
    guards.allowNextHttpError('/api/v1/auth/login', 401);
    await page.locator('#email').fill(e2eEmail);
    await page.locator('#password').fill(initialPassword);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText('Invalid email or password')).toBeVisible();

    await page.locator('#password').fill(resetPassword);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.getByRole('button', { name: /Sign out/i }).click();
    await expect(page).toHaveURL(/\/login/);

    guards.assertClean();
  });
});
