import { healthResponseSchema } from '@resell/shared';
import request from 'supertest';
import { createTestApp, type TestApp } from './app.js';

describe('GET /v1/health', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.app.close();
  });

  it('is public and reports database and redis as up', async () => {
    const res = await request(t.app.getHttpServer()).get('/v1/health').expect(200);
    const body = healthResponseSchema.parse(res.body);
    expect(body).toMatchObject({ status: 'ok', checks: { database: 'up', redis: 'up' } });
  });

  it('sends security headers', async () => {
    const res = await request(t.app.getHttpServer()).get('/v1/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
