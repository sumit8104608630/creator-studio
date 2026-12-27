import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { resolvePostgresSsl, type DependencyState } from '@creatiq/shared';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  ssl: resolvePostgresSsl(env.DATABASE_URL, env.DATABASE_SSL),
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on('error', (err) => {
  logger.error('Unexpected PostgreSQL pool error', { error: err.message });
});

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<QueryResult<T>> {
  return pool.query<T>(text, [...params]);
}

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  const onError = (err: Error) => {
    logger.warn('PostgreSQL checked-out client error', { error: err.message });
  };
  client.on('error', onError);
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.removeListener('error', onError);
    client.release();
  }
}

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
