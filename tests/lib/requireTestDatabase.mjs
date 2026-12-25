import path from 'node:path';
import dotenv from 'dotenv';

function normalizeDbTarget(rawUrl) {
  const parsed = new URL(rawUrl.trim());
  const defaultPort = parsed.port || '5432';
  const dbName = parsed.pathname.replace(/^\/+/, '');
  return `${parsed.protocol}//${parsed.hostname.toLowerCase()}:${defaultPort}/${dbName}`;
}

/**
 * Enforces isolated test execution against DATABASE_URL_TEST.
 * Refuses to proceed if DATABASE_URL_TEST is missing or targets the same database as DATABASE_URL.
 */
export function requireTestDatabase(repoRoot = process.cwd()) {
  dotenv.config({ path: path.resolve(repoRoot, '.env') });

  const mainUrl = (
    process.env.__CREATIQ_ORIGINAL_DATABASE_URL ||
    process.env.DATABASE_URL ||
    ''
  ).trim();
  const testUrl = (process.env.DATABASE_URL_TEST || '').trim();

  if (!testUrl) {
    throw new Error(
      'REFUSED: DATABASE_URL_TEST is not set. Configure an isolated test database in .env (DATABASE_URL_TEST) before running test suites.',
    );
  }

  let normalizedTest;
  try {
    normalizedTest = normalizeDbTarget(testUrl);
  } catch {
    throw new Error('REFUSED: DATABASE_URL_TEST is not a valid PostgreSQL connection URL.');
  }

  if (mainUrl) {
    let normalizedMain = mainUrl;
    try {
      normalizedMain = normalizeDbTarget(mainUrl);
    } catch {
      // Fallback to raw trimmed string check if mainUrl is unparseable
    }

    if (testUrl === mainUrl || normalizedTest === normalizedMain) {
      throw new Error(
        'REFUSED: DATABASE_URL_TEST must not point to the same database as DATABASE_URL.',
      );
    }

    process.env.__CREATIQ_ORIGINAL_DATABASE_URL = mainUrl;
  }

  process.env.DATABASE_URL = testUrl;
  return testUrl;
}
