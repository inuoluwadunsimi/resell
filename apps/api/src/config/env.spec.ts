import { validateEnv } from './env.js';

const base = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  OTP_SECRET: 'x'.repeat(32),
};

describe('validateEnv', () => {
  it('applies defaults', () => {
    expect(validateEnv(base)).toMatchObject({
      NODE_ENV: 'development',
      PORT: 4000,
      CORS_ORIGINS: ['http://localhost:3000'],
      TRUST_PROXY: false,
      FEE_SELLER_BPS: 500,
      FEE_BUYER_BPS: 300,
      OTP_TTL_SECONDS: 600,
      TERMII_CHANNEL: 'dnd',
    });
  });

  it('parses comma-separated CORS origins', () => {
    const env = validateEnv({ ...base, CORS_ORIGINS: 'https://a.ng, https://b.ng' });
    expect(env.CORS_ORIGINS).toEqual(['https://a.ng', 'https://b.ng']);
  });

  it.each([
    ['true', true],
    ['false', false],
    ['2', 2],
    ['loopback', 'loopback'],
  ])('parses TRUST_PROXY=%s', (raw, expected) => {
    expect(validateEnv({ ...base, TRUST_PROXY: raw }).TRUST_PROXY).toBe(expected);
  });

  it('treats empty optional secrets as unset', () => {
    expect(validateEnv({ ...base, RESEND_API_KEY: '' }).RESEND_API_KEY).toBeUndefined();
  });

  it('fails fast on missing or invalid values', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
    expect(() => validateEnv({ ...base, REDIS_URL: 'http://nope' })).toThrow(/REDIS_URL/);
    expect(() => validateEnv({ ...base, FEE_SELLER_BPS: '20000' })).toThrow(/FEE_SELLER_BPS/);
    expect(() => validateEnv({ ...base, OTP_SECRET: 'short' })).toThrow(/OTP_SECRET/);
  });

  it('requires provider secrets and persistent storage in production', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production' })).toThrow(
      /RESEND_API_KEY[\s\S]*EMAIL_FROM[\s\S]*TERMII_API_KEY[\s\S]*PAYSTACK_SECRET_KEY[\s\S]*APP_URL[\s\S]*STORAGE_ROOT/,
    );
  });

  it('accepts local storage on an absolute (volume) path in production', () => {
    const production = {
      ...base,
      NODE_ENV: 'production',
      RESEND_API_KEY: 're_x',
      EMAIL_FROM: 'Resell <no-reply@resell.ng>',
      TERMII_API_KEY: 'tk_x',
      PAYSTACK_SECRET_KEY: 'sk_live_x',
      APP_URL: 'https://resell.ng',
    };
    expect(validateEnv({ ...production, STORAGE_ROOT: '/data' }).STORAGE_DRIVER).toBe('local');
    expect(() => validateEnv({ ...production, STORAGE_ROOT: 'storage' })).toThrow(/STORAGE_ROOT/);
  });
});
