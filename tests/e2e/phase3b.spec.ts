import { test, expect, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { requireTestDatabase } from '../lib/requireTestDatabase.mjs';

const TEST_DATABASE_URL = requireTestDatabase();

const ISOLATED_API_PORT = 4103;
const ISOLATED_WEB_PORT = 3103;
const ISOLATED_WEB_URL = `http://127.0.0.1:${ISOLATED_WEB_PORT}`;

const SCREENSHOT_DIR =
  'C:/Users/User/.gemini/antigravity/brain/43b9c75f-06bf-41bc-9942-c262d2b60c0e/playwright_screenshots';
const TEMP_STORAGE_ROOT =
  'C:/Users/User/.gemini/antigravity/brain/43b9c75f-06bf-41bc-9942-c262d2b60c0e/scratch/pw3b_storage';

const DESKTOP_VIEWPORT = { width: 1440, height: 900 };
const MOBILE_VIEWPORT = { width: 390, height: 844 };

function attachPageGuards(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];
  const unexpectedHttpErrors: string[] = [];

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('requestfailed', (req) => {
    const errText = req.failure()?.errorText ?? 'failed';
    if (errText === 'net::ERR_ABORTED' && req.url().includes('_rsc=')) {
      return;
    }
    failedRequests.push(`${req.method()} ${req.url()} (${errText})`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      unexpectedHttpErrors.push(`${res.status()} ${res.request().method()} ${res.url()}`);
    }
  });

  return {
    assertClean() {
      expect(pageErrors, `Page errors: ${pageErrors.join('; ')}`).toEqual([]);
      expect(consoleErrors, `Console errors: ${consoleErrors.join('; ')}`).toEqual([]);
      expect(failedRequests, `Failed requests: ${failedRequests.join('; ')}`).toEqual([]);
      expect(unexpectedHttpErrors, `HTTP >=400: ${unexpectedHttpErrors.join('; ')}`).toEqual([]);
    },
  };
}

async function assertNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow on ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

async function checkResponsiveAndScreenshot(page: Page, name: string): Promise<void> {
  await page.setViewportSize(DESKTOP_VIEWPORT);
  await page.waitForTimeout(150);
  await assertNoHorizontalOverflow(page, `${name} desktop`);
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${name}-desktop.png`),
    fullPage: true,
  });

  await page.setViewportSize(MOBILE_VIEWPORT);
  await page.waitForTimeout(150);
  await assertNoHorizontalOverflow(page, `${name} mobile`);
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${name}-mobile.png`),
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
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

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

async function manualRefreshUntilVisible(page: Page, locatorText: string, maxTries = 18) {
  const refreshBtn = page.getByRole('button', { name: 'Refresh Status' });
  for (let i = 0; i < maxTries; i++) {
    const count = await page.getByText(locatorText, { exact: false }).count();
    if (count > 0) return;
    await page.waitForTimeout(500);
    await expect(refreshBtn).toBeEnabled();
    await refreshBtn.click();
    await page.waitForTimeout(250);
  }
  await expect(page.getByText(locatorText, { exact: false }).first()).toBeVisible();
}

const runId = crypto.randomBytes(4).toString('hex');
const testEmail = `pw3b.${runId}@creatiq.studio`;
const testPassword = 'Phase3bUiPassword1!';
let projectId = '';
let timeoutProjectId = '';

test.describe('Phase 3B Script & Storyboard Studio UI E2E', () => {
  let apiProc: ChildProcess | null = null;
  let workerProc: ChildProcess | null = null;
  let proxyServer: http.Server | null = null;

  test.beforeAll(async () => {
    await fs.mkdir(SCREENSHOT_DIR, { recursive: true });
    await fs.mkdir(TEMP_STORAGE_ROOT, { recursive: true });

    const { hashPassword } = await import('../../apps/api/dist/lib/password.js');
    const pwHash = await hashPassword(testPassword);

    const pg = await import('pg');
    const pool = new pg.default.Pool({
      connectionString: TEST_DATABASE_URL,
      ssl: TEST_DATABASE_URL.includes('sslmode=require') ? { rejectUnauthorized: false } : false,
    });
    try {
      const userRes = await pool.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, is_verified, verified_at) VALUES ($1, $2, TRUE, NOW()) RETURNING id`,
        [testEmail, pwHash],
      );
      const userId = userRes.rows[0]!.id;

      const proj1 = await pool.query<{ id: string }>(
        `INSERT INTO projects (user_id, project_type, title, topic, context, duration_preset_sec, aspect_ratio, visual_style)
         VALUES ($1, 'video_reel', 'PW3B Studio Reel', '3 morning habits for focus', 'Creators working remotely', 30, '9:16', 'cinematic')
         RETURNING id`,
        [userId],
      );
      projectId = proj1.rows[0]!.id;

      const proj2 = await pool.query<{ id: string }>(
        `INSERT INTO projects (user_id, project_type, title, topic, context, duration_preset_sec, aspect_ratio, visual_style)
         VALUES ($1, 'video_reel', 'PW3B Timeout Reel', 'Timeout recovery UI demo', 'Demo context', 15, '9:16', 'editorial')
         RETURNING id`,
        [userId],
      );
      timeoutProjectId = proj2.rows[0]!.id;
    } finally {
      await pool.end();
    }

    const queuePrefix = `creatiq_pw3b_${runId}`;
    const isolatedEnv: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: TEST_DATABASE_URL,
      API_PORT: String(ISOLATED_API_PORT),
      WEB_URL: ISOLATED_WEB_URL,
      QUEUE_PREFIX: queuePrefix,
      AI_TEXT_PROVIDER: 'fake',
      GEMINI_TEXT_MODEL: 'gemini-3.5-flash-lite',
      GEMINI_REQUEST_TIMEOUT_MS: '1000',
      STORAGE_DRIVER: 'cloudinary',
      CLOUDINARY_FOLDER: 'creatiq/test',
      STORAGE_ROOT: TEMP_STORAGE_ROOT,
      EMAIL_MOCK_MODE: 'false',
    };

    apiProc = spawn(process.execPath, ['apps/api/dist/index.js'], {
      cwd: process.cwd(),
      env: isolatedEnv,
      stdio: 'pipe',
    });
    workerProc = spawn(process.execPath, ['apps/worker/dist/index.js'], {
      cwd: process.cwd(),
      env: isolatedEnv,
      stdio: 'pipe',
    });

    await waitForHttpReady(`http://127.0.0.1:${ISOLATED_API_PORT}/health`);
    proxyServer = await startUiApiProxy(ISOLATED_WEB_PORT, ISOLATED_API_PORT);
    await waitForHttpReady(`${ISOLATED_WEB_URL}/login`);
  });

  test.afterAll(async () => {
    if (proxyServer) {
      await new Promise<void>((resolve) => proxyServer!.close(() => resolve()));
    }
    if (workerProc) workerProc.kill('SIGTERM');
    if (apiProc) apiProc.kill('SIGTERM');

    const pg = await import('pg');
    const pool = new pg.default.Pool({
      connectionString: TEST_DATABASE_URL,
      ssl: TEST_DATABASE_URL.includes('sslmode=require') ? { rejectUnauthorized: false } : false,
    });
    try {
      await pool.query(
        `DELETE FROM usage_records WHERE user_id IN (SELECT id FROM users WHERE email = $1)`,
        [testEmail],
      );
      await pool.query(`DELETE FROM users WHERE email = $1`, [testEmail]);
    } finally {
      await pool.end();
    }
  });

  test('runs complete Script + Storyboard Studio, unsaved guard, outdated state & UNKNOWN retry modal', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const guards = attachPageGuards(page);
    await page.setViewportSize(DESKTOP_VIEWPORT);

    await page.goto(`${ISOLATED_WEB_URL}/login`, { waitUntil: 'networkidle' });
    await page.locator('#email').fill(testEmail);
    await page.locator('#password').fill(testPassword);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await page.waitForURL('**/dashboard');
    const studioLink = page.getByRole('link', { name: /PW3B Studio Reel/i });
    await expect(studioLink).toBeVisible();
    await page.waitForLoadState('networkidle');
    await studioLink.click();
    await page.waitForURL(`**/projects/${projectId}`);
    await page.waitForLoadState('networkidle');

    // Empty state + remaining daily budget displayed
    await expect(page.getByText('Daily Budget Remaining')).toBeVisible();
    await expect(page.getByText('$0.5000 / $0.50')).toBeVisible();
    await expect(page.getByText('Scripts: 0/3')).toBeVisible();
    await expect(page.getByText('Approve a script version above before generating a storyboard.')).toBeVisible();

    // Generate Brief & Script -> manual Refresh Status -> Script v1 appears
    await page.getByRole('button', { name: 'Generate Brief & Script' }).click();
    await manualRefreshUntilVisible(page, 'Full Narration');
    await expect(page.getByText('Enhanced Brief (Stage P2)')).toBeVisible();
    await checkResponsiveAndScreenshot(page, 'studio-script-v1');

    // Unsaved edits guard check
    await page.getByRole('button', { name: 'Edit Script' }).click();
    const titleInput = page.locator('input[type="text"]').first();
    await titleInput.fill('PW3B Script v2 — Edited');
    await page.getByRole('button', { name: 'Refresh Status' }).click();
    await expect(page.getByRole('dialog', { name: 'Unsaved Edits Will Be Lost' })).toBeVisible();
    await page.getByRole('button', { name: 'Keep Editing' }).click();

    await page.getByRole('button', { name: 'Save as New Version' }).click();
    await expect(page.getByText('Saved Script v2 (User Edit)')).toBeVisible();

    // Approve & Generate Storyboard -> manual Refresh -> Storyboard v1 appears
    await page.getByRole('button', { name: 'Approve & Generate Storyboard' }).click();
    await manualRefreshUntilVisible(page, 'Visual still prompt:');

    // Edit storyboard scenes -> Save v2 -> Approve Storyboard (STOP)
    await page.getByRole('button', { name: 'Edit Scenes' }).click();
    await page.getByRole('button', { name: 'Save New Storyboard Version' }).click();
    await expect(page.getByText('Saved Storyboard v2 (User Edit)')).toBeVisible();

    await page.getByRole('button', { name: 'Approve Storyboard (Finish Pre-Production)' }).click();
    await expect(page.getByText('Pre-Production Approved')).toBeVisible();
    await expect(page.getByText('Approved & Locked (STOP)')).toBeVisible();
    await checkResponsiveAndScreenshot(page, 'studio-approved');

    // Edit script after storyboard approval -> marks storyboard Outdated cleanly
    await page.getByRole('button', { name: 'Edit (Create New Version)' }).first().click();
    await page.getByRole('button', { name: 'Save as New Version' }).click();
    await expect(page.getByText('Storyboard Outdated — Script Changed')).toBeVisible();
    await checkResponsiveAndScreenshot(page, 'studio-outdated');

    // Timeout UNKNOWN -> explicit confirmation warning dialog -> recover cleanly
    await page.goto(`${ISOLATED_WEB_URL}/projects/${timeoutProjectId}`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.getByRole('button', { name: 'Generate Brief & Script' })).toBeEnabled();
    await page.route(`**/api/v1/projects/${timeoutProjectId}/studio/generate-script`, async (route) => {
      const headers = {
        ...route.request().headers(),
        'x-creatiq-fake-scenario': 'timeout_unknown',
      };
      await route.continue({ headers });
    });
    await page.getByRole('button', { name: 'Generate Brief & Script' }).click();
    await page.unroute(`**/api/v1/projects/${timeoutProjectId}/studio/generate-script`);

    await page.waitForTimeout(1300);
    await manualRefreshUntilVisible(page, 'Stage P2 Timed Out (Outcome UNKNOWN)');
    await checkResponsiveAndScreenshot(page, 'studio-unknown');

    await page.getByRole('button', { name: 'Retry Stage (May Charge Again)' }).click();
    await expect(
      page.getByRole('dialog', { name: 'Confirm Retry of Timed-Out Stage' }),
    ).toBeVisible();
    await page
      .getByLabel('I understand retrying this UNKNOWN stage may charge my daily budget again.')
      .check();
    await page.getByRole('button', { name: 'Confirm & Retry Stage' }).click();

    await manualRefreshUntilVisible(page, 'Full Narration');
    await expect(page.getByText('Enhanced Brief (Stage P2)')).toBeVisible();

    guards.assertClean();
  });
});
