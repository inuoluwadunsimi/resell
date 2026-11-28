import { authenticationStoreContract } from '@nestjs/authentication/testing';
import type { AuthenticationStorage } from '@nestjs/authentication';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { DrizzleSessionStore } from '../src/auth/drizzle-session.store.js';
import * as schema from '../src/db/schema/index.js';

// The package's own contract suite, including the concurrency races, on a real pool.
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
const db = drizzle({ client: pool, schema, casing: 'snake_case' });
const storage = { registerSource: () => undefined } as unknown as AuthenticationStorage;

const cases = authenticationStoreContract(
  () => ({ sessions: new DrizzleSessionStore(db, storage) }),
  {
    contracts: ['sessions'],
    concurrent: true,
  },
);

describe('DrizzleSessionStore contract', () => {
  afterAll(async () => {
    await pool.end();
  });

  it.each(cases.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    await c.run();
  });
});
