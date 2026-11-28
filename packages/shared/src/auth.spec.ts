import { normalizeNigerianPhone, otpRequestSchema, otpVerifySchema } from './auth.js';

describe('normalizeNigerianPhone', () => {
  it.each([
    ['08031234567', '+2348031234567'],
    ['+2348031234567', '+2348031234567'],
    ['2348031234567', '+2348031234567'],
    ['0803 123 4567', '+2348031234567'],
    ['0803-123-4567', '+2348031234567'],
    ['09061234567', '+2349061234567'],
    ['07061234567', '+2347061234567'],
  ])('normalises %s', (input, expected) => {
    expect(normalizeNigerianPhone(input)).toBe(expected);
  });

  it.each(['12345', '0803123456', '+14155552671', 'not a phone', ''])('rejects %s', (input) => {
    expect(normalizeNigerianPhone(input)).toBeNull();
  });
});

describe('otp schemas', () => {
  it('normalises email destinations', () => {
    expect(otpRequestSchema.parse({ channel: 'email', destination: '  Ada@Example.COM ' })).toEqual(
      {
        channel: 'email',
        destination: 'ada@example.com',
      },
    );
  });

  it('normalises sms destinations', () => {
    expect(otpRequestSchema.parse({ channel: 'sms', destination: '0803 123 4567' })).toEqual({
      channel: 'sms',
      destination: '+2348031234567',
    });
  });

  it('validates by channel', () => {
    expect(
      otpRequestSchema.safeParse({ channel: 'sms', destination: 'ada@example.com' }).success,
    ).toBe(false);
    expect(
      otpRequestSchema.safeParse({ channel: 'email', destination: '08031234567' }).success,
    ).toBe(false);
    expect(otpRequestSchema.safeParse({ channel: 'fax', destination: 'x' }).success).toBe(false);
  });

  it('requires a 6-digit code', () => {
    const base = { channel: 'email', destination: 'a@b.ng' };
    expect(otpVerifySchema.safeParse({ ...base, code: '123456' }).success).toBe(true);
    expect(otpVerifySchema.safeParse({ ...base, code: '12345' }).success).toBe(false);
    expect(otpVerifySchema.safeParse({ ...base, code: '12345a' }).success).toBe(false);
  });
});
