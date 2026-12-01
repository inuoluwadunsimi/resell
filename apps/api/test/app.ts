import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { InMemoryDisk, STORAGE_MODULE_OPTIONS } from '@nestjs/storage';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import type { OtpChannel } from '@resell/shared';
import type { Redis } from 'ioredis';
import { AppModule } from '../src/app.module.js';
import { OTP_SENDERS, type OtpSender } from '../src/auth/otp-sender.js';
import { configureApp } from '../src/bootstrap.js';
import { REDIS } from '../src/redis/redis.module.js';

/** Captures codes instead of sending them. */
export class CapturingSender implements OtpSender {
  readonly sent: { destination: string; code: string }[] = [];
  failNext = false;

  async send(destination: string, code: string): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('provider down');
    }
    this.sent.push({ destination, code });
  }

  lastCodeFor(destination: string): string {
    const entry = this.sent.findLast((s) => s.destination === destination);
    if (!entry) throw new Error(`No code sent to ${destination}`);
    return entry.code;
  }
}

export interface TestApp {
  app: INestApplication;
  senders: Record<OtpChannel, CapturingSender>;
  tickets: InMemoryDisk;
}

export async function createTestApp(
  customize: (builder: TestingModuleBuilder) => TestingModuleBuilder = (b) => b,
): Promise<TestApp> {
  const senders = { email: new CapturingSender(), sms: new CapturingSender() };
  // Ticket files go to memory, never to the developer's disk.
  const tickets = new InMemoryDisk();
  const moduleRef = await customize(
    Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OTP_SENDERS)
      .useValue(senders)
      .overrideProvider(STORAGE_MODULE_OPTIONS)
      .useValue({ default: 'tickets', disks: { tickets } }),
  ).compile();
  const app = moduleRef.createNestApplication({ logger: ['error'], rawBody: true });
  configureApp(app);
  await app.init();
  // Every suite shares one client IP; start each with fresh rate-limit counters (test Redis db only).
  const redis = app.get<Redis>(REDIS);
  const keys = await redis.keys('throttle:*');
  if (keys.length) await redis.del(...keys);
  return { app, senders, tickets };
}

/** `name=value` pairs from Set-Cookie headers, ready for a Cookie header. */
export function cookiesFrom(setCookie: string | string[] | undefined): string {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  return list.map((c) => c.split(';')[0]).join('; ');
}

let counter = 0;
export const uniqueEmail = () => `user${Date.now()}${counter++}@example.com`;
export const uniquePhone = () => `+23480${String(Date.now() + counter++).slice(-8)}`;

/** Signs a fresh user in by email; returns their session cookie and id. */
export async function signInNewUser(t: TestApp): Promise<{ cookie: string; userId: string }> {
  const { default: request } = await import('supertest');
  // Suites sign in many users from one IP; the sign-in rate limit is tested in auth.e2e-spec.
  const redis = t.app.get<Redis>(REDIS);
  const keys = await redis.keys('throttle:*');
  if (keys.length) await redis.del(...keys);
  const destination = uniqueEmail();
  await request(t.app.getHttpServer())
    .post('/v1/auth/otp/request')
    .send({ channel: 'email', destination })
    .expect(202);
  const code = t.senders.email.lastCodeFor(destination);
  const res = await request(t.app.getHttpServer())
    .post('/v1/auth/otp/verify')
    .send({ channel: 'email', destination, code })
    .expect(200);
  return {
    cookie: cookiesFrom(res.headers['set-cookie']),
    userId: (res.body as { user: { id: string } }).user.id,
  };
}
