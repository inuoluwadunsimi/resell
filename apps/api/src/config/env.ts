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
          .map((origin) => origin.trim())
          .filter(Boolean),
      ),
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
