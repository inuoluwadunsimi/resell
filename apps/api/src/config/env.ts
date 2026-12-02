import { z } from 'zod';

const bps = z.coerce.number().int().min(0).max(10_000);
const optionalString = z
  .string()
  .trim()
  .transform((value) => value || undefined)
  .optional();

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
    /** Browser origins allowed to call the API and use the session cookie for writes. */
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:3000')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim().replace(/\/+$/, ''))
          .filter(Boolean),
      ),
    /** Public web app origin: where Paystack sends customers back after paying. */
    APP_URL: z
      .url({ protocol: /^https?$/ })
      .default('http://localhost:3000')
      .transform((url) => url.replace(/\/+$/, '')),
    /** Express "trust proxy": false, true, a hop count, or a subnet list. */
    TRUST_PROXY: z
      .string()
      .default('false')
      .transform((value): boolean | number | string => {
        if (value === 'true') return true;
        if (value === 'false') return false;
        return /^\d+$/.test(value) ? Number(value) : value;
      }),

    FEE_SELLER_BPS: bps.default(500),
    FEE_BUYER_BPS: bps.default(300),

    /** Pepper for hashing one-time codes at rest. */
    OTP_SECRET: z.string().min(32, 'OTP_SECRET must be at least 32 characters'),
    OTP_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(600),

    RESEND_API_KEY: optionalString,
    EMAIL_FROM: optionalString,

    TERMII_API_KEY: optionalString,
    TERMII_SENDER_ID: z.string().default('Resell'),
    TERMII_CHANNEL: z.enum(['dnd', 'generic']).default('dnd'),
    TERMII_BASE_URL: z.url().default('https://api.ng.termii.com'),

    PAYSTACK_SECRET_KEY: optionalString,
    PAYSTACK_BASE_URL: z.url().default('https://api.paystack.co'),

    /** Private ticket files: a local folder in development, S3/R2 in production. */
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    STORAGE_ROOT: z.string().default('storage'),
    S3_ENDPOINT: z.preprocess((v) => (v === '' ? undefined : v), z.url().optional()),
    S3_REGION: z.string().default('auto'),
    S3_TICKETS_BUCKET: z.string().default('resell-tickets'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    for (const key of [
      'RESEND_API_KEY',
      'EMAIL_FROM',
      'TERMII_API_KEY',
      'PAYSTACK_SECRET_KEY',
    ] as const) {
      if (!env[key]) {
        ctx.addIssue({ code: 'custom', path: [key], message: `${key} is required in production` });
      }
    }
    if (!env.APP_URL.startsWith('https://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['APP_URL'],
        message: 'APP_URL must be https in production',
      });
    }
    // Local storage is fine on a VPS as long as it is a mounted volume (an absolute path),
    // never the container's own filesystem, which is lost on redeploy.
    if (env.STORAGE_DRIVER === 'local' && !env.STORAGE_ROOT.startsWith('/')) {
      ctx.addIssue({
        code: 'custom',
        path: ['STORAGE_ROOT'],
        message:
          'In production, STORAGE_ROOT must be an absolute path on a persistent volume (or use STORAGE_DRIVER=s3)',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Used by ConfigModule: fails fast at boot with a readable error. */
export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
