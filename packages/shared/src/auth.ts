import { parsePhoneNumberFromString } from 'libphonenumber-js/min';
import { z } from 'zod';

export const OTP_CODE_LENGTH = 6;
export const OTP_CHANNELS = ['email', 'sms'] as const;
export type OtpChannel = (typeof OTP_CHANNELS)[number];

/** Lowercased, trimmed email address. */
export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

/**
 * Normalises a Nigerian mobile number to E.164 (+234XXXXXXXXXX).
 * Accepts local (0803...), international (+234803..., 234803...) and spaced/dashed input.
 * Returns null for anything that isn't a valid Nigerian mobile number.
 */
export function normalizeNigerianPhone(input: string): string | null {
  const parsed = parsePhoneNumberFromString(input.trim(), 'NG');
  if (!parsed || parsed.country !== 'NG' || !parsed.isValid()) return null;
  const type = parsed.getType();
  // The "min" metadata can't always tell mobile from fixed line; reject only known fixed lines.
  if (type === 'FIXED_LINE') return null;
  return parsed.number;
}

export const nigerianPhoneSchema = z.string().transform((value, ctx) => {
  const normalized = normalizeNigerianPhone(value);
  if (!normalized) {
    ctx.addIssue({ code: 'custom', message: 'Enter a valid Nigerian mobile number' });
    return z.NEVER;
  }
  return normalized;
});

const otpCodeSchema = z
  .string()
  .trim()
  .regex(new RegExp(`^\\d{${OTP_CODE_LENGTH}}$`), `Enter the ${OTP_CODE_LENGTH}-digit code`);

export const otpRequestSchema = z.discriminatedUnion('channel', [
  z.object({ channel: z.literal('email'), destination: emailSchema }),
  z.object({ channel: z.literal('sms'), destination: nigerianPhoneSchema }),
]);
export type OtpRequest = z.infer<typeof otpRequestSchema>;

export const otpVerifySchema = z.discriminatedUnion('channel', [
  z.object({ channel: z.literal('email'), destination: emailSchema, code: otpCodeSchema }),
  z.object({ channel: z.literal('sms'), destination: nigerianPhoneSchema, code: otpCodeSchema }),
]);
export type OtpVerify = z.infer<typeof otpVerifySchema>;

export const otpRequestResponseSchema = z.object({
  /** Seconds until another code may be requested for this destination. */
  resendAfterSeconds: z.number().int(),
  /** Seconds until the code expires. */
  expiresInSeconds: z.number().int(),
});
export type OtpRequestResponse = z.infer<typeof otpRequestResponseSchema>;

export const USER_ROLES = ['user', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const userSchema = z.object({
  id: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  displayName: z.string().nullable(),
  role: z.enum(USER_ROLES),
  createdAt: z.string(),
});
export type UserDto = z.infer<typeof userSchema>;

export const otpVerifyResponseSchema = z.object({
  user: userSchema,
  /** True when this verification created the account (show onboarding). */
  isNewUser: z.boolean(),
});
export type OtpVerifyResponse = z.infer<typeof otpVerifyResponseSchema>;

export const updateProfileSchema = z.object({
  displayName: z.string().trim().min(2, 'At least 2 characters').max(50),
});
export type UpdateProfile = z.infer<typeof updateProfileSchema>;
