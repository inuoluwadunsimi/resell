/**
 * Applies pending migrations from ./drizzle, then exits. Production containers run it before
 * starting the API (`node dist/db/migrate.js && node dist/main.js`); locally use
 * `pnpm db:migrate`. Same bookkeeping table as drizzle-kit, so either can run.
 */
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

// Any fixed number; only this script takes it.
const LOCK_ID = 727_001;

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  // Two containers starting together must not both migrate.
  await client.query('select pg_advisory_lock($1)', [LOCK_ID]);
  await migrate(drizzle({ client }), {
    migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)),
  });
  console.warn('Migrations applied');
} catch (error) {
  console.error('Migration failed', error);
  process.exitCode = 1;
} finally {
  await client.query('select pg_advisory_unlock($1)', [LOCK_ID]).catch(() => undefined);
  await client.end();
}
