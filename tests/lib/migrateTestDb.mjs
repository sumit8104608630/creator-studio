import { requireTestDatabase } from './requireTestDatabase.mjs';

const testDbUrl = requireTestDatabase();
process.env.DATABASE_URL = testDbUrl;

await import('../../apps/api/dist/db/migrate.js');
