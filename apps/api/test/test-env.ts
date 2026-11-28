import { existsSync } from 'node:fs';

/**
 * e2e tests create and wipe data, so they never run against the dev database or Redis db.
 * TEST_DATABASE_URL / TEST_REDIS_URL win; otherwise derive `<db>_test` and Redis db 15.
 */
export function testEnv(): { DATABASE_URL: string; REDIS_URL: string } {
  if (existsSync('.env')) process.loadEnvFile('.env');

  const databaseUrl = process.env.TEST_DATABASE_URL ?? deriveDatabaseUrl(required('DATABASE_URL'));
  const redisUrl = process.env.TEST_REDIS_URL ?? deriveRedisUrl(required('REDIS_URL'));
  return { DATABASE_URL: databaseUrl, REDIS_URL: redisUrl };
}

function required(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error(`${key} must be set to run e2e tests`);
  return value;
}

function deriveDatabaseUrl(url: string): string {
  const parsed = new URL(url);
  const name = parsed.pathname.replace(/^\//, '');
  if (!name.endsWith('_test')) parsed.pathname = `/${name}_test`;
  return parsed.toString();
}

function deriveRedisUrl(url: string): string {
  const parsed = new URL(url);
  parsed.pathname = '/15';
  return parsed.toString();
}
