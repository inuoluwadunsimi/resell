import { otpVerifyResponseSchema, userSchema } from '@resell/shared';
import request from 'supertest';
import type { Redis } from 'ioredis';
import { OTP_LIMITS } from '../src/auth/otp.service.js';
import { REDIS } from '../src/redis/redis.module.js';
import { cookiesFrom, createTestApp, uniqueEmail, uniquePhone, type TestApp } from './app.js';

describe('OTP sign-in', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.app.close();
  });

  async function signIn(channel: 'email' | 'sms', destination: string) {
    await http().post('/v1/auth/otp/request').send({ channel, destination }).expect(202);
    const sender = t.senders[channel];
    const code = sender.lastCodeFor(destination);
    const res = await http()
      .post('/v1/auth/otp/verify')
      .send({ channel, destination, code })
      .expect(200);
    return { res, cookie: cookiesFrom(res.headers['set-cookie']) };
  }

  it('signs up a new user by email, sets a session cookie, and /me works', async () => {
    const email = uniqueEmail();
    const { res, cookie } = await signIn('email', email);

    const body = otpVerifyResponseSchema.parse(res.body);
    expect(body.isNewUser).toBe(true);
    expect(body.user).toMatchObject({ email, phone: null, role: 'user' });

    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toMatch(/__Host-sid=/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/Secure/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);

    const me = await http().get('/v1/me').set('Cookie', cookie).expect(200);
    expect(userSchema.parse(me.body)).toMatchObject({ id: body.user.id, email });
  });

  it('signs an existing user back in (isNewUser=false) with normalised input', async () => {
    const email = uniqueEmail();
    const first = await signIn('email', email);
    // Skip the resend cooldown instead of waiting 60s.
    await t.app.get<Redis>(REDIS).del(`otp:cooldown:email:${email}`);
    // Different casing/whitespace resolves to the same account.
    await http()
      .post('/v1/auth/otp/request')
      .send({ channel: 'email', destination: ` ${email.toUpperCase()} ` })
      .expect(202);
    const code = t.senders.email.lastCodeFor(email);
    const res = await http()
      .post('/v1/auth/otp/verify')
      .send({ channel: 'email', destination: email.toUpperCase(), code })
      .expect(200);
    expect(res.body).toMatchObject({ isNewUser: false, user: { id: first.res.body.user.id } });
  });

  it('signs up by phone, normalising local format to E.164', async () => {
    const e164 = uniquePhone();
    const local = `0${e164.slice(4)}`;
    await http()
      .post('/v1/auth/otp/request')
      .send({ channel: 'sms', destination: local })
      .expect(202);
    const code = t.senders.sms.lastCodeFor(e164);
    const res = await http()
      .post('/v1/auth/otp/verify')
      .send({ channel: 'sms', destination: local, code })
      .expect(200);
    expect(res.body).toMatchObject({ isNewUser: true, user: { phone: e164, email: null } });
  });

  it('rejects /me without a session', async () => {
    await http().get('/v1/me').expect(401);
  });

  it('validates request bodies', async () => {
    const res = await http()
      .post('/v1/auth/otp/request')
      .send({ channel: 'sms', destination: 'nope' })
      .expect(400);
    expect(JSON.stringify(res.body)).toMatch(/Nigerian mobile number/);
  });

  it('rejects a wrong code, counts attempts, then invalidates the code', async () => {
    const email = uniqueEmail();
    await http()
      .post('/v1/auth/otp/request')
      .send({ channel: 'email', destination: email })
      .expect(202);
    const code = t.senders.email.lastCodeFor(email);
    const wrong = code === '000000' ? '111111' : '000000';

    for (let i = 1; i <= OTP_LIMITS.maxAttempts; i++) {
      const res = await http()
        .post('/v1/auth/otp/verify')
        .send({ channel: 'email', destination: email, code: wrong })
        .expect(400);
      expect(res.body).toMatchObject({
        errorCode: 'otp_invalid',
        attemptsRemaining: OTP_LIMITS.maxAttempts - i,
      });
    }
    // Even the right code no longer works.
    const locked = await http()
      .post('/v1/auth/otp/verify')
      .send({ channel: 'email', destination: email, code })
      .expect(429);
    expect(locked.body.errorCode).toBe('otp_attempts_exceeded');
  });

  it('makes codes single-use, even under concurrent submission', async () => {
    const email = uniqueEmail();
    await http()
      .post('/v1/auth/otp/request')
      .send({ channel: 'email', destination: email })
      .expect(202);
    const code = t.senders.email.lastCodeFor(email);
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        http().post('/v1/auth/otp/verify').send({ channel: 'email', destination: email, code }),
      ),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  });

  it('enforces the resend cooldown per destination', async () => {
    const email = uniqueEmail();
    await http()
      .post('/v1/auth/otp/request')
      .send({ channel: 'email', destination: email })
      .expect(202);
    const res = await http()
      .post('/v1/auth/otp/request')
      .send({ channel: 'email', destination: email })
      .expect(429);
    expect(res.body).toMatchObject({ errorCode: 'otp_cooldown' });
    expect(res.body.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('lets the user retry immediately when the provider fails', async () => {
    const email = uniqueEmail();
    t.senders.email.failNext = true;
    await http()
      .post('/v1/auth/otp/request')
      .send({ channel: 'email', destination: email })
      .expect(503);
    await http()
      .post('/v1/auth/otp/request')
      .send({ channel: 'email', destination: email })
      .expect(202);
  });

  it('updates the profile', async () => {
    const { cookie } = await signIn('email', uniqueEmail());
    const res = await http()
      .patch('/v1/me')
      .set('Cookie', cookie)
      .send({ displayName: '  Ada L. ' })
      .expect(200);
    expect(res.body.displayName).toBe('Ada L.');
    await http().patch('/v1/me').set('Cookie', cookie).send({ displayName: 'A' }).expect(400);
  });

  it('signs out and the cookie stops working', async () => {
    const { cookie } = await signIn('email', uniqueEmail());
    await http().post('/v1/auth/sign-out').set('Cookie', cookie).expect(204);
    await http().get('/v1/me').set('Cookie', cookie).expect(401);
  });

  it('refuses cross-site writes (CSRF) but allows the trusted web origin', async () => {
    const { cookie } = await signIn('email', uniqueEmail());
    await http()
      .patch('/v1/me')
      .set('Cookie', cookie)
      .set('Origin', 'https://evil.example')
      .send({ displayName: 'Mallory' })
      .expect(403);
    await http()
      .patch('/v1/me')
      .set('Cookie', cookie)
      .set('Origin', 'http://localhost:3000')
      .send({ displayName: 'Ada' })
      .expect(200);
  });
});
