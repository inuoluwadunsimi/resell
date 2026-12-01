import { createHmac } from 'node:crypto';
import { newPaymentReference, validSignature } from './payments.service.js';

describe('validSignature', () => {
  const body = Buffer.from('{"event":"charge.success","data":{"id":1}}');
  const sign = (secret: string, bytes = body) =>
    createHmac('sha512', secret).update(bytes).digest('hex');

  it('accepts Paystack’s HMAC-SHA512 of the exact raw body', () => {
    expect(validSignature(body, sign('sk_live_x'), 'sk_live_x')).toBe(true);
  });

  it('rejects other secrets, altered bodies and malformed signatures', () => {
    expect(validSignature(body, sign('sk_other'), 'sk_live_x')).toBe(false);
    expect(validSignature(Buffer.from(`${body} `), sign('sk_live_x'), 'sk_live_x')).toBe(false);
    expect(validSignature(body, 'abc', 'sk_live_x')).toBe(false);
    expect(validSignature(body, 'zz'.repeat(64), 'sk_live_x')).toBe(false);
  });
});

describe('newPaymentReference', () => {
  it('is rs_ plus 20 lowercase alphanumerics, and unique', () => {
    const refs = new Set(Array.from({ length: 1000 }, newPaymentReference));
    expect(refs.size).toBe(1000);
    for (const ref of refs) expect(ref).toMatch(/^rs_[a-z0-9]{20}$/);
  });
});
