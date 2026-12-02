import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Redis } from 'ioredis';
import pg from 'pg';
import { testEnv } from './test-env.js';

/** Creates the test database if needed, migrates it, and clears the test Redis db. */
export default async function setup(): Promise<void> {
  const { DATABASE_URL, REDIS_URL } = testEnv();

  const target = new URL(DATABASE_URL);
  const dbName = target.pathname.slice(1);
  const admin = new URL(DATABASE_URL);
  admin.pathname = '/postgres';
  const adminClient = new pg.Client({ connectionString: admin.toString() });
  await adminClient.connect();
  const { rowCount } = await adminClient.query('select 1 from pg_database where datname = $1', [
    dbName,
  ]);
  if (!rowCount) await adminClient.query(`create database "${dbName.replaceAll('"', '""')}"`);
  await adminClient.end();

  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  await migrate(drizzle(pool), { migrationsFolder: './drizzle' });
  await pool.query(
    'truncate table users, sessions, bank_accounts, events, listings, ticket_assets, ticket_fingerprints, orders, payouts, payments, refunds, disputes, dispute_messages, ratings, notifications, bids, bid_fundings, bid_history, webhook_events, ledger_lines, ledger_transactions, ledger_accounts cascade',
  );
  await pool.end();

  const redis = new Redis(REDIS_URL);
  await redis.flushdb();
  await redis.quit();
}
