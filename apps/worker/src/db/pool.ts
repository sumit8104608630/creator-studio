import { Pool } from 'pg';
import type { DependencyState } from '@creatiq/shared';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 3_000,
});

pool.on('error', (err) => {
  logger.error('Unexpected worker PostgreSQL error', { error: err.message });
});

export async function checkPostgresHealth(): Promise<DependencyState> {
  try {
    await pool.query('SELECT 1');
    return 'up';
  } catch {
    return 'down';
  }
}

export async function closePool(): Promise<void> {
  await pool.end();
}
